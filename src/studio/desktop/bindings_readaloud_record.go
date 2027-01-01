package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/presstimeline"
)

// Record in REAPER: arming a chapter's linked track, and starting and stopping a REAPER recording alongside a reading
// session. The Lua and bridge half (arm_only, record_start, record_stop in narration_transport.lua and bridge.Actions,
// and the DAW port's Recorder role) is already built and harness-tested; this file is the remaining caller. Every
// command is sent only from a click (or the Space shortcut on Play, the Booth's reading control bar), with the track GUID taken
// from the chapter-track mapping the same way ReadAloudReaperState reads it, never from the UI (threat-model row 5k).

const (
	// readAloudBadTime is the refusal of a start at a time that is not a finite, non-negative number of seconds.
	readAloudBadTime         = "bad_time"
	readAloudBadTimeSentence = "The record start time is not a usable number of seconds."
)

// readAloudRecordStartTimeout bounds how long RecordStart waits for REAPER to report recording: on a timeout nothing
// starts listening and the bar says why, the same as any other refusal.
const readAloudRecordStartTimeout = 3 * time.Second

// laneCommandTimeout bounds a call that creates or arms a lane: the usual wait, the late wait for a command REAPER has read
// (bridge.LateAnswerWait, #3645) and room for the read-back after it.
const laneCommandTimeout = bridge.DefaultAnswerTimeout + bridge.LateAnswerWait + 2*tracksLiveTimeout

// writeCommandTimeout bounds a binding that sends one command that changes the DAW's project, with at most one short read before it: the
// usual wait for the read, then the command's own usual wait and the late wait the bridge gives it once the DAW has read it
// (bridge.LateAnswerWait, #3752). A shorter bound ends that wait first and reports as not confirmed a change that is about to land. A
// command the DAW never read still fails at the usual wait.
const writeCommandTimeout = 2*bridge.DefaultAnswerTimeout + bridge.LateAnswerWait

// readThenWriteTimeout bounds a binding whose read is a bridge.PatientRead before its one command: both are waited for as long as a
// change. With less, a slow read leaves the command too little, and a change that then lands is reported as not confirmed (#3752).
const readThenWriteTimeout = 2 * (bridge.DefaultAnswerTimeout + bridge.LateAnswerWait)

// readAloudVoiceStartTimeout bounds a whole record start: the live track list read that resolves the chapter's voice (tracksLiveTimeout),
// then the arm, the punch's cursor move and the start, each with the bridge's usual wait and its late wait for a command REAPER has read
// (bridge.LateAnswerWait, #3752). A shorter bound gave up on a slow link while REAPER went on to record (#4355).
const readAloudVoiceStartTimeout = tracksLiveTimeout + 3*(bridge.DefaultAnswerTimeout+bridge.LateAnswerWait)

// readAloudUnconfirmed is the reason of a start REAPER took and never confirmed: the app cannot know whether a take runs.
const readAloudUnconfirmed = "unconfirmed"

// ReadAloudRecording is what a record start or a record stop did, in the shape the control bar reads. Outcome
// is "started", "stopped" or "refused" (Reason and Message say why; nothing in REAPER changed for a refusal).
type ReadAloudRecording struct {
	Outcome   string   `json:"outcome"`
	Reason    string   `json:"reason,omitempty"`
	Message   string   `json:"message,omitempty"`
	TrackGUID string   `json:"trackGuid,omitempty"`
	Position  *float64 `json:"position,omitempty"`
	Restored  *int     `json:"restored,omitempty"`
	Kept      *int     `json:"kept,omitempty"`
	// UndoPoints is, for a stop, how many points the engine's undo history gained for the take: what the app's Undo takes back
	// with DawUndoLast("record_take", n). 0 when the engine made none it can tell (an older script, the built-in recorder).
	UndoPoints *int `json:"undoPoints,omitempty"`
	// Appended says a start at a chosen place went after the last audio instead, because the old audio would not have been kept there.
	Appended bool `json:"appended,omitempty"`
}

func readAloudRefused(reason, message string) ReadAloudRecording {
	return ReadAloudRecording{Outcome: "refused", Reason: reason, Message: message}
}

// recorderFrom asks svc's DAW port resolver for the Record role, the same seam trackStateReaderFrom uses:
// nil when there is no resolver, no adapter, the capability is toggled off, or REAPER is not reachable right now.
func recorderFrom(svc hostServices) dawport.Recorder {
	if svc.dawPortResolver == nil {
		return nil
	}
	recorder, err := dawport.Role[dawport.Recorder](svc.dawPortResolver, dawport.CapRecord)
	if err != nil {
		return nil
	}
	return recorder
}

