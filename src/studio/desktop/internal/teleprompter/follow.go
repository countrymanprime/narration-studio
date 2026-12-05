package teleprompter

import (
	"encoding/json"
	"strconv"
	"sync"

	"desktop/internal/compare"
	"desktop/internal/scripttrack"
)

// clockEventType is the line a `--clock` sidecar prints before its first chunk, as each chunk arrives, and (with
// "event": true) just before each engine event: the stream time the script tracker reads at that moment (wall time less
// pauses for a microphone, audio consumed for a file). The host consumes it and never relays it.
const clockEventType = "clock"

// segmentCheckEventType is the sidecar's line carrying the confirmation pass's words for a closed segment, consumed by the
// host and never relayed; flagCheckEventType is the line the host relays in its place, one per settled flag.
const (
	segmentCheckEventType = "segment_check"
	flagCheckEventType    = "flag_check"
)

// follower follows the read in the host, as the sidecar once did (docs/research/sidecar-go-vs-python.md, step 2):
// the Booth's script tracker runs on the engine events the host relays, at the sidecar's own clock, and its position
// and flag events go out right after the engine event that caused them, in the order the sidecar printed them.
type follower struct {
	// sending is held from taking the `script` event until it has been delivered (sendScript). The session's start (`begin`) and the
	// sidecar's first line both send it; whichever finds it taken waits for the one delivering it, else its own line could reach the UI first.
	sending sync.Mutex
	mu      sync.Mutex
	// +checklocks:mu
	tracker *scripttrack.FlaggingTracker
	// +checklocks:mu
	startWord *int
	// +checklocks:mu
	started bool
	// now is the newest clock line's time: an engine event's own, the one the sidecar's tracker read for it.
	// +checklocks:mu
	now float64
	// script is the `script` event, sent once (takeScript) before anything else the session sends.
	// +checklocks:mu
	script json.RawMessage
	// seeks are the words Seek asked for since the last chunk, applied at the next one as the sidecar read its control file.
	// +checklocks:mu
	seeks []int
}

func newFollower(script scripttrack.ChapterScript, startWord *int) *follower {
	return &follower{
		tracker: spokenFlagging(script), startWord: startWord,
		script: compactLine(scripttrack.ScriptEvent(script)),
	}
}

// takeScript is the `script` event the first time it is asked for, then nil.
func (f *follower) takeScript() json.RawMessage {
	f.mu.Lock()
	defer f.mu.Unlock()
	script := f.script
	f.script = nil
	return script
}

// eventClock is a clock line printed just before an engine event: the time that event is followed at.
func (f *follower) eventClock(t float64) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.now = t
}

// seek moves the tracker to a script word at the next chunk.
func (f *follower) seek(word int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.seeks = append(f.seeks, word)
}

// clock handles a clock line: the first is the session's start, where a start word places the tracker; each later one is
// a chunk, where the seeks asked for since are applied and the tracker's clock moves on.
func (f *follower) clock(t float64) []json.RawMessage {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.now = t
	lines := []json.RawMessage{}
	if !f.started {
		f.started = true
		if f.startWord != nil {
			lines = appendPositions(lines, f.tracker.ResetTo(*f.startWord, t))
		}
		return lines
	}
	for _, word := range f.seeks {
		lines = appendPositions(lines, f.tracker.ResetTo(word, t))
	}
	f.seeks = nil
	return appendPositions(lines, f.tracker.Tick(t))
}

