package main

import (
	"context"
	"go/ast"
	"go/parser"
	"go/token"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport"
	"desktop/internal/dawport/dawporttest"
)

// fakeRecorder stands in for bridge.Actions' Recorder role (its own tests drive a fake REAPER through the file
// protocol, and the Lua harness the command): it records what was asked and answers what the test set.
type fakeRecorder struct {
	armGUID string
	armed   bridge.Armed
	armErr  error

	startGUID string
	startOpts dawport.RecordOptions
	started   bridge.RecordStarted
	startErr  error
	// startErrOnce is answered to the first RecordStart only.
	startErrOnce error
	// startAnswers is answered to the first RecordStarts, in order; startRules is the rule of each.
	startAnswers []error
	startRules   []bridge.StartRule

	// calls is every command in the order it was sent: "ArmOnly", "RecordStart", "RecordStop".
	calls []string

	stopCalls int
	stopped   bridge.RecordStopped
	stopErr   error

	ended func(bridge.RecordEnded)
}

var _ dawport.Recorder = (*fakeRecorder)(nil)

func (f *fakeRecorder) ArmOnly(_ context.Context, guid string) (bridge.Armed, error) {
	f.calls = append(f.calls, "ArmOnly")
	f.armGUID = guid
	if f.armErr != nil {
		return bridge.Armed{}, f.armErr
	}
	armed := f.armed
	armed.TrackGUID = guid
	return armed, nil
}

func (f *fakeRecorder) RecordStart(_ context.Context, guid string, opts dawport.RecordOptions) (bridge.RecordStarted, error) {
	f.calls = append(f.calls, "RecordStart")
	f.startGUID, f.startOpts = guid, opts
	f.startRules = append(f.startRules, opts.Start)
	if len(f.startAnswers) > 0 {
		err := f.startAnswers[0]
		f.startAnswers = f.startAnswers[1:]
		return bridge.RecordStarted{}, err
	}
	if err := f.startErrOnce; err != nil {
		f.startErrOnce = nil
		return bridge.RecordStarted{}, err
	}
	if f.startErr != nil {
		return bridge.RecordStarted{}, f.startErr
	}
	started := f.started
	started.TrackGUID = guid
	return started, nil
}

func (f *fakeRecorder) RecordStop(context.Context) (bridge.RecordStopped, error) {
	f.calls = append(f.calls, "RecordStop")
	f.stopCalls++
	return f.stopped, f.stopErr
}

func (f *fakeRecorder) OnRecordEnded(handler func(bridge.RecordEnded)) { f.ended = handler }

func TestReadAloudRecordStartWithAChapterTheManuscriptDoesNotHaveIsAnError(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	if _, err := readAloudRecordStartIn(context.Background(), host.services(), &fakeRecorder{}, nil, "no-such-chapter"); err == nil {
		t.Fatal("answered for a chapter the manuscript does not have")
	}
}