// readAloudAdapterName is the display name of the DAW adapter the refusals speak of: what the resolver drives, or
// REAPER, the one adapter with a bridge, while there is no resolver. It is the only place in this file that spells a
// DAW's name (TestRecordRefusalsNameTheAdapterNotReaper scans for it), so a second adapter words its refusals without
// touching Go.
func readAloudAdapterName(svc hostServices) string {
	if svc.dawPortResolver != nil {
		if name := svc.dawPortResolver.Kind().String(); name != "none" {
			return name
		}
	}
	return "REAPER"
}

// readAloudTrackGUID is chapterID's one linked track, or a refusal in the control bar's own words for no link or
// several links - the same cases and wording readAloudReaperStateIn turns into no_link. A chapter the manuscript does
// not have is still a hard error, not a refusal.
func readAloudTrackGUID(svc hostServices, chapterID string) (string, *ReadAloudRecording, error) {
	title, links, err := chapterLinksFor(svc, chapterID)
	if err != nil {
		return "", nil, err
	}
	name := readAloudAdapterName(svc)
	switch {
	case len(links) == 0:
		refused := readAloudRefused(readAloudUnlinked, fmt.Sprintf("%q has no linked %s. Link it to its %s %s in the audio engine panel.", title, layoutNoun(svc), name, layoutNoun(svc)))
		return "", &refused, nil
	case len(links) > 1:
		refused := readAloudRefused(readAloudSeveralLinks, fmt.Sprintf("%q is linked to %d %ss. Keep the one to record on, in the audio engine panel.", title, len(links), layoutNoun(svc)))
		return "", &refused, nil
	}
	return links[0], nil, nil
}

// readAloudConnectionRefusal is the refusal for a bridge that is not connected or not answering, worded from name.
func readAloudConnectionRefusal(name, connection string) ReadAloudRecording {
	if connection == reaperNotRunning {
		return readAloudRefused(reaperNotRunning, fmt.Sprintf("%s is not answering. Check that %s is open, then try again; the app reconnects by itself.", name, name))
	}
	return readAloudRefused(connection, fmt.Sprintf("%s is not connected to this app. To record with reading, open %s; the app connects to it by itself.", name, name))
}

// lateAnswerSentence is what a binding says of a command the DAW took and had not confirmed when the wait ended (bridge.ErrAnswerLate): it
// may have done it, so the sentence is neither "not answering" nor "nothing changed", and the narrator looks before trying again.
func lateAnswerSentence(name string) string {
	return fmt.Sprintf("%s took the command but did not confirm it in time, so what it did may not match. Check %s.", name, name)
}

// lateAnswerError is err with lateAnswerSentence for its text when the DAW took the command, for a binding that hands its error to the
// page as it is: the bridge's own text for it opens with "did not answer", which the page would show for a change that may land.
func lateAnswerError(name string, err error) error {
	if errors.Is(err, bridge.ErrAnswerLate) {
		return errors.New(lateAnswerSentence(name))
	}
	return err
}

// readAloudUnsupportedRefusal is the refusal when the linked DAW does not report the record (or, for a punch, the punch)
// capability: it speaks of recording, which is what the narrator pressed, and names the DAW.
func readAloudUnsupportedRefusal(name string) ReadAloudRecording {
	return readAloudRefused(readAloudUnsupported, fmt.Sprintf("%s cannot record from this app. Record in %s itself.", name, name))
}

