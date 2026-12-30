package bridge

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"
)

func TestTheTransportCommandsAreExperimentalAndRefusedWhileTheSettingIsOff(t *testing.T) {
	actions, client, dir := newActionsSession(t, false)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string { return nil })
	if _, err := actions.ArmOnly(context.Background(), testTrack); !errors.Is(err, errGateRefused) {
		t.Fatalf("ArmOnly: %v", err)
	}
	if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{}); !errors.Is(err, errGateRefused) {
		t.Fatalf("RecordStart: %v", err)
	}
	if _, err := actions.RecordStop(context.Background()); !errors.Is(err, errGateRefused) {
		t.Fatalf("RecordStop: %v", err)
	}
	time.Sleep(20 * time.Millisecond)
	if len(fake.commands()) != 0 {
		t.Fatalf("commands were written: %v", fake.commands())
	}
	for _, command := range []string{"arm_only", "record_start", "record_stop"} {
		if !Experimental(command) {
			t.Errorf("%s must stay experimental until the verification pass", command)
		}
	}
}

func TestArmOnlySendsTheTrackAndReadsWhatChanged(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"ARMED", run(command), testTrack, "2", "1"}}
	})
	got, err := actions.ArmOnly(context.Background(), testTrack)
	if err != nil {
		t.Fatal(err)
	}
	if got != (Armed{TrackGUID: testTrack, Disarmed: 2, Changed: true}) {
		t.Fatalf("got %+v", got)
	}
	if command := fake.commands()[0]; command[1] != "arm_only" || command[3] != testTrack {
		t.Fatalf("command = %v", command)
	}
}

func TestArmOnlyRefusesATrackThatIsGoneAndWhileRecording(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	answer := [][]string{{"TRACK_STALE", "", testTrack}}
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		answer[0][1] = run(command)
		return answer
	})
	if _, err := actions.ArmOnly(context.Background(), testTrack); !errors.Is(err, ErrStale) {
		t.Fatalf("err = %v, want ErrStale", err)
	}
	answer = [][]string{{"ERROR", "", "REAPER is recording. Stop recording first."}}
	if _, err := actions.ArmOnly(context.Background(), testTrack); !errors.Is(err, ErrRecording) {
		t.Fatalf("err = %v, want ErrRecording", err)
	}
}

func TestArmLaneSendsArmLaneAndTellsTheRefusalsApart(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	answer := [][]string{{"ARMED", "", testTrack, "1", "1"}}
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		answer[0][1] = run(command)
		return answer
	})
	got, err := actions.ArmLane(context.Background(), testTrack, false)
	if err != nil || got != (Armed{TrackGUID: testTrack, Disarmed: 1, Changed: true}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if command := fake.commands()[0]; command[1] != "arm_lane" || command[3] != testTrack {
		t.Fatalf("command = %v", command)
	}
	if !Experimental("arm_lane") {
		t.Error("arm_lane must stay experimental until it is verified in a real REAPER")
	}
	answer = [][]string{{"TRACK_STALE", "", testTrack}}
	if _, err := actions.ArmLane(context.Background(), testTrack, false); !errors.Is(err, ErrStale) {
		t.Fatalf("err = %v, want ErrStale", err)
	}
	answer = [][]string{{"ERROR", "", "REAPER is recording. Stop recording first."}}
	if _, err := actions.ArmLane(context.Background(), testTrack, false); !errors.Is(err, ErrRecording) {
		t.Fatalf("err = %v, want ErrRecording", err)
	}
}

func TestRecordStartAnswersWhereRecordingBeganAndTellsTheRefusalsApart(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	reply := func(command []string) [][]string {
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "42.500000"}}
	}
	var mu sync.Mutex
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		return reply(command)
	})
	got, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{})
	if err != nil || got != (RecordStarted{TrackGUID: testTrack, Position: 42.5}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	for message, want := range map[string]error{
		"No track is armed.":                ErrNoTrackArmed,
		"More than one track is armed.":     ErrSeveralTracksArmed,
		"Another track is armed.":           ErrOtherTrackArmed,
		"REAPER is playing. Stop it first.": ErrPlaying,
		"REAPER is already recording.":      ErrAlreadyRecording,
		"REAPER did not start recording.":   ErrRecordingDidNotStart,
	} {
		mu.Lock()
		reply = func(command []string) [][]string { return [][]string{{"ERROR", run(command), message}} }
		mu.Unlock()
		if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{}); !errors.Is(err, want) {
			t.Errorf("%q: err = %v, want %v", message, err, want)
		}
	}
}