// recordStart runs Record with state as the track state the preconditions read; nil state means no reader.
func recordStart(t *testing.T, host *Host, recorder dawport.Recorder, state *bridge.TrackState, chapterID string) ReadAloudRecording {
	t.Helper()
	var reader trackStateReader
	if state != nil {
		reader = &fakeTrackStates{state: *state}
	}
	result, err := readAloudRecordStartIn(context.Background(), host.services(), recorder, reader, chapterID)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func TestReadAloudRecordStartArmsThenRecordsFromTheEnd(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	fake := &fakeRecorder{started: bridge.RecordStarted{Position: 12.5}}

	result := recordStart(t, host, fake, &bridge.TrackState{}, ids[0])

	if got := strings.Join(fake.calls, ","); got != "ArmOnly,RecordStart" {
		t.Fatalf("calls = %s, want ArmOnly then RecordStart", got)
	}
	if fake.armGUID != readAloudTrack || fake.startGUID != readAloudTrack || fake.startOpts.Start != bridge.AtEnd {
		t.Fatalf("armed %q, started on %q with %+v; want the chapter's track %q from the end", fake.armGUID, fake.startGUID, fake.startOpts, readAloudTrack)
	}
	if result.Outcome != "started" || result.TrackGUID != readAloudTrack || result.Position == nil || *result.Position != 12.5 {
		t.Fatalf("result = %+v", result)
	}
}

// Other tracks being armed is no longer a refusal: ArmOnly disarms them (the DAW remembers them) and RecordStop puts
// them back.
func TestReadAloudRecordStartWithOtherTracksArmedArmsOnlyTheChapters(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	fake := &fakeRecorder{armed: bridge.Armed{Disarmed: 3, Changed: true}}

	result := recordStart(t, host, fake, &bridge.TrackState{ArmedCount: 3}, ids[0])

	if result.Outcome != "started" {
		t.Fatalf("result = %+v, want started with other tracks armed", result)
	}
	if fake.stopCalls != 0 {
		t.Fatalf("stopCalls = %d, want 0: a good start restores nothing until Stop", fake.stopCalls)
	}
}

func TestReadAloudRecordStartPreconditionsStillRefuseAndChangeNothing(t *testing.T) {
	for name, tc := range map[string]struct {
		state  bridge.TrackState
		reason string
	}{
		"playing":           {bridge.TrackState{Playing: true}, "playing"},
		"already recording": {bridge.TrackState{Recording: true}, "already_recording"},
	} {
		t.Run(name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			fake := &fakeRecorder{}
			result := recordStart(t, host, fake, &tc.state, ids[0])
			if result.Outcome != "refused" || result.Reason != tc.reason || result.Message == "" || len(fake.calls) != 0 {
				t.Fatalf("result = %+v, calls = %v, want a %q refusal with nothing sent", result, fake.calls, tc.reason)
			}
		})
	}
	t.Run("no link", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{}
		if result := recordStart(t, host, fake, &bridge.TrackState{}, ids[1]); result.Reason != readAloudUnlinked || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("several links", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		if _, err := host.seedLink("{00000000-0000-4000-8000-0000000000AA}", ids[0]); err != nil {
			t.Fatal(err)
		}
		fake := &fakeRecorder{}
		if result := recordStart(t, host, fake, &bridge.TrackState{}, ids[0]); result.Reason != readAloudSeveralLinks || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("track missing", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{}
		reader := &fakeTrackStates{err: &bridge.TrackStaleError{GUID: readAloudTrack}}
		result, err := readAloudRecordStartIn(context.Background(), host.services(), fake, reader, ids[0])
		if err != nil || result.Reason != readAloudTrackMissing || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, %v, calls = %v", result, err, fake.calls)
		}
	})
	t.Run("not connected", func(t *testing.T) {
		host, ids := newTestHostForChapterMatch(t)
		linkChapter(t, host, ids[0], readAloudTrack)
		fake := &fakeRecorder{}
		if result := recordStart(t, host, fake, nil, ids[0]); result.Reason != reaperStandalone || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("no record role", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		if result := recordStart(t, host, nil, nil, ids[0]); result.Outcome != "refused" || result.Reason != readAloudUnsupported {
			t.Fatalf("result = %+v", result)
		}
	})
}

func TestReadAloudRecordStartRefusals(t *testing.T) {
	for name, tc := range map[string]struct {
		err    error
		reason string
	}{
		"REAPER is playing":     {bridge.ErrPlaying, "playing"},
		"already recording":     {bridge.ErrAlreadyRecording, "already_recording"},
		"did not start":         {bridge.ErrRecordingDidNotStart, "did_not_start"},
		"a timeout":             {context.DeadlineExceeded, "timeout"},
		"the track is stale":    {&bridge.TrackStaleError{GUID: readAloudTrack}, readAloudTrackMissing},
		"the bridge is offline": {bridge.ErrUnavailable, reaperStandalone},
		"REAPER is not running": {bridge.ErrNoAnswer, reaperNotRunning},
	} {
		t.Run(name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			fake := &fakeRecorder{startErr: tc.err}
			result := recordStart(t, host, fake, nil, ids[0])
			if result.Outcome != "refused" || result.Reason != tc.reason {
				t.Fatalf("result = %+v, want reason %q", result, tc.reason)
			}
		})
	}
}

// A start the DAW refuses after the arms changed asks for them back before answering. For this error (the script's
// "REAPER did not start recording") the Lua record_stop leaves the arms as arm_only left them, since REAPER may still start late (#3610);
// for a refused press the harness pins the restore. This test pins the call.
func TestReadAloudRecordStartThatFailsPutsTheArmsBack(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	fake := &fakeRecorder{armed: bridge.Armed{Disarmed: 1, Changed: true}, startErr: bridge.ErrRecordingDidNotStart}

	result := recordStart(t, host, fake, nil, ids[0])

	if result.Reason != "did_not_start" || strings.Join(fake.calls, ",") != "ArmOnly,RecordStart,RecordStop" {
		t.Fatalf("result = %+v, calls = %v", result, fake.calls)
	}
	unchanged := &fakeRecorder{startErr: bridge.ErrRecordingDidNotStart}
	recordStart(t, host, unchanged, nil, ids[0])
	if unchanged.stopCalls != 0 {
		t.Fatalf("stopCalls = %d when ArmOnly changed nothing, want 0", unchanged.stopCalls)
	}
}

// fakeStartPuncher stands in for the Puncher role a start at a punch places the cursor with: it records the time it was
// asked into the recorder's own call list, so a test sees the order of arm, cursor and record.
type fakeStartPuncher struct {
	recorder *fakeRecorder
	at       float64
	preRoll  float64
	err      error
}

func (f *fakeStartPuncher) PunchTo(_ context.Context, wordTime, preRoll float64) (float64, error) {
	f.recorder.calls = append(f.recorder.calls, "PunchTo")
	f.at, f.preRoll = wordTime, preRoll
	return wordTime, f.err
}

func (f *fakeStartPuncher) PlayPosition(context.Context) (dawport.PlayPosition, error) {
	return dawport.PlayPosition{}, nil
}

func (f *fakeStartPuncher) Roll(context.Context, string, float64) (dawport.Result, error) {
	return dawport.Result{}, nil
}

// recordStartAt runs Record at a punch with state as the track state the preconditions read; nil state means no reader.
func recordStartAt(t *testing.T, host *Host, recorder dawport.Recorder, puncher dawport.Puncher, state *bridge.TrackState, chapterID string, at float64) ReadAloudRecording {
	t.Helper()
	var reader trackStateReader
	if state != nil {
		reader = &fakeTrackStates{state: *state}
	}
	result, err := readAloudRecordStartAtIn(context.Background(), host.services(), recorder, puncher, reader, chapterID, at)
	if err != nil {
		t.Fatal(err)
	}
	return result
}