// readAloudRecordRefusal turns what ArmOnly, RecordStart or RecordStop answered into the reason and the sentence the
// bar shows. The sentence is built from name, the adapter's display name, never from the bridge's own error text.
func readAloudRecordRefusal(name string, err error) ReadAloudRecording {
	var stale *bridge.TrackStaleError
	switch {
	case errors.As(err, &stale):
		return readAloudRefused(readAloudTrackMissing, fmt.Sprintf("The track linked to this chapter is no longer in the %s project. Link it again in the audio engine panel.", name))
	case errors.Is(err, bridge.ErrAnswerLate):
		// REAPER took the command and had not confirmed it when the wait ended (#3645): it may have done it, so this is neither "not answering" nor "nothing started".
		return readAloudRefused("timeout", lateAnswerSentence(name))
	case errors.Is(err, context.DeadlineExceeded):
		return readAloudRefused("timeout", fmt.Sprintf("%s did not confirm it in time, so nothing started.", name))
	case errors.Is(err, bridge.ErrScriptOutdated):
		return readAloudRefused(refusedScriptOutdated, fmt.Sprintf("The app's script in %s is out of date. Restart %s, then try again.", name, name))
	case errors.Is(err, bridge.ErrNoTrackArmed):
		return readAloudRefused("not_armed", fmt.Sprintf("No track is armed in %s.", name))
	case errors.Is(err, bridge.ErrSeveralTracksArmed):
		return readAloudRefused("several_armed", fmt.Sprintf("More than one track is armed in %s.", name))
	case errors.Is(err, bridge.ErrOtherTrackArmed):
		return readAloudRefused("other_armed", fmt.Sprintf("Another track than this chapter's is armed in %s.", name))
	case errors.Is(err, bridge.ErrPlaying):
		return readAloudRefused("playing", fmt.Sprintf("%s is playing: stop it first.", name))
	case errors.Is(err, bridge.ErrAlreadyRecording), errors.Is(err, bridge.ErrRecording), errors.Is(err, bridge.ErrPunchWhileRecording):
		return readAloudRefused("already_recording", fmt.Sprintf("%s is already recording.", name))
	case errors.Is(err, bridge.ErrRecordingDidNotStart):
		return readAloudRefused("did_not_start", fmt.Sprintf("%s did not start recording.", name))
	case errors.Is(err, bridge.ErrNotOurRecording):
		return readAloudRefused("not_our_recording", fmt.Sprintf("%s is not recording anything this app started, so nothing was stopped.", name))
	case errors.Is(err, bridge.ErrNoAnswer):
		return readAloudConnectionRefusal(name, reaperNotRunning)
	case errors.Is(err, bridge.ErrUnavailable):
		return readAloudConnectionRefusal(name, reaperStandalone)
	}
	return readAloudRefused(refusedFailed, fmt.Sprintf("%s could not do that: %s.", name, err.Error()))
}

// readAloudRecordStartIn is Record: it arms chapterID's linked track alone (the narrator's other arms are remembered
// and come back on stop), then starts recording at the end of the track's last item, and waits for ctx's
// deadline for the DAW to confirm. A precondition that fails first - playing, already recording - refuses before
// anything is armed or moved; reader is the track-state role that reads them, nil when it is not available. Another
// track being armed is no longer a refusal. Sent only from Play with the Record toggle on (the Booth's reading control bar) and
// the Companion's Record; TeleprompterStart follows only once this answers "started".
func readAloudRecordStartIn(ctx context.Context, svc hostServices, recorder dawport.Recorder, reader trackStateReader, chapterID string) (ReadAloudRecording, error) {
	return readAloudRecordStartFrom(ctx, svc, recorder, nil, reader, chapterID, nil, false)
}

// readAloudRecordStartAtIn is Record at a punch: the same arms, preconditions and refusals as readAloudRecordStartIn,
// but the DAW records from at (project seconds) instead of the end of the track's last item. The edit cursor is placed
// there with puncher (punch_to, no pre-roll) once the track is armed, and recording starts from the cursor; docs/guides/using-the-app/booth.md#recording's
// end-of-track default stays for a start without a time. A time that is not a finite, non-negative number of seconds
// is refused before anything is read, armed or moved (threat-model row 5k). puncher is nil when the punch capability
// is not available, which refuses the same way as the record capability being off.
func readAloudRecordStartAtIn(ctx context.Context, svc hostServices, recorder dawport.Recorder, puncher dawport.Puncher, reader trackStateReader, chapterID string, at float64) (ReadAloudRecording, error) {
	if math.IsNaN(at) || math.IsInf(at, 0) || at < 0 {
		return readAloudRefused(readAloudBadTime, readAloudBadTimeSentence), nil
	}
	return readAloudRecordStartFrom(ctx, svc, recorder, puncher, reader, chapterID, &at, false)
}

// readAloudRecordStartFrom is both starts: from the end of the track's last item when at is nil, else from *at, placed
// with puncher. Each step is stamped on the record-press timeline, which ends with what the start answered.
func readAloudRecordStartFrom(ctx context.Context, svc hostServices, recorder dawport.Recorder, puncher dawport.Puncher, reader trackStateReader, chapterID string, at *float64, endOnly bool) (ReadAloudRecording, error) {
	timeline := presstimeline.From(ctx)
	timeline.Mark("record_call")
	result, err := readAloudRecordStartSteps(ctx, svc, recorder, puncher, reader, chapterID, at, endOnly)
	outcome := result.Outcome
	switch {
	case err != nil:
		outcome = "error"
	case outcome == "refused":
		outcome = result.Reason
	}
	timeline.Finish("answered", outcome)
	return result, err
}