func TestRecordStartAtEndSendsTheStartRuleAndNothingWithoutIt(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	var mu sync.Mutex
	var sent [][]string
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, command)
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "9.000000"}}
	})
	for _, opts := range []RecordOptions{{Start: AtEnd}, {}} {
		if _, err := actions.RecordStart(context.Background(), testTrack, opts); err != nil {
			t.Fatal(err)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sent) != 2 || len(sent[0]) != len(sent[1])+1 || sent[0][len(sent[0])-1] != "end" {
		t.Fatalf("sent = %v, want the AtEnd start to carry a trailing \"end\" argument and the plain one not", sent)
	}
}

func TestRecordStartChapterEndSendsTheRuleAndTheFolder(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	var mu sync.Mutex
	var sent []string
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		sent = command
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "9.000000"}}
	})
	if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{Start: ChapterEnd, Folder: "{F}"}); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if n := len(sent); n < 3 || sent[n-2] != "chapter_end" || sent[n-1] != "{F}" {
		t.Fatalf("sent = %v, want the rule then the folder as the last two arguments", sent)
	}
}

func TestRecordStartChapterEndSendsTheTracksThatAreNotAVoiceAfterTheFolderAndNothingWithoutThem(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	var mu sync.Mutex
	var sent [][]string
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, command)
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "9.000000"}}
	})
	for _, opts := range []RecordOptions{
		{Start: ChapterEnd, Folder: "{F}", NotVoice: []string{"{B1}", "{B2}"}},
		{Start: ChapterEnd, Folder: "{F}"},
		{Start: AtEnd, Folder: "{F}", NotVoice: []string{"{B1}"}},
	} {
		if _, err := actions.RecordStart(context.Background(), testTrack, opts); err != nil {
			t.Fatal(err)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if len(sent) != 3 {
		t.Fatalf("sent %d commands, want 3", len(sent))
	}
	last := func(command []string, n int) []string { return command[len(command)-n:] }
	if got := last(sent[0], 3); got[0] != "chapter_end" || got[1] != "{F}" || got[2] != "{B1},{B2}" {
		t.Errorf("with tracks that are not a voice: %v, want the rule, the folder, then one comma-separated list", got)
	}
	if got := last(sent[1], 2); got[0] != "chapter_end" || got[1] != "{F}" {
		t.Errorf("without them: %v, want the rule and the folder as the last two arguments, as an older host sent", got)
	}
	if last(sent[2], 1)[0] != "end" {
		t.Errorf("a rule other than chapter_end sends %v, want no folder and no list", last(sent[2], 2))
	}
}

func TestRecordStartRefusesAnAnswerForAnotherTrack(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"RECORD_STARTED", run(command), "{00000002-0000-4000-8000-000000000002}", "0.000000"}}
	})
	if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{}); err == nil {
		t.Fatal("a recording on another track must be an error")
	}
}

func TestRecordStopReadsTheRestoredArmsAndNeverClaimsARecordingItDidNotStart(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	ours := true
	var mu sync.Mutex
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		if ours {
			return [][]string{{"RECORD_STOPPED", run(command), "3", "1", "2"}}
		}
		return [][]string{{"RECORD_NOT_OURS", run(command)}}
	})
	got, err := actions.RecordStop(context.Background())
	if err != nil || got != (RecordStopped{Restored: 3, Kept: 1, UndoPoints: 2}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	mu.Lock()
	ours = false
	mu.Unlock()
	if _, err := actions.RecordStop(context.Background()); !errors.Is(err, ErrNotOurRecording) {
		t.Fatalf("err = %v, want ErrNotOurRecording", err)
	}
}

func TestARecordingTheNarratorStopsInREAPERIsReportedToTheHandler(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	ended := make(chan RecordEnded, 1)
	actions.OnRecordEnded(func(event RecordEnded) { ended <- event })
	var startRun string
	var mu sync.Mutex
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		startRun = run(command)
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "1.000000"}}
	})
	if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{}); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	appendEvents(t, dir, []string{"RECORD_ENDED", startRun, "2", "0", "1"})
	mu.Unlock()
	select {
	case got := <-ended:
		if got != (RecordEnded{Restored: 2, Kept: 0, UndoPoints: 1}) {
			t.Fatalf("got %+v", got)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("RECORD_ENDED for the recording the app started was not reported")
	}
	// Another run's end is not ours.
	appendEvents(t, dir, []string{"RECORD_ENDED", "someone-else", "1", "0"})
	select {
	case got := <-ended:
		t.Fatalf("an end for another run was reported: %+v", got)
	case <-time.After(50 * time.Millisecond):
	}
}