func TestReadAloudRecordStartAtAPunchRecordsFromThere(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	fake := &fakeRecorder{armed: bridge.Armed{Disarmed: 1, Changed: true}, started: bridge.RecordStarted{Position: 30}}
	puncher := &fakeStartPuncher{recorder: fake}

	result := recordStartAt(t, host, fake, puncher, &bridge.TrackState{}, ids[0], 30)

	if got := strings.Join(fake.calls, ","); got != "ArmOnly,PunchTo,RecordStart" {
		t.Fatalf("calls = %s, want ArmOnly, then the cursor placed, then RecordStart", got)
	}
	if puncher.at != 30 || puncher.preRoll != 0 {
		t.Fatalf("cursor placed at %v with pre-roll %v, want 30 with none", puncher.at, puncher.preRoll)
	}
	if fake.armGUID != readAloudTrack || fake.startGUID != readAloudTrack || fake.startOpts.Start != bridge.HereKept {
		t.Fatalf("armed %q, started on %q with %+v; want the chapter's track %q from the cursor", fake.armGUID, fake.startGUID, fake.startOpts, readAloudTrack)
	}
	if result.Outcome != "started" || result.TrackGUID != readAloudTrack || result.Position == nil || *result.Position != 30 || result.Message != readAloudRecordingFrom(30) {
		t.Fatalf("result = %+v", result)
	}
	if fake.stopCalls != 0 {
		t.Fatalf("stopCalls = %d, want 0: a good start restores nothing until Stop", fake.stopCalls)
	}
}

func TestReadAloudRecordStartAtRefusesABadTime(t *testing.T) {
	for name, at := range map[string]float64{
		"negative":          -0.5,
		"not a number":      math.NaN(),
		"positive infinity": math.Inf(1),
		"negative infinity": math.Inf(-1),
	} {
		t.Run(name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			fake := &fakeRecorder{}
			reader := &fakeTrackStates{}
			result, err := readAloudRecordStartAtIn(context.Background(), host.services(), fake, &fakeStartPuncher{recorder: fake}, reader, ids[0], at)
			if err != nil {
				t.Fatal(err)
			}
			if result.Outcome != "refused" || result.Reason != readAloudBadTime || result.Message != readAloudBadTimeSentence {
				t.Fatalf("result = %+v, want a bad_time refusal", result)
			}
			if len(fake.calls) != 0 || len(reader.asked) != 0 {
				t.Fatalf("calls = %v, asked = %v: nothing may be read, armed or moved for a bad time", fake.calls, reader.asked)
			}
		})
	}
}

// The arms and the refusals behave as ReadAloudRecordStart's: every precondition refuses with nothing sent, and a
// cursor or record start that fails after the arms changed asks for them back.
func TestReadAloudRecordStartAtRefusesAsRecordStartDoes(t *testing.T) {
	for name, tc := range map[string]struct {
		state  bridge.TrackState
		reason string
	}{
		"playing":           {bridge.TrackState{Playing: true}, "playing"},
		"already recording": {bridge.TrackState{Recording: true}, "already_recording"},
	} {
		t.Run(name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			fake := &fakeRecorder{}
			result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake}, &tc.state, ids[0], 30)
			if result.Outcome != "refused" || result.Reason != tc.reason || len(fake.calls) != 0 {
				t.Fatalf("result = %+v, calls = %v, want a %q refusal with nothing sent", result, fake.calls, tc.reason)
			}
		})
	}
	t.Run("no link", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{}
		if result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake}, &bridge.TrackState{}, ids[1], 30); result.Reason != readAloudUnlinked || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("not connected", func(t *testing.T) {
		host, ids := newTestHostForChapterMatch(t)
		linkChapter(t, host, ids[0], readAloudTrack)
		fake := &fakeRecorder{}
		if result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake}, nil, ids[0], 30); result.Reason != reaperStandalone || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("no recorder", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		if result := recordStartAt(t, host, nil, &fakeStartPuncher{recorder: &fakeRecorder{}}, nil, ids[0], 30); result.Reason != readAloudUnsupported {
			t.Fatalf("result = %+v", result)
		}
	})
	t.Run("no puncher", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{}
		if result := recordStartAt(t, host, fake, nil, nil, ids[0], 30); result.Reason != readAloudUnsupported || len(fake.calls) != 0 {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("the cursor cannot move", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{armed: bridge.Armed{Disarmed: 1, Changed: true}}
		result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake, err: bridge.ErrPunchWhileRecording}, nil, ids[0], 30)
		if result.Reason != "already_recording" || strings.Join(fake.calls, ",") != "ArmOnly,PunchTo,RecordStop" {
			t.Fatalf("result = %+v, calls = %v, want the arms put back", result, fake.calls)
		}
	})
	t.Run("the start fails", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{armed: bridge.Armed{Disarmed: 1, Changed: true}, startErr: bridge.ErrRecordingDidNotStart}
		result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake}, nil, ids[0], 30)
		if result.Reason != "did_not_start" || strings.Join(fake.calls, ",") != "ArmOnly,PunchTo,RecordStart,RecordStop" {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
	t.Run("an arm the DAW refuses", func(t *testing.T) {
		host, ids := newReadAloudReaperHost(t)
		fake := &fakeRecorder{armErr: &bridge.TrackStaleError{GUID: readAloudTrack}}
		result := recordStartAt(t, host, fake, &fakeStartPuncher{recorder: fake}, nil, ids[0], 30)
		if result.Reason != readAloudTrackMissing || strings.Join(fake.calls, ",") != "ArmOnly" {
			t.Fatalf("result = %+v, calls = %v", result, fake.calls)
		}
	})
}