func readAloudRecordStartSteps(ctx context.Context, svc hostServices, recorder dawport.Recorder, puncher dawport.Puncher, reader trackStateReader, chapterID string, at *float64, endOnly bool) (ReadAloudRecording, error) {
	timeline := presstimeline.From(ctx)
	name := readAloudAdapterName(svc)
	if status := reaperStatus(svc); status.Connection != reaperConnected {
		return readAloudConnectionRefusal(name, status.Connection), nil
	}
	if recorder == nil || (at != nil && puncher == nil) {
		return readAloudUnsupportedRefusal(name), nil
	}
	link, refused, err := readAloudTrackGUID(svc, chapterID)
	if err != nil {
		return ReadAloudRecording{}, err
	}
	if refused != nil {
		return *refused, nil
	}
	// In a Voice folders chapter the link is a folder: the take records on one of its voices (bindings_booth_voice.go).
	guid, refused, err := recordTarget(svc, chapterID, link)
	if err != nil {
		return ReadAloudRecording{}, err
	}
	if refused != nil {
		return *refused, nil
	}
	// Whether REAPER plays or records is in the heartbeat, which REAPER sends at once when either starts or stops (#3360): the bridge is
	// asked (without the track's items) only when the heartbeat cannot tell. record_start itself refuses a playing or recording REAPER.
	playing, recording, known := heartbeatTransport(svc)
	if !known && reader != nil {
		state, err := dawport.TrackStateNoItems(ctx, reader, guid)
		timeline.Mark("track_state") // stamped only when a track was read: the heartbeat's answer costs nothing to time
		if err != nil {
			return readAloudRecordRefusal(name, err), nil
		}
		playing, recording = state.Playing, state.Recording
	}
	switch {
	case recording:
		return readAloudRecordRefusal(name, bridge.ErrAlreadyRecording), nil
	case playing:
		return readAloudRecordRefusal(name, bridge.ErrPlaying), nil
	}
	armed, err := recorder.ArmOnly(ctx, guid)
	timeline.Mark("armed")
	if errors.Is(err, bridge.ErrAnswerLate) {
		// No record command was sent, so no take started; the arms may still have moved.
		stopBehind(recorder)
		return readAloudNotStarted(name), nil
	}
	if err != nil {
		return readAloudRecordRefusal(name, err), nil
	}
	opts, message := dawport.RecordOptions{Start: bridge.AtEnd}, ""
	if !sameTrackID(guid, link) {
		// A voice of the chapter's folder: the take goes on after the latest item of the whole folder, not of this voice alone (#3025), and not after a
		// track the narrator marked as not a voice (a music bed that runs on past the narration, #3559).
		opts = dawport.RecordOptions{Start: bridge.ChapterEnd, Folder: link, NotVoice: notVoiceTracksUnder(svc, link)}
	}
	// After the last audio wherever the cursor stands, for a start from the end only and for one that may not stay at its place.
	endOfChapter := opts
	if endOfChapter.Start == bridge.ChapterEnd {
		endOfChapter.Start = bridge.ChapterEndOnly
	} else {
		endOfChapter.Start = bridge.AtEndOnly
	}
	if endOnly {
		opts = endOfChapter
	}
	if at != nil {
		_, err := puncher.PunchTo(ctx, *at, 0)
		timeline.Mark("punched")
		if err != nil {
			if errors.Is(err, bridge.ErrAnswerLate) {
				if armed.Changed {
					stopBehind(recorder)
				}
				return readAloudNotStarted(name), nil
			}
			if armed.Changed {
				putArmsBack(recorder)
			}
			return readAloudRecordRefusal(name, err), nil
		}
		// Only where REAPER keeps the audio underneath (#5060); the end of the audio is what it goes to instead, below.
		opts, message = dawport.RecordOptions{Start: bridge.HereKept}, readAloudRecordingFrom(*at)
	}
	// The app is closing (ServiceShutdown cancels the starts that are out): no record command goes to the DAW behind the stop it sent.
	if errors.Is(ctx.Err(), context.Canceled) {
		return readAloudNotStarted(name), nil
	}
	started, err := recorder.RecordStart(ctx, guid, opts)
	appended := false
	if opts.Start == bridge.HereKept && (errors.Is(err, bridge.ErrOverlapNotKept) || errors.Is(err, bridge.ErrScriptOutdated)) {
		// REAPER would cut the old audio back or use lanes, or its script cannot say: the same press records after the last audio, which
		// records over nothing. No question and no refusal, and REAPER's own setting is left as it is (#5060).
		opts, message, appended, endOnly = endOfChapter, "", true, true
		started, err = recorder.RecordStart(ctx, guid, opts)
	}
	if endOnly && errors.Is(err, bridge.ErrScriptOutdated) {
		started, err = recordFromTheEndWithAnOlderScript(ctx, recorder, puncher, guid, opts)
	}
	// RecordStart answers once REAPER reports recording, which with its pre-roll on record is when the pre-roll begins.
	timeline.Mark("recording")
	if errors.Is(err, bridge.ErrAnswerLate) {
		// REAPER has the command and may start the take at any moment. record_stop goes behind it, whether or not the arms changed, so a
		// late start is stopped and keeps what it recorded rather than running with nothing showing it (#4355). It stays in the DAW's
		// folder until the DAW reads it (stopBehind): a stop taken back after 3 seconds would leave the late start recording.
		stopBehind(recorder)
		return readAloudRefused(readAloudUnconfirmed, fmt.Sprintf("The app cannot tell whether %s started the take, so it asked %s to stop it.", name, name)), nil
	}
	if err != nil {
		if armed.Changed {
			putArmsBack(recorder)
		}
		return readAloudRecordRefusal(name, err), nil
	}
	position := started.Position
	return ReadAloudRecording{Outcome: "started", Message: message, TrackGUID: started.TrackGUID, Position: &position, Appended: appended}, nil
}