func TestArmOnlyRefusesAnAnswerForAnotherTrack(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"ARMED", run(command), "{00000002-0000-4000-8000-000000000002}", "2", "1"}}
	})
	if got, err := actions.ArmOnly(context.Background(), testTrack); err == nil || got != (Armed{}) {
		t.Fatalf("ArmOnly = %+v, %v; want a zero result and an error for another track", got, err)
	}
}

func TestRecordStartReportsATrackThatIsGone(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"TRACK_STALE", run(command), testTrack}}
	})
	_, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{})
	var stale *TrackStaleError
	if !errors.As(err, &stale) || stale.GUID != testTrack || !errors.Is(err, ErrStale) {
		t.Fatalf("err = %v, want a TrackStaleError for %s", err, testTrack)
	}
}

func TestAnOlderScriptsRecordStopHasNoUndoPoints(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"RECORD_STOPPED", run(command), "1", "0"}}
	})
	got, err := actions.RecordStop(context.Background())
	if err != nil || got != (RecordStopped{Restored: 1}) {
		t.Fatalf("got %+v, %v", got, err)
	}
}

func TestSwitchVoiceMovesTheTakeToAnotherVoiceAndTellsTheRefusalsApart(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	var mu sync.Mutex
	answer := []string{"VOICE_SWITCHED", "", testTrack, "3.600000"}
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		reply := append([]string(nil), answer...)
		reply[1] = run(command)
		return [][]string{reply}
	})
	got, err := actions.SwitchVoice(context.Background(), testTrack)
	if err != nil || got != (VoiceSwitched{TrackGUID: testTrack, At: 3.6}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if command := fake.commands()[0]; command[1] != "switch_voice" || command[3] != testTrack {
		t.Fatalf("command = %v", command)
	}
	if !Experimental("switch_voice") {
		t.Error("switch_voice must stay experimental until it is verified in a real REAPER")
	}
	for _, refusal := range []struct {
		answer []string
		want   error
	}{
		{[]string{"RECORD_NOT_OURS", ""}, ErrNotOurRecording},
		{[]string{"ERROR", "", "REAPER has not started recording yet."}, ErrRecordingNotStarted},
		{[]string{"TRACK_STALE", "", testTrack}, ErrStale},
	} {
		mu.Lock()
		answer = refusal.answer
		mu.Unlock()
		if _, err := actions.SwitchVoice(context.Background(), testTrack); !errors.Is(err, refusal.want) {
			t.Fatalf("answer %v: err = %v, want %v", refusal.answer, err, refusal.want)
		}
	}
	mu.Lock()
	answer = []string{"VOICE_SWITCHED", "", "{00000000-0000-0000-0000-000000000099}", "3.600000"}
	mu.Unlock()
	if _, err := actions.SwitchVoice(context.Background(), testTrack); err == nil {
		t.Fatal("an answer for another track must be an error")
	}
}

func TestArmLaneWithMonitorSendsTheArgumentAndReadsWhetherMonitoringWasTurnedOn(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	answer := []string{"ARMED", "", testTrack, "0", "1", "1"}
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		answer[1] = run(command)
		return [][]string{answer}
	})
	got, err := actions.ArmLane(context.Background(), testTrack, true)
	if err != nil || got != (Armed{TrackGUID: testTrack, Changed: true, Monitored: true}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if command := fake.commands()[0]; command[1] != "arm_lane" || command[3] != testTrack || command[4] != "monitor" {
		t.Fatalf("command = %v", command)
	}
	// An older script answers the five fields it always did: monitoring was not turned on.
	answer = []string{"ARMED", "", testTrack, "0", "1"}
	if got, err := actions.ArmLane(context.Background(), testTrack, true); err != nil || got.Monitored {
		t.Fatalf("an older script's answer read %+v, %v", got, err)
	}
	answer = []string{"ARMED", "", testTrack, "0", "1"}
	if _, err := actions.ArmLane(context.Background(), testTrack, false); err != nil {
		t.Fatal(err)
	}
	if command := fake.commands()[2]; len(command) != 4 {
		t.Fatalf("a lane asked without monitor must not send the argument: %v", command)
	}
}