// The new binding's answers, pinned for the UI's schema: a start at a punch, and the refusals only it has (a bad time,
// the punch role off). Its other refusals are read-aloud-recordings' own.
func TestContractReadAloudRecordStartAt(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	answers := map[string]ReadAloudRecording{}
	started := &fakeRecorder{started: bridge.RecordStarted{Position: 30}}
	answers["started"] = recordStartAt(t, host, started, &fakeStartPuncher{recorder: started}, nil, ids[0], 30)
	answers["bad_time"] = recordStartAt(t, host, &fakeRecorder{}, &fakeStartPuncher{recorder: &fakeRecorder{}}, nil, ids[0], -1)
	answers["no_puncher"] = recordStartAt(t, host, &fakeRecorder{}, nil, nil, ids[0], 30)
	answers["no_link"] = recordStartAt(t, host, &fakeRecorder{}, &fakeStartPuncher{recorder: &fakeRecorder{}}, nil, ids[1], 30)
	contractfile.Check(t, "readaloud-record-start-at", answers)
}

func TestRecordRefusalsNameTheAdapterNotReaper(t *testing.T) {
	err := bridge.ErrAlreadyRecording
	if got := readAloudRecordRefusal("Audacity", err); !strings.Contains(got.Message, "Audacity") || strings.Contains(got.Message, "REAPER") {
		t.Fatalf("message = %q, want it to name Audacity", got.Message)
	}
	if got := readAloudConnectionRefusal("Audacity", reaperStandalone); strings.Contains(got.Message, "REAPER") {
		t.Fatalf("message = %q", got.Message)
	}
	if got := readAloudUnsupportedRefusal("Audacity"); strings.Contains(got.Message, "REAPER") {
		t.Fatalf("message = %q", got.Message)
	}
	// No string literal in this file spells REAPER outside the adapter-name helper (comments are free to).
	fset := token.NewFileSet()
	file, parseErr := parser.ParseFile(fset, "bindings_readaloud_record.go", nil, 0)
	if parseErr != nil {
		t.Fatal(parseErr)
	}
	for _, decl := range file.Decls {
		fn, ok := decl.(*ast.FuncDecl)
		if !ok || fn.Name.Name == "readAloudAdapterName" {
			continue
		}
		ast.Inspect(fn, func(n ast.Node) bool {
			if lit, ok := n.(*ast.BasicLit); ok && lit.Kind == token.STRING {
				if text, _ := strconv.Unquote(lit.Value); strings.Contains(text, "REAPER") {
					t.Errorf("%s: literal %q names REAPER; word it from the adapter's name", fn.Name.Name, text)
				}
			}
			return true
		})
	}
}

func TestReadAloudRecordStartWithNoRecorderIsUnsupported(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	result := recordStart(t, host, nil, nil, ids[0])
	if result.Outcome != "refused" || result.Reason != readAloudUnsupported {
		t.Fatalf("result = %+v", result)
	}
}

func TestReadAloudRecordStopStopsAndRestoresArms(t *testing.T) {
	fake := &fakeRecorder{stopped: bridge.RecordStopped{Restored: 2, Kept: 1, UndoPoints: 2}}
	result, err := readAloudRecordStopIn(context.Background(), "REAPER", fake)
	if err != nil {
		t.Fatal(err)
	}
	if fake.stopCalls != 1 {
		t.Fatalf("stopCalls = %d, want 1", fake.stopCalls)
	}
	if result.Outcome != "stopped" || result.Restored == nil || *result.Restored != 2 || result.Kept == nil || *result.Kept != 1 {
		t.Fatalf("result = %+v", result)
	}
	if result.UndoPoints == nil || *result.UndoPoints != 2 {
		t.Fatalf("undo points = %v, want 2: the points the take left, which the app's Undo takes back", result.UndoPoints)
	}
}

// An older script sends no undo points: the stop says 0, and the app's Undo then cannot take the take back.
func TestReadAloudRecordStopFromAnOlderScriptHasNoUndoPoints(t *testing.T) {
	result, err := readAloudRecordStopIn(context.Background(), "REAPER", &fakeRecorder{stopped: bridge.RecordStopped{Restored: 1}})
	if err != nil || result.UndoPoints == nil || *result.UndoPoints != 0 {
		t.Fatalf("result = %+v, %v", result, err)
	}
}

func TestReadAloudRecordStopLeavesARecordingItDidNotStartAlone(t *testing.T) {
	fake := &fakeRecorder{stopErr: bridge.ErrNotOurRecording}
	result, err := readAloudRecordStopIn(context.Background(), "REAPER", fake)
	if err != nil {
		t.Fatal(err)
	}
	if result.Outcome != "refused" || result.Reason != "not_our_recording" {
		t.Fatalf("result = %+v", result)
	}
}

