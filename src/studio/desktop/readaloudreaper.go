package main

import (
	"context"
	"desktop/internal/creditsid"
	"errors"
	"fmt"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
)

// Whether REAPER is ready to record a chapter with reading: one read-only
// chapter_track_state of the chapter's linked track, compared with REAPER's arms. It is asked on demand (the dialog
// opening, the REAPER toggle, before Play, a Refresh), never on a timer, and changes nothing in REAPER.

// The statuses ReadAloudReaperState answers.
const (
	readAloudReady              = "ready"               // the chapter's track is the one track armed
	readAloudNotArmed           = "not_armed"           // nothing is armed
	readAloudOtherArmed         = "other_armed"         // one track is armed, not the chapter's
	readAloudSeveralArmed       = "several_armed"       // more than one track is armed
	readAloudNoLink             = "no_link"             // the chapter has no single linked track in REAPER
	readAloudRecordingHere      = "recording_here"      // REAPER records and the chapter's track is the one track armed: a take the Booth can follow
	readAloudRecordingElsewhere = "recording_elsewhere" // REAPER records on some other arming: nothing the Booth can follow
	readAloudUnavailable        = "unavailable"         // REAPER could not be asked
)

// The reasons that go with no_link and unavailable (unavailable also uses reaperStandalone, reaperNotRunning and
// refusedFailed).
const (
	readAloudUnlinked     = "unlinked"
	readAloudSeveralLinks = "several_links"
	readAloudTrackMissing = "track_missing"
	// readAloudUnsupported is the linked DAW not reporting the capability the press needs.
	readAloudUnsupported = "unsupported"
)

// readAloudReaperState is the answer: Status, a Reason for no_link and unavailable, and a Message in the narrator's words.
// TrackGUID is the linked track REAPER was asked about; ArmedCount, Playing and Recording are what REAPER said, present
// only once it answered.
type readAloudReaperState struct {
	Status     string `json:"status"`
	Reason     string `json:"reason,omitempty"`
	Message    string `json:"message"`
	TrackGUID  string `json:"trackGuid,omitempty"`
	ArmedCount *int   `json:"armedCount,omitempty"`
	// ArmedTrackGUIDs are the tracks REAPER has armed, when it named all of them (none from a bridge script older than the field, or with more
	// armed than it lists): the Booth follows a lane armed in REAPER by hand with them (#3429).
	ArmedTrackGUIDs []string `json:"armedTrackGuids,omitempty"`
	Playing         bool     `json:"playing"`
	Recording       bool     `json:"recording"`
}

const (
	messageReaperOff = "REAPER is not connected to this app. To record with reading, open REAPER; the app connects to it by itself."
)

// trackStateReader is the Track state role's read of chapter_track_state, as the binding needs it (a fake in tests):
// an alias of dawport.TrackStateReader, the role interface this file and
// teleprompterinput.go promote their identical local seam onto.
type trackStateReader = dawport.TrackStateReader

// The REAPER bridge has the itemless read; without it TrackStateNoItems would quietly fall back to the full one.
var _ dawport.ItemlessStateReader = (*bridge.Actions)(nil)

// ReadAloudReaperState answers whether REAPER is ready to record chapterID with reading:
// its linked track the one track armed, and REAPER not already recording. A
// chapter with no link, a REAPER that is not there are answers, not errors; only
// a chapter the manuscript does not have is an error. It reads, and changes nothing in REAPER.
func (h *Host) ReadAloudReaperState(chapterID string) (string, error) {
	svc := h.services()
	// The page shows this read and keeps what it has until the answer comes: a REAPER on a slow link is waited for (#3647).
	return encodeBinding(readAloudReaperStateIn(bridge.PatientRead(context.Background()), svc, trackStateReaderFrom(svc), chapterID))
}

// trackStateReaderFrom asks svc's DAW port resolver for the Track state role: nil, exactly as
// svc.actions being nil once was, when there is no resolver, no adapter, the capability is toggled off, or REAPER is
// not reachable right now. readAloudReaperStateIn and teleprompterReaperInputIn already turn that into "unavailable"
// or a specific reason.
func trackStateReaderFrom(svc hostServices) trackStateReader {
	if svc.dawPortResolver == nil {
		return nil
	}
	reader, err := dawport.Role[dawport.TrackStateReader](svc.dawPortResolver, dawport.CapTrackState)
	if err != nil {
		return nil
	}
	return reader
}