// recordFromTheEndWithAnOlderScript starts a take after the last item on a script from before the end-only rules, which refused opts without
// sending REAPER a record command. Its plain end rule goes on from the cursor while the cursor still stands where the last take stopped, later
// audio or not, so the cursor is moved off that spot first and the rule then goes to the end itself. A take is never refused for this (#5045):
// with no puncher, or a move that did not go through, the plain start is sent all the same.
func recordFromTheEndWithAnOlderScript(ctx context.Context, recorder dawport.Recorder, puncher dawport.Puncher, guid string, opts dawport.RecordOptions) (bridge.RecordStarted, error) {
	if puncher != nil {
		if _, err := puncher.PunchTo(ctx, 0, 0); err != nil {
			log.Printf("record from the end: the cursor could not be moved before a start on an older script: %v", err)
		}
	}
	switch opts.Start {
	case bridge.ChapterEndOnly:
		opts.Start = bridge.ChapterEnd
	case bridge.AtEndOnly:
		opts.Start = bridge.AtEnd
	}
	return recorder.RecordStart(ctx, guid, opts)
}

// readAloudNotStarted is the refusal of a start whose arm or cursor move REAPER did not confirm: the record command was never sent.
func readAloudNotStarted(name string) ReadAloudRecording {
	return readAloudRefused("timeout", fmt.Sprintf("%s did not confirm it in time, so no take was started.", name))
}

// readAloudRecordingFrom is the sentence a start at a punch answers with, so the narrator sees where the take begins.
func readAloudRecordingFrom(at float64) string {
	return fmt.Sprintf("Recording from %.1f seconds.", at)
}

// stopBehind sends the stop that follows a command the DAW has read and not confirmed. A recorder that can leave a stop for a busy DAW
// does (dawport.StopQueuer); one that cannot is asked as putArmsBack asks.
func stopBehind(recorder dawport.Recorder) {
	if queuer, ok := recorder.(dawport.StopQueuer); ok {
		// A send that fails (the folder is gone) is logged by the bridge; there is no other way to reach the DAW.
		_ = queuer.QueueRecordStop()
		return
	}
	putArmsBack(recorder)
}

// putArmsBack asks the recorder to give the narrator's arms back after a start that failed once the arms had changed,
// so no track is left armed behind a refusal. RecordStop is the only command that restores them; it answers
// ErrNotOurRecording when nothing was recording, which is expected here and ignored. It has its own deadline because
// the start's may be spent.
func putArmsBack(recorder dawport.Recorder) {
	ctx, cancel := context.WithTimeout(context.Background(), readAloudRecordStartTimeout)
	defer cancel()
	_, _ = recorder.RecordStop(ctx)
}

func (h *Host) ReadAloudRecordStart(chapterID string) (string, error) {
	return h.readAloudRecordStart(chapterID, false)
}