func TestReadAloudRecordStopWithNoRecorderIsUnsupported(t *testing.T) {
	result, err := readAloudRecordStopIn(context.Background(), "REAPER", nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.Outcome != "refused" || result.Reason != readAloudUnsupported {
		t.Fatalf("result = %+v", result)
	}
}

// The bindings answer JSON, and a successful start remembers the chapter so ServiceShutdown (and OnRecordEnded) can
// clear it again; a standalone host (no bridge.Actions) refuses every one.
func TestReadAloudRecordBindingsAnswerJSON(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	for _, raw := range []func() (string, error){
		func() (string, error) { return host.ReadAloudRecordStart(ids[0]) },
		func() (string, error) { return host.ReadAloudRecordStartAt(ids[0], 30) },
		func() (string, error) { return host.ReadAloudRecordStop() },
	} {
		out, err := raw()
		if err != nil {
			t.Fatal(err)
		}
		if out == "" {
			t.Fatal("empty binding answer")
		}
	}
}

// stopReadAloudRecordingOnShutdown reads recorderFrom(h.services()) fresh, not the recorder setReadAloudRecording was
// given, so on a test host with no dawPortResolver it finds none and only clears the flag; a resolver wired to a fake
// is exactly TestRecorderFromComesFromTheResolver's own case, not repeated here.
func TestServiceShutdownClearsAReadAloudRecordingItStarted(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	host.setReadAloudRecording("chapter-1", &fakeRecorder{})

	host.stopReadAloudRecordingOnShutdown()

	host.mu.RLock()
	chapter := host.readAloudRecordingChapter
	host.mu.RUnlock()
	if chapter != "" {
		t.Fatalf("readAloudRecordingChapter = %q after shutdown, want cleared", chapter)
	}
}

func TestServiceShutdownWithNoRecordingIsANoOp(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	host.stopReadAloudRecordingOnShutdown() // must not panic with nothing recording
}

func TestOnRecordEndedClearsTheChapter(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	fake := &fakeRecorder{}
	host.setReadAloudRecording("chapter-1", fake)

	fake.ended(bridge.RecordEnded{Restored: 1})

	host.mu.RLock()
	chapter := host.readAloudRecordingChapter
	host.mu.RUnlock()
	if chapter != "" {
		t.Fatalf("readAloudRecordingChapter = %q after OnRecordEnded, want cleared", chapter)
	}
}

// A take the narrator stops in the DAW reaches the UI as daw_record_ended with the undo points it left, so the Booth can journal it.
func TestOnRecordEndedTellsTheUIHowManyUndoPointsTheTakeLeft(t *testing.T) {
	var heard []dawRecordEnded
	saved := emitRecordEnded
	emitRecordEnded = func(ended dawRecordEnded) { heard = append(heard, ended) }
	t.Cleanup(func() { emitRecordEnded = saved })
	host, _ := newReadAloudReaperHost(t)
	fake := &fakeRecorder{}
	host.setReadAloudRecording("chapter-1", fake)

	fake.ended(bridge.RecordEnded{Restored: 1, UndoPoints: 2})

	if len(heard) != 1 || heard[0].UndoSteps != 2 {
		t.Fatalf("daw_record_ended = %+v, want one with 2 undo steps", heard)
	}
	contractfile.Check(t, "daw-record-ended", heard[0])
}

// TestRecorderFromComesFromTheResolver pins that the role comes from the resolver: the Record bindings
// source their recorder through recorderFrom, which asks svc.dawPortResolver for the Record role instead of holding a
// bridge client directly.
func TestRecorderFromComesFromTheResolver(t *testing.T) {
	fake := dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(dawport.Supported))
	resolver := dawport.NewResolver(dawport.ResolverConfig{
		Adapter: fake,
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})

	recorder := recorderFrom(hostServices{dawPortResolver: resolver})
	if recorder == nil {
		t.Fatal("no recorder from a resolver with a live adapter")
	}
	if _, err := recorder.ArmOnly(context.Background(), "guid"); err != nil {
		t.Fatalf("ArmOnly: %v", err)
	}
	if calls := fake.Calls(); len(calls) != 1 || calls[0] != "record.ArmOnly" {
		t.Fatalf("the recorder did not come from the resolver: calls = %v", calls)
	}
}

func TestRecorderFromIsNilWithoutAResolver(t *testing.T) {
	if recorder := recorderFrom(hostServices{}); recorder != nil {
		t.Fatalf("recorder = %v, want nil with no resolver", recorder)
	}
}