func readAloudReaperStateIn(ctx context.Context, svc hostServices, reader trackStateReader, chapterID string) (readAloudReaperState, error) {
	title, links, err := chapterLinksFor(svc, chapterID)
	if err != nil {
		return readAloudReaperState{}, err
	}
	switch {
	case len(links) == 0:
		return readAloudReaperState{Status: readAloudNoLink, Reason: readAloudUnlinked,
			Message: fmt.Sprintf("%q has no linked %s. Link it to its REAPER %s in the audio engine panel.", title, layoutNoun(svc), layoutNoun(svc))}, nil
	case len(links) > 1:
		return readAloudReaperState{Status: readAloudNoLink, Reason: readAloudSeveralLinks,
			Message: fmt.Sprintf("%q is linked to %d %ss. Keep the one to record on, in the audio engine panel.", title, len(links), layoutNoun(svc))}, nil
	}
	guid := links[0]
	// A chapter linked to a folder of voices records on its voice (svc.boothVoices, else the Narrator): its arms are the voice's. A
	// folder with no voices keeps the folder, and Record says why it cannot start.
	if voice, refused, err := recordTarget(svc, chapterID, guid); err != nil {
		return readAloudReaperState{}, err
	} else if refused == nil {
		guid = voice
	}
	if status := reaperStatus(svc); status.Connection != reaperConnected {
		return unavailable(status.Connection, readAloudConnectionMessage(status.Connection)), nil
	}
	if reader == nil {
		return unavailable(reaperStandalone, messageReaperOff), nil
	}
	state, err := dawport.TrackStateNoItems(ctx, reader, guid)
	if err != nil {
		return readAloudRefusal(err, title, guid), nil
	}
	return classifyReadAloud(state, title, guid), nil
}

// chapterLinksFor is the chapter's display title and its confirmed track GUIDs, or an error for a chapter the manuscript
// does not have. The opening and closing credits count as chapters.
func chapterLinksFor(svc hostServices, chapterID string) (string, []string, error) {
	documentID, store, err := mappingContext(svc)
	if err != nil {
		return "", nil, err
	}
	title, found := "", false
	// The opening and closing credits are recorded like a chapter but are never in the manuscript's chapter list.
	if kind, ok := creditsid.Kind(chapterID); ok {
		title, found = creditsid.Title(kind), true
	} else {
		raw, ok, err := svc.manuscript.ChapterTitle(chapterID)
		if err != nil {
			return "", nil, err
		}
		if ok {
			title, found = displayTitle(raw), true
		}
	}
	if !found {
		return "", nil, fmt.Errorf("that chapter is not part of the current manuscript")
	}
	mappings, err := store.List(documentID)
	if err != nil {
		return "", nil, err
	}
	var guids []string
	for _, mapping := range mappings {
		if mapping.ChapterID == chapterID {
			guids = append(guids, mapping.TrackGUID)
		}
	}
	return title, guids, nil
}

func unavailable(reason, message string) readAloudReaperState {
	return readAloudReaperState{Status: readAloudUnavailable, Reason: reason, Message: message}
}

func readAloudConnectionMessage(connection string) string {
	if connection == reaperNotRunning {
		return messageNotRunning
	}
	return messageReaperOff
}

func readAloudRefusal(err error, title, guid string) readAloudReaperState {
	switch {
	case errors.Is(err, bridge.ErrStale):
		return readAloudReaperState{Status: readAloudNoLink, Reason: readAloudTrackMissing, TrackGUID: guid,
			Message: fmt.Sprintf("The track linked to %q is no longer in the REAPER project. Link it again in the audio engine panel.", title)}
	case errors.Is(err, bridge.ErrNoAnswer):
		return unavailable(reaperNotRunning, messageNotRunning)
	case errors.Is(err, bridge.ErrUnavailable):
		return unavailable(reaperStandalone, messageReaperOff)
	}
	return unavailable(refusedFailed, fmt.Sprintf("Could not read REAPER's tracks: %v", err))
}

// classifyReadAloud compares REAPER's arms with the chapter's track: ready only when it is the one track armed and
// REAPER is not recording. A recording on that same one armed track is recording_here (Record was pressed in REAPER on the lane the Booth
// armed, and the Booth follows it); any other recording is recording_elsewhere.
func classifyReadAloud(state bridge.TrackState, title, guid string) readAloudReaperState {
	armed := state.ArmedCount
	answer := readAloudReaperState{TrackGUID: guid, ArmedCount: &armed, Playing: state.Playing, Recording: state.Recording}
	if armed > 0 && len(state.ArmedGUIDs) == armed {
		answer.ArmedTrackGUIDs = state.ArmedGUIDs
	}
	switch {
	case state.Recording && armed == 1 && state.TrackArmed:
		answer.Status, answer.Message = readAloudRecordingHere, fmt.Sprintf("REAPER is recording on the track for %q.", title)
	case state.Recording:
		answer.Status, answer.Message = readAloudRecordingElsewhere, "REAPER is already recording. Stop it in REAPER before recording with reading."
	case armed == 0:
		answer.Status, answer.Message = readAloudNotArmed, fmt.Sprintf("The track for %q is not armed in REAPER.", title)
	case armed > 1:
		answer.Status, answer.Message = readAloudSeveralArmed, fmt.Sprintf("%d tracks are armed in REAPER. Only the track for %q should be.", armed, title)
	case !state.TrackArmed:
		answer.Status, answer.Message = readAloudOtherArmed, fmt.Sprintf("Another track is armed in REAPER, not the one for %q.", title)
	default:
		answer.Status, answer.Message = readAloudReady, fmt.Sprintf("The track for %q is armed and ready.", title)
	}
	return answer
}