// event handles an engine event the sidecar printed: the positions it moved the tracker to, then the flags of a segment
// it closed. A line the tracker cannot read is not followed.
func (f *follower) event(raw json.RawMessage) []json.RawMessage {
	event, err := scripttrack.ParseEvent(raw)
	if err != nil {
		return nil
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	positions, flags := f.tracker.Feed(event, f.now)
	lines := appendPositions(nil, positions)
	for _, flag := range flags {
		lines = append(lines, compactLine(compare.PyOrdered{
			{Key: "type", Value: "flag"}, {Key: "id", Value: flag.ID}, {Key: "kind", Value: flag.Kind},
			{Key: "start", Value: flag.Start}, {Key: "end", Value: flag.End}, {Key: "heard", Value: flag.Heard},
		}))
	}
	return lines
}

// check settles the flags of a closed segment from a `segment_check` line: one `flag_check` per flag, confirmed or cleared.
// A check that carries an error, or no words, settles nothing, and a line the host cannot read is not followed.
func (f *follower) check(raw json.RawMessage) []json.RawMessage {
	var line struct {
		Segment *float64 `json:"segment"`
		Error   string   `json:"error"`
		Words   []struct {
			Word  string  `json:"word"`
			Start float64 `json:"start"`
			End   float64 `json:"end"`
		} `json:"words"`
	}
	if json.Unmarshal(raw, &line) != nil || line.Error != "" || line.Segment == nil {
		return nil
	}
	words := make([]scripttrack.CheckedWord, 0, len(line.Words))
	for _, w := range line.Words {
		words = append(words, scripttrack.CheckedWord{Word: w.Word, Start: w.Start, End: w.End})
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	var lines []json.RawMessage
	for _, settled := range f.tracker.Check(*line.Segment, words) {
		lines = append(lines, compactLine(compare.PyOrdered{{Key: "type", Value: flagCheckEventType}, {Key: "id", Value: settled.ID}, {Key: "state", Value: settled.State}}))
	}
	return lines
}

// appendPositions writes position events as the sidecar printed them.
func appendPositions(lines []json.RawMessage, positions []scripttrack.Position) []json.RawMessage {
	for _, p := range positions {
		var jump, skipped any
		if p.Jump != "" {
			jump = p.Jump
		}
		if p.Skipped != nil {
			skipped = []any{p.Skipped.From, p.Skipped.To}
		}
		lines = append(lines, compactLine(compare.PyOrdered{
			{Key: "type", Value: positionEventType}, {Key: "read", Value: p.Read}, {Key: "committed", Value: p.Committed},
			{Key: "status", Value: p.Status}, {Key: "jump", Value: jump}, {Key: "skipped", Value: skipped},
		}))
	}
	return lines
}

func compactLine(v any) json.RawMessage { return json.RawMessage(compare.DumpPy(v, false)) }

// followed is the script and start word the host follows the planned session with (plan checked the start word), or
// why it cannot read the script. A Script session's file must be written first.
func (plan launch) followed() (scripttrack.ChapterScript, *int, error) {
	var startWord *int
	if plan.startWord != "" {
		word, _ := strconv.Atoi(plan.startWord)
		startWord = &word
	}
	var script scripttrack.ChapterScript
	var err error
	if plan.scriptFile != "" {
		script, err = scripttrack.LoadTextScript(plan.scriptFile, plan.chapter, plan.scriptTitle)
	} else {
		script, err = scripttrack.LoadChapterScript(plan.manuscript, plan.chapter)
	}
	return script, startWord, err
}

// startFollowing makes the host follow the session about to start. Its `script` event, which the sidecar printed as it
// started, goes out once the session runs (sendScript), or before the sidecar's first line if that comes sooner.
func (s *Service) startFollowing(script scripttrack.ChapterScript, startWord *int) {
	follow := newFollower(script, startWord)
	s.mu.Lock()
	s.follow = follow
	s.mu.Unlock()
}

// sendScript sends the followed session's `script` event if it has not gone out yet. It returns once the event is out, sent by this
// call or by another that was already sending it.
func (s *Service) sendScript(follow *follower) {
	follow.sending.Lock()
	defer follow.sending.Unlock()
	if script := follow.takeScript(); script != nil {
		s.relay("script", script)
	}
}

// spokenFlagging is the Booth's tracker: it follows a word said like the script's (a homophone, a possessive, "twelve" for
// "12") as well as one spelt like it.
func spokenFlagging(script scripttrack.ChapterScript) *scripttrack.FlaggingTracker {
	tracker := scripttrack.NewFlagging(script.Tokens, script.Heading)
	tracker.SpokenForms()
	return tracker
}