// The binding's answers, pinned for the UI's schema; other_armed and several_armed now start, since Record
// disarms the others: one record start and record stop per REAPER
// state the mock (`?mockReaper=`) can put a chapter in, plus the stale-track and no-link cases only the host can
// reach. wireContracts.test.ts cross-checks every mock seed but "unavailable" (its own reason, standalone, differs
// from unsupported's here on purpose - the read-aloud-reaper-states golden the same way).
func TestContractReadAloudRecordings(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	answers := map[string]ReadAloudRecording{}
	record := func(name string, fake *fakeRecorder, chapterID string) {
		t.Helper()
		// A nil *fakeRecorder must reach readAloudRecordStartIn as a true nil dawport.Recorder, not a typed nil in a non-nil
		// interface (which would pass its `recorder == nil` check and then panic on the fake's nil receiver).
		var recorder dawport.Recorder
		if fake != nil {
			recorder = fake
		}
		started, err := readAloudRecordStartIn(context.Background(), host.services(), recorder, nil, chapterID)
		if err != nil {
			t.Fatal(err)
		}
		answers[name+".start"] = started
		stopped, err := readAloudRecordStopIn(context.Background(), "REAPER", recorder)
		if err != nil {
			t.Fatal(err)
		}
		answers[name+".stop"] = stopped
	}
	// A stop leaves one undo point, as REAPER 7.82 left "Recorded media" (docs/research/reaper-recording-undo-2026-10-23.md).
	record("ready", &fakeRecorder{started: bridge.RecordStarted{Position: 0}, stopped: bridge.RecordStopped{UndoPoints: 1}}, ids[0])
	record("not_armed", &fakeRecorder{startErr: bridge.ErrNoTrackArmed}, ids[0]) // a start the DAW still refuses for this reason
	record("other_armed", &fakeRecorder{armed: bridge.Armed{Disarmed: 1, Changed: true}}, ids[0])
	record("several_armed", &fakeRecorder{armed: bridge.Armed{Disarmed: 3, Changed: true}}, ids[0])
	record("recording_elsewhere", &fakeRecorder{armErr: bridge.ErrAlreadyRecording, startErr: bridge.ErrAlreadyRecording}, ids[0])
	record("recording_here", &fakeRecorder{armErr: bridge.ErrAlreadyRecording, startErr: bridge.ErrAlreadyRecording}, ids[0]) // a press while REAPER records on this lane is refused the same
	record("track_missing", &fakeRecorder{armErr: &bridge.TrackStaleError{GUID: readAloudTrack}, startErr: &bridge.TrackStaleError{GUID: readAloudTrack}}, ids[0])
	record("unsupported", nil, ids[0])
	record("no_link", &fakeRecorder{}, ids[1])
	// A start the DAW took and never confirmed (#4355): the reason the page reads to say it cannot tell.
	record("unconfirmed", &fakeRecorder{startErr: bridge.ErrAnswerLate}, ids[0])
	contractfile.Check(t, "read-aloud-recordings", answers)
}

// A record start REAPER has read and never confirmed is not known to have failed (#4355): the answer says so, and record_stop goes behind it
// whether or not the arms changed, so a late start is never left running.
func TestReadAloudRecordStartNeverConfirmedIsUnknownAndCalledOffInTheDAW(t *testing.T) {
	for name, changed := range map[string]bool{"arms changed": true, "lane already armed": false} {
		t.Run(name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			fake := &fakeRecorder{armed: bridge.Armed{Changed: changed}, startErr: bridge.ErrAnswerLate}

			result := recordStart(t, host, fake, nil, ids[0])

			if result.Outcome != "refused" || result.Reason != readAloudUnconfirmed || strings.Contains(result.Message, "did not") {
				t.Fatalf("result = %+v, want an unconfirmed start that claims no failure", result)
			}
			if got := strings.Join(fake.calls, ","); got != "ArmOnly,RecordStart,RecordStop" {
				t.Fatalf("calls = %s, want record_stop behind the start", got)
			}
		})
	}
}

// An arm or cursor move REAPER never confirmed means the record command was never sent: the take is known not to have started.
func TestReadAloudRecordStartThatNeverSentRecordIsKnownNotToHaveStarted(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	arm := &fakeRecorder{armErr: bridge.ErrAnswerLate}
	result := recordStart(t, host, arm, nil, ids[0])
	if result.Reason != "timeout" || !strings.Contains(result.Message, "no take was started") || strings.Join(arm.calls, ",") != "ArmOnly,RecordStop" {
		t.Fatalf("late arm: result = %+v, calls = %v", result, arm.calls)
	}

	punch := &fakeRecorder{armed: bridge.Armed{Changed: true}}
	result = recordStartAt(t, host, punch, &fakeStartPuncher{recorder: punch, err: bridge.ErrAnswerLate}, nil, ids[0], 30)
	if result.Reason != "timeout" || !strings.Contains(result.Message, "no take was started") || strings.Join(punch.calls, ",") != "ArmOnly,PunchTo,RecordStop" {
		t.Fatalf("late punch: result = %+v, calls = %v", result, punch.calls)
	}
}

// bridgeReaper is REAPER's end of a real bridge folder: it reads (deletes) command files and, when reading is true, answers arm_only.
// It never answers record_start or record_stop.
type bridgeReaper struct {
	dir  string
	mu   sync.Mutex
	read []string
}

func newBridgeRecorder(t *testing.T) (*bridge.Actions, *bridgeReaper) {
	t.Helper()
	dir := t.TempDir()
	client, err := bridge.New(dir)
	if err != nil {
		t.Fatal(err)
	}
	actions := bridge.NewActions(client, func(string) error { return nil })
	actions.SetTimeout(100 * time.Millisecond)
	actions.SetLateWait(100 * time.Millisecond)
	reaper := &bridgeReaper{dir: dir}
	done := make(chan struct{})
	var stopped sync.WaitGroup
	stopped.Add(1)
	go func() {
		defer stopped.Done()
		for {
			select {
			case <-done:
				return
			case <-time.After(5 * time.Millisecond):
				_ = client.Dispatch()
			}
		}
	}()
	t.Cleanup(func() { close(done); stopped.Wait() })
	return actions, reaper
}