func (h *Host) readAloudRecordStart(chapterID string, endOnly bool) (string, error) {
	svc := h.services()
	if h.recordsInApp(svc) {
		ctx, cancel := context.WithTimeout(context.Background(), recorderDevicesTimeout)
		defer cancel()
		return encodeBinding(h.builtinRecordStart(ctx, svc), nil)
	}
	recorder := recorderFrom(svc)
	ctx, cancel := context.WithTimeout(presstimeline.With(context.Background(), h.timeline), readAloudVoiceStartTimeout)
	defer cancel()
	defer h.startingRecording(cancel, recorder)()
	// From the end only, the puncher is for an older script (recordFromTheEndWithAnOlderScript).
	var puncher dawport.Puncher
	if endOnly {
		puncher = puncherFrom(svc)
	}
	result, err := readAloudRecordStartFrom(ctx, h.services(), recorder, puncher, trackStateReaderFrom(svc), chapterID, nil, endOnly)
	if err == nil && result.Outcome == "started" {
		h.setReadAloudRecording(chapterID, recorder)
		h.noteTakeSources(svc, trackStateReaderFrom(svc), chapterID)
	}
	return encodeBinding(result, err)
}

// ReadAloudRecordStartAtEnd is ReadAloudRecordStart for "Record from the end": the take starts after the chapter's last item wherever the DAW's
// cursor stands, never where the last take stopped. The app's own recorder always records at the end of its audio.
func (h *Host) ReadAloudRecordStartAtEnd(chapterID string) (string, error) {
	return h.readAloudRecordStart(chapterID, true)
}

// readAloudStartOut is a DAW record start that has not answered: how to end its wait, and the recorder it was asked of. The recorder is
// kept because a DAW too busy to answer may not be resolved afresh.
type readAloudStartOut struct {
	cancel   context.CancelFunc
	recorder dawport.Recorder
}

// startingRecording marks a record start in flight until the returned func runs, so BoothVoiceSet does not arm a lane under it. cancel,
// and recorder, when there are, let a closing app end that start's wait and send the stop behind it (stopReadAloudRecordingOnShutdown).
func (h *Host) startingRecording(cancel context.CancelFunc, recorder dawport.Recorder) func() {
	h.mu.Lock()
	h.readAloudStarting++
	h.readAloudStartSeq++
	seq := h.readAloudStartSeq
	if cancel != nil && recorder != nil {
		if h.readAloudStartsOut == nil {
			h.readAloudStartsOut = map[uint64]readAloudStartOut{}
		}
		h.readAloudStartsOut[seq] = readAloudStartOut{cancel: cancel, recorder: recorder}
	}
	h.mu.Unlock()
	h.giveWayToTake()
	return func() {
		h.mu.Lock()
		h.readAloudStarting--
		delete(h.readAloudStartsOut, seq)
		h.mu.Unlock()
	}
}

func (h *Host) recordStarting() bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.readAloudStarting > 0
}

// takeRunningOrStarting is whether closing the window would end a take of this app's: one in the DAW it started or is starting, or one of
// the built-in recorder. A take started in the DAW itself is not one: closing does not touch it. A DAW take whose end never reached the host (the
// DAW crashed) is not one either, once a fresh heartbeat says the DAW does not record.
func (h *Host) takeRunningOrStarting() bool {
	if h.recordStarting() {
		return true
	}
	svc := h.services()
	if h.readAloudRecordingActive() {
		if _, recording, known := heartbeatTransport(svc); !known || recording {
			return true
		}
	}
	return svc.recorder != nil && svc.recorder.Recording()
}

// puncherFrom asks svc's DAW port resolver for the punch role, as recorderFrom asks for Record: nil when there is no
// resolver, no adapter, the capability is toggled off, or the DAW is not reachable right now.
func puncherFrom(svc hostServices) dawport.Puncher {
	if svc.dawPortResolver == nil {
		return nil
	}
	puncher, err := dawport.Role[dawport.Puncher](svc.dawPortResolver, dawport.CapPunch)
	if err != nil {
		return nil
	}
	return puncher
}

// ReadAloudRecordStartAt is Record from a punch the narrator chose: chapterID and a time in project seconds, never a
// track GUID (threat-model row 5k). ReadAloudRecordStart, with no time, starts where the last take stopped, or else at the end of the last item.
func (h *Host) ReadAloudRecordStartAt(chapterID string, at float64) (string, error) {
	svc := h.services()
	if h.recordsInApp(svc) {
		return encodeBinding(builtinPunchRefusal(svc, at), nil)
	}
	recorder := recorderFrom(svc)
	ctx, cancel := context.WithTimeout(presstimeline.With(context.Background(), h.timeline), readAloudVoiceStartTimeout)
	defer cancel()
	defer h.startingRecording(cancel, recorder)()
	result, err := readAloudRecordStartAtIn(ctx, h.services(), recorder, puncherFrom(svc), trackStateReaderFrom(svc), chapterID, at)
	if err == nil && result.Outcome == "started" {
		h.setReadAloudRecording(chapterID, recorder)
		h.noteTakeSources(svc, trackStateReaderFrom(svc), chapterID)
	}
	return encodeBinding(result, err)
}