func TestReleaseMonitorReadsWhatWasPutBackAndWhetherItWaits(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	answer := []string{"MONITOR_RESTORED", "", "2", "1", "0"}
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		answer[1] = run(command)
		return [][]string{answer}
	})
	got, err := actions.ReleaseMonitor(context.Background())
	if err != nil || got != (MonitorReleased{Restored: 2, Kept: 1}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if command := fake.commands()[0]; command[1] != "monitor_restore" {
		t.Fatalf("command = %v", command)
	}
	answer = []string{"MONITOR_RESTORED", "", "0", "0", "1"}
	if got, err := actions.ReleaseMonitor(context.Background()); err != nil || !got.Waiting {
		t.Fatalf("a restore that waits for a recording read %+v, %v", got, err)
	}
	// A script from before this command has no such command: REAPER answers an error, and the call says so.
	answer = []string{"ERROR", "", "Unsupported workspace command"}
	if _, err := actions.ReleaseMonitor(context.Background()); err == nil {
		t.Fatal("an unsupported command must be an error")
	}
}

func TestKeepMonitorSendsCancelAndAnswersWhileRecording(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"MONITOR_RESTORED", run(command), "0", "0", "0"}}
	})
	if err := actions.KeepMonitor(context.Background()); err != nil {
		t.Fatal(err)
	}
	if command := fake.commands()[0]; command[1] != "monitor_restore" || command[3] != "cancel" {
		t.Fatalf("command = %v", command)
	}
}

func TestRecordStartLeavesOutAMarkedGUIDThatHoldsACommaSoItIsNeverReadAsTwo(t *testing.T) {
	if got := notVoiceList([]string{"{B1}", "z,{B2}", "", "{B3}"}); got != "{B1},{B3}" {
		t.Fatalf("list %q, want only the two well-formed entries", got)
	}
	if got := notVoiceList([]string{"a,b"}); got != "" {
		t.Fatalf("list %q, want nothing so no argument is sent", got)
	}
}

func TestRecordStartEndOnlyRulesAreSentAsTheirOwnWords(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	var mu sync.Mutex
	var sent [][]string
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		mu.Lock()
		defer mu.Unlock()
		sent = append(sent, command)
		return [][]string{{"RECORD_STARTED", run(command), testTrack, "9.000000"}}
	})
	for _, opts := range []RecordOptions{{Start: AtEndOnly}, {Start: ChapterEndOnly, Folder: "{F}"}} {
		if _, err := actions.RecordStart(context.Background(), testTrack, opts); err != nil {
			t.Fatal(err)
		}
	}
	mu.Lock()
	defer mu.Unlock()
	if got := sent[0][len(sent[0])-1]; got != "end_only" {
		t.Errorf("AtEndOnly sent %q", got)
	}
	if got := sent[1][len(sent[1])-2:]; got[0] != "chapter_end_only" || got[1] != "{F}" {
		t.Errorf("ChapterEndOnly sent %v, want the rule then the folder", got)
	}
}

func TestAScriptThatDoesNotKnowAStartRuleReadsAsOutdated(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"ERROR", run(command), "Unknown start rule: end_only."}}
	})
	if _, err := actions.RecordStart(context.Background(), testTrack, RecordOptions{Start: AtEndOnly}); !errors.Is(err, ErrScriptOutdated) {
		t.Fatalf("err = %v, want ErrScriptOutdated", err)
	}
}

// #5052: only the narrator's own Stop asks REAPER to stop a take the app did not start.
func TestStopAnyRecordingSendsTheWordRecordStopDoesNot(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"RECORD_STOPPED", run(command), "0", "0", "1"}}
	})
	if _, err := actions.RecordStop(context.Background()); err != nil {
		t.Fatal(err)
	}
	got, err := actions.StopAnyRecording(context.Background())
	if err != nil || got != (RecordStopped{UndoPoints: 1}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	commands := fake.commands()
	if len(commands[0]) != 3 || commands[1][1] != "record_stop" || commands[1][3] != "any" {
		t.Fatalf("commands = %v", commands)
	}
}