// take reads the commands now waiting, in name order as REAPER does, and answers each arm_only.
func (r *bridgeReaper) take(t *testing.T) {
	t.Helper()
	files, _ := filepath.Glob(filepath.Join(r.dir, "commands", "*.cmd"))
	sort.Strings(files)
	for _, file := range files {
		content, err := os.ReadFile(file)
		if err != nil || os.Remove(file) != nil {
			continue
		}
		fields, err := bridge.DecodeFields(string(content))
		if err != nil || len(fields) < 3 {
			continue
		}
		r.mu.Lock()
		r.read = append(r.read, fields[1])
		r.mu.Unlock()
		if fields[1] == "arm_only" {
			log, err := os.OpenFile(filepath.Join(r.dir, "events.log"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
			if err != nil {
				t.Error(err)
				return
			}
			_, _ = log.WriteString(bridge.EncodeFields([]string{"ARMED", fields[2], fields[3], "0", "0", "0"}) + "\n")
			_ = log.Close()
		}
	}
}

// readsUpTo reads commands until it has read command, then no more.
func (r *bridgeReaper) readsUpTo(t *testing.T, command string) chan struct{} {
	t.Helper()
	got := make(chan struct{})
	go func() {
		defer close(got)
		for deadline := time.Now().Add(5 * time.Second); time.Now().Before(deadline); time.Sleep(2 * time.Millisecond) {
			r.take(t)
			r.mu.Lock()
			seen := slices.Contains(r.read, command)
			r.mu.Unlock()
			if seen {
				return
			}
		}
		t.Errorf("REAPER never saw %s", command)
	}()
	return got
}

// REAPER reads record_start and then nothing for longer than any wait: the record_stop behind it must still be in the folder, and a
// later client of the same folder must not overwrite it (#4355).
func TestRecordStopBehindAnUnconfirmedStartStaysUntilReaperReadsIt(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	actions, reaper := newBridgeRecorder(t)
	read := reaper.readsUpTo(t, "record_start")

	result, err := readAloudRecordStartIn(context.Background(), host.services(), actions, nil, ids[0])
	<-read
	if err != nil || result.Reason != readAloudUnconfirmed {
		t.Fatalf("start = %+v, %v", result, err)
	}
	time.Sleep(400 * time.Millisecond) // past every wait the bridge has

	client, err := bridge.New(reaper.dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := client.Send("ping", []string{"later"}); err != nil {
		t.Fatal(err)
	}
	reaper.take(t)
	if got := strings.Join(reaper.read, ","); got != "arm_only,record_start,record_stop,ping" {
		t.Fatalf("REAPER read %s, want the record_stop to have waited for it", got)
	}
}

// The app closing while a start is out leaves record_stop behind it (#4355).
func TestShutdownWithAStartOutLeavesAStopBehindIt(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	actions, reaper := newBridgeRecorder(t)
	actions.SetTimeout(20 * time.Second)
	read := reaper.readsUpTo(t, "record_start")
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	finished := make(chan struct{})
	done := host.startingRecording(cancel, actions)
	go func() {
		defer close(finished)
		defer done()
		_, _ = readAloudRecordStartIn(ctx, host.services(), actions, nil, ids[0])
	}()
	<-read

	host.stopReadAloudRecordingOnShutdown()
	<-finished
	reaper.take(t)

	if !slices.Contains(reaper.read, "record_stop") {
		t.Fatalf("REAPER read %v, want a record_stop behind the start", reaper.read)
	}
}

// The narrator's (or a called-off take's) stop while REAPER is frozen waits in the folder for it (#4355), also when REAPER no longer
// resolves as a recorder.
func TestRecordStopWhileReaperIsFrozenIsNotWithdrawn(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	actions, reaper := newBridgeRecorder(t)
	host.setReadAloudRecording("c1", actions)

	if _, err := host.ReadAloudRecordStop(); err != nil {
		t.Fatal(err)
	}
	time.Sleep(300 * time.Millisecond)
	reaper.take(t)

	if got := strings.Join(reaper.read, ","); got != "record_stop" {
		t.Fatalf("REAPER read %q, want the record_stop to have waited for it", got)
	}
}

// Closing the app during a take while REAPER is frozen, and no longer resolves as a recorder, still leaves the stop for it (#4355).
func TestClosingTheAppWhileReaperIsFrozenLeavesTheStop(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	actions, reaper := newBridgeRecorder(t)
	host.setReadAloudRecording("c1", actions)
	if recorderFrom(host.services()) != nil {
		t.Fatal("this test needs a DAW that does not resolve as a recorder")
	}

	host.stopReadAloudRecordingOnShutdown()
	time.Sleep(300 * time.Millisecond)
	reaper.take(t)

	if got := strings.Join(reaper.read, ","); got != "record_stop" {
		t.Fatalf("REAPER read %q, want the record_stop to have waited for it", got)
	}
}

func TestRecordFromTheEndSendsItsOwnRule(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	start := func(fake *fakeRecorder) ReadAloudRecording {
		t.Helper()
		result, err := readAloudRecordStartFrom(context.Background(), host.services(), fake, nil, &fakeTrackStates{}, ids[0], nil, true)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}

	fake := &fakeRecorder{started: bridge.RecordStarted{Position: 20}}
	if result := start(fake); result.Outcome != "started" || fake.startOpts.Start != bridge.AtEndOnly {
		t.Fatalf("result = %+v with %+v; want a start from the end only", result, fake.startOpts)
	}
}

// #5045: a script from before the end-only rules still records from the end: the cursor is moved off the last stop, then the plain end rule is
// sent. A second refusal is said, and the arms go back.
func TestRecordFromTheEndStartsOnAnOlderScript(t *testing.T) {
	for name, at := range map[string]struct {
		chapterEnd bool
		want       []bridge.StartRule
	}{
		"one track":      {false, []bridge.StartRule{bridge.AtEndOnly, bridge.AtEnd}},
		"a voice folder": {true, []bridge.StartRule{bridge.ChapterEndOnly, bridge.ChapterEnd}},
	} {
		t.Run(name, func(t *testing.T) {
			first := dawport.RecordOptions{Start: at.want[0]}
			if at.chapterEnd {
				first.Folder, first.NotVoice = "{F}", []string{"{M}"}
			}
			recorder := &fakeRecorder{started: bridge.RecordStarted{Position: 20}}
			moved := &movingPuncher{recorder: recorder}
			if _, err := recordFromTheEndWithAnOlderScript(context.Background(), recorder, moved, "{T}", first); err != nil {
				t.Fatal(err)
			}
			want := first
			want.Start = at.want[1]
			if !reflect.DeepEqual(recorder.startOpts, want) || strings.Join(recorder.calls, ",") != "PunchTo,RecordStart" {
				t.Fatalf("sent %+v after %v", recorder.startOpts, recorder.calls)
			}
		})
	}

	host, ids := newReadAloudReaperHost(t)
	start := func(recorder *fakeRecorder) ReadAloudRecording {
		t.Helper()
		result, err := readAloudRecordStartFrom(context.Background(), host.services(), recorder, nil, &fakeTrackStates{}, ids[0], nil, true)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}
	once := &fakeRecorder{startErrOnce: bridge.ErrScriptOutdated, started: bridge.RecordStarted{Position: 20}}
	if result := start(once); result.Outcome != "started" || once.startOpts.Start != bridge.AtEnd {
		t.Fatalf("result = %+v with %+v", result, once.startOpts)
	}
	always := &fakeRecorder{startErr: bridge.ErrScriptOutdated, armed: bridge.Armed{Changed: true}}
	if result := start(always); result.Outcome != "refused" || result.Reason != refusedScriptOutdated || always.stopCalls != 1 {
		t.Fatalf("result = %+v, stops %d", result, always.stopCalls)
	}
}

// #5052: Stop on a take started in the DAW stops it; with nothing recording any more it is simply stopped, and a script too old to stop it
// says so.
func TestStopOfATakeStartedInTheDaw(t *testing.T) {
	for name, at := range map[string]struct {
		err       error
		recording bool
		outcome   string
		reason    string
	}{
		"stopped":                 {nil, true, "stopped", ""},
		"already over":            {bridge.ErrNotOurRecording, false, "stopped", ""},
		"a script that cannot":    {bridge.ErrNotOurRecording, true, "refused", refusedScriptOutdated},
		"the DAW does not answer": {bridge.ErrNoAnswer, true, "refused", reaperNotRunning},
	} {
		t.Run(name, func(t *testing.T) {
			result := stopDawTake(&fakeTakeStopper{err: at.err}, "REAPER", func() (bool, bool) { return at.recording, true })
			if result.Outcome != at.outcome || result.Reason != at.reason {
				t.Fatalf("got %+v", result)
			}
		})
	}
}

type fakeTakeStopper struct{ err error }

func (f *fakeTakeStopper) StopAnyRecording(context.Context) (dawport.RecordStopped, error) {
	return dawport.RecordStopped{}, f.err
}

type movingPuncher struct {
	fakePuncherRole
	recorder *fakeRecorder
}

func (m *movingPuncher) PunchTo(context.Context, float64, float64) (float64, error) {
	m.recorder.calls = append(m.recorder.calls, "PunchTo")
	return 0, nil
}

// #5060: a start at a chosen place never records over audio REAPER would not keep: where the setting or lanes would not keep it, or the
// script cannot say, the same press records after the last audio, and says so.
func TestReadAloudRecordStartAtGoesToTheEndWhereTheAudioWouldNotBeKept(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	for name, at := range map[string]struct {
		answers []error
		want    []bridge.StartRule
	}{
		"kept":            {nil, []bridge.StartRule{bridge.HereKept}},
		"not kept":        {[]error{bridge.ErrOverlapNotKept}, []bridge.StartRule{bridge.HereKept, bridge.AtEndOnly}},
		"an older script": {[]error{bridge.ErrScriptOutdated, bridge.ErrScriptOutdated}, []bridge.StartRule{bridge.HereKept, bridge.AtEndOnly, bridge.AtEnd}},
	} {
		t.Run(name, func(t *testing.T) {
			recorder := &fakeRecorder{startAnswers: at.answers, started: bridge.RecordStarted{Position: 20}}
			result, err := readAloudRecordStartAtIn(context.Background(), host.services(), recorder, fakePuncherRole{}, &fakeTrackStates{}, ids[0], 12)
			if err != nil {
				t.Fatal(err)
			}
			if result.Outcome != "started" || result.Appended != (len(at.want) > 1) || !reflect.DeepEqual(recorder.startRules, at.want) {
				t.Fatalf("got %+v after %v", result, recorder.startRules)
			}
		})
	}
}