// readAloudRecordStopIn stops the recording this app started (Stop, or the dialog closing while reading and
// recording), and puts the narrator's own arms back. A recording this app did not start is left alone
// (ErrNotOurRecording). name is the adapter's display name for the refusal sentences.
func readAloudRecordStopIn(ctx context.Context, name string, recorder dawport.Recorder) (ReadAloudRecording, error) {
	if recorder == nil {
		return readAloudUnsupportedRefusal(name), nil
	}
	stopped, err := recorder.RecordStop(ctx)
	if errors.Is(err, bridge.ErrNoAnswer) && !errors.Is(err, bridge.ErrAnswerLate) {
		// A frozen DAW never read it, so the wait took it back. A stop of our own take is never withdrawn (#4355): it is left for the DAW.
		stopBehind(recorder)
	}
	if err != nil {
		return readAloudRecordRefusal(name, err), nil
	}
	restored, kept, points := stopped.Restored, stopped.Kept, stopped.UndoPoints
	return ReadAloudRecording{Outcome: "stopped", Restored: &restored, Kept: &kept, UndoPoints: &points}, nil
}

func (h *Host) ReadAloudRecordStop() (string, error) {
	svc := h.services()
	if h.recordsInApp(svc) {
		return encodeBinding(builtinRecordStop(svc), nil)
	}
	recorder := recorderFrom(svc)
	if recorder == nil {
		// A frozen DAW can stop resolving as a recorder; the take this app started is still stopped through the one that started it.
		recorder = h.recordingWith()
	}
	result, err := readAloudRecordStopIn(context.Background(), readAloudAdapterName(svc), recorder)
	if result.UndoPoints != nil {
		h.takeEnded(*result.UndoPoints)
	}
	h.clearReadAloudRecording()
	return encodeBinding(result, err)
}

// ReadAloudRecordStopDawTake is Stop on a take the app did not start, one the narrator started in the DAW (#5052). Only the narrator's own
// press reaches it. The app's own recorder has no such take.
func (h *Host) ReadAloudRecordStopDawTake() (string, error) {
	svc := h.services()
	if h.recordsInApp(svc) {
		return encodeBinding(builtinRecordStop(svc), nil)
	}
	name := readAloudAdapterName(svc)
	recorder := recorderFrom(svc)
	if recorder == nil {
		// A DAW that stopped answering resolves as no recorder for a moment: it is said as not answering, not as one that cannot stop.
		return encodeBinding(readAloudRecordRefusal(name, bridge.ErrNoAnswer), nil)
	}
	stopper, ok := recorder.(dawport.TakeStopper)
	if !ok {
		return encodeBinding(readAloudUnsupportedRefusal(name), nil)
	}
	result := stopDawTake(stopper, name, func() (bool, bool) {
		_, recording, known := heartbeatTransport(svc)
		return recording, known
	})
	if result.Outcome == "stopped" {
		if result.UndoPoints != nil {
			h.takeEnded(*result.UndoPoints)
		}
		h.clearReadAloudRecording()
	}
	return encodeBinding(result, nil)
}

// stopDawTake asks stopper to stop whatever the DAW records. recording reads the DAW's own word on whether it still does.
func stopDawTake(stopper dawport.TakeStopper, name string, recording func() (on, known bool)) ReadAloudRecording {
	stopped, err := stopper.StopAnyRecording(context.Background())
	if errors.Is(err, bridge.ErrNotOurRecording) {
		// Either nothing records any more (stopped in the DAW meanwhile), or an older script, which stops only the takes the app started.
		if on, known := recording(); known && !on {
			points := 0
			return ReadAloudRecording{Outcome: "stopped", UndoPoints: &points}
		}
		return readAloudRecordRefusal(name, bridge.ErrScriptOutdated)
	}
	if err != nil {
		return readAloudRecordRefusal(name, err)
	}
	restored, kept, points := stopped.Restored, stopped.Kept, stopped.UndoPoints
	return ReadAloudRecording{Outcome: "stopped", Restored: &restored, Kept: &kept, UndoPoints: &points}
}

// setReadAloudRecording remembers that this app started a recording for chapterID, so ServiceShutdown can stop it if
// the app quits first, and registers the handler for a recording REAPER's own Stop button ends without
// ReadAloudRecordStop (the narrator's arms still come back; the bar picks up the change on its next ask).
func (h *Host) setReadAloudRecording(chapterID string, recorder dawport.Recorder) {
	h.mu.Lock()
	h.readAloudRecordingChapter = chapterID
	h.readAloudRecorder = recorder
	h.mu.Unlock()
	if listener := h.services().teleprompter; listener != nil {
		listener.TakeStarted()
	}
	recorder.OnRecordEnded(func(ended bridge.RecordEnded) {
		h.takeEnded(ended.UndoPoints)
		h.clearReadAloudRecording()
		emitRecordEnded(dawRecordEnded{UndoSteps: ended.UndoPoints})
	})
}

// dawRecordEnded is the daw_record_ended payload: a take the narrator stopped in the DAW itself, and the undo points the DAW's history
// gained for it (what RecordStop answers as UndoPoints), so the Booth journals it as it does a take it stopped, and Undo takes it back.
type dawRecordEnded struct {
	UndoSteps int `json:"undoSteps"`
}

// emitRecordEnded sends daw_record_ended; a variable so a test can hear it.
var emitRecordEnded = func(ended dawRecordEnded) { emitEvent("daw_record_ended", ended) }

// takeEnded tells the listening service a take of the DAW's stopped, so its Undo can take back the words it followed.
func (h *Host) takeEnded(undoSteps int) {
	svc := h.services()
	h.takeEndedWith(svc, trackStateReaderFrom(svc), undoSteps)
}

// takeEndedWith is takeEnded with the track state role the take's files are read through.
func (h *Host) takeEndedWith(svc hostServices, reader trackStateReader, undoSteps int) {
	if svc.teleprompter == nil {
		return
	}
	ended := svc.teleprompter.TakeEnded(undoSteps)
	h.mu.RLock()
	before, chapterID := h.takeSources, h.readAloudRecordingChapter
	h.mu.RUnlock()
	// The read made as this take began; the stamp has not used it yet, since the page sends its marks after the stop.
	if ended != nil && before != nil && before.project == svc.config.projectFolder && chapterID == before.chapterID {
		h.nameTake(svc, reader, before, ended)
	}
}

// clearReadAloudRecording forgets the take this app holds, also one whose stop was never answered: a take the DAW starts
// next must not be counted as that one (#5080). A stop that answered has already told takeEnded its undo points.
func (h *Host) clearReadAloudRecording() {
	h.takeEnded(0)
	h.mu.Lock()
	defer h.mu.Unlock()
	h.readAloudRecordingChapter = ""
	h.readAloudRecorder = nil
}

// recordingWith is the recorder that started the take this app holds, nil when it holds none.
func (h *Host) recordingWith() dawport.Recorder {
	h.mu.RLock()
	defer h.mu.RUnlock()
	return h.readAloudRecorder
}

// stopReadAloudRecordingOnShutdown is ServiceShutdown's best-effort recording stop (threat-model row 5k: the host
// stops a recording it started when the app shuts down, rather than leaving REAPER recording with no app open to
// stop it). It never blocks shutdown on REAPER answering. A start still out, and a stop REAPER did not take in time,
// leave record_stop in REAPER's folder for when it can read it (#4355); one already waiting there stays as it is.
func (h *Host) stopReadAloudRecordingOnShutdown() {
	h.mu.Lock()
	chapterID := h.readAloudRecordingChapter
	var out []readAloudStartOut
	for _, start := range h.readAloudStartsOut {
		out = append(out, start)
	}
	h.mu.Unlock()
	for _, start := range out {
		start.cancel()
		stopBehind(start.recorder)
	}
	if chapterID == "" {
		return
	}
	recorder := recorderFrom(h.services())
	if recorder == nil {
		// As ReadAloudRecordStop: a frozen DAW can stop resolving as a recorder, and its stop must still be left for it (#4355).
		recorder = h.recordingWith()
	}
	if recorder != nil && len(out) == 0 {
		ctx, cancel := context.WithTimeout(context.Background(), readAloudRecordStartTimeout)
		defer cancel()
		_, err := recorder.RecordStop(ctx)
		if !errors.Is(err, bridge.ErrAnswerLate) && (errors.Is(err, bridge.ErrNoAnswer) || errors.Is(err, context.DeadlineExceeded)) {
			stopBehind(recorder)
		}
	}
	h.clearReadAloudRecording()
}

// heartbeatTransport is whether REAPER plays and records as its last fresh heartbeat said, and whether that is known.
func heartbeatTransport(svc hostServices) (playing, recording, known bool) {
	if svc.reachability == nil {
		return false, false, false
	}
	transport, known := svc.reachability.Transport()
	return transport.Playing, transport.Recording, known
}
