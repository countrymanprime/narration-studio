package main

import (
	"context"
	"desktop/internal/brand"
	"desktop/internal/dawport/dawporttest"
	"desktop/internal/process"
	"desktop/internal/recordedthrough"
	"desktop/internal/teleprompter"
	"errors"
	"fmt"
	"maps"
	"os"
	"reflect"
	"slices"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/daw"
	"desktop/internal/dawport"
)

// DawLastAction and DawUndoLast (#1711). What REAPER does is narration_undo.lua's (undo_test.lua) and what the role answers is
// dawport/reaper's (undo_last_test.go). These cover the host's wiring: the kind checked first, the resolver, the role's answers.

type fakeUndoer struct {
	patient bool
	kinds   []dawport.ActionKind
	steps   []int
	last    dawport.LastAction
	answer  dawport.Result
	err     error
	// undoes, when set, is what the DAW does as it undoes.
	undoes func()
}

func (f *fakeUndoer) LastAction(ctx context.Context, kind dawport.ActionKind) (dawport.LastAction, error) {
	f.patient = bridge.IsPatientRead(ctx)
	f.kinds = append(f.kinds, kind)
	return f.last, f.err
}

func (f *fakeUndoer) UndoLast(_ context.Context, kind dawport.ActionKind, steps int) (dawport.Result, error) {
	f.kinds = append(f.kinds, kind)
	f.steps = append(f.steps, steps)
	if f.undoes != nil {
		f.undoes()
	}
	return f.answer, f.err
}

// What dawport/reaper's undo_last role answers: one cut undone, two of three, and the top point not the cut.
func undoneInREAPER() dawport.Result {
	return dawport.OK("Undid the cut in REAPER.", true).WithUndoSteps(0)
}

func undonePartlyInREAPER() dawport.Result {
	return dawport.OK("Undid 2 of the 3 cuts in REAPER. The rest are no longer REAPER's last actions, so they were left alone. Use Edit > Undo in REAPER for them.", true).WithUndoSteps(0)
}

func notLastInREAPER() dawport.Result {
	return dawport.Refused("REAPER's last action is not this one, so it was left alone. Use Edit > Undo in REAPER.")
}

// The kind passes to the role as given and its answer is the binding's; anything but this or other is unknown; a capability
// refusal or no role is unknown with nothing asked; a kind the build does not know is an error, with nothing asked.
func TestDawLastActionAsksTheRoleAndAnswersThisOtherOrUnknown(t *testing.T) {
	for _, last := range []dawport.LastAction{dawport.LastActionThis, dawport.LastActionOther, dawport.LastActionUnknown, "maybe"} {
		role := &fakeUndoer{last: last}
		got, err := dawLastActionIn(t.Context(), available(), role, "cut_range")
		want := last
		if last == "maybe" {
			want = dawport.LastActionUnknown
		}
		if err != nil || got != want || !reflect.DeepEqual(role.kinds, []dawport.ActionKind{dawport.ActionCutRange}) {
			t.Errorf("%q: DawLastAction = %q, %v (asked %v); want %q", last, got, err, role.kinds, want)
		}
	}
	role := &fakeUndoer{last: dawport.LastActionThis}
	if got, err := dawLastActionIn(t.Context(), dawport.Support{Message: "off"}, role, "cut_range"); err != nil || got != dawport.LastActionUnknown || len(role.kinds) != 0 {
		t.Errorf("refused: DawLastAction = %q, %v (asked %v); want unknown", got, err, role.kinds)
	}
	if got, err := dawLastActionIn(t.Context(), available(), nil, "cut_range"); err != nil || got != dawport.LastActionUnknown {
		t.Errorf("no role: DawLastAction = %q, %v; want unknown", got, err)
	}
	for _, kind := range []string{"", "fx_range", brand.Name + ": delete words"} {
		if _, err := dawLastActionIn(t.Context(), available(), role, kind); !errors.Is(err, dawport.ErrActionKind) || len(role.kinds) != 0 {
			t.Errorf("kind %q: err = %v (asked %v); want ErrActionKind", kind, err, role.kinds)
		}
	}
}

// The kind and steps pass to the role as given and its DawResult is the binding's; an error it returned is a refusal in a sentence;
// no role is the connection refusal; a kind the build does not know is an error, with nothing asked.
func TestDawUndoLastPassesOnTheRolesAnswers(t *testing.T) {
	for _, answer := range []dawport.Result{undoneInREAPER(), undonePartlyInREAPER(), notLastInREAPER()} {
		role := &fakeUndoer{answer: answer}
		got, err := dawUndoLastIn(t.Context(), "REAPER", available(), role, "cut_range", 3)
		if err != nil || !reflect.DeepEqual(got, answer) || !reflect.DeepEqual(role.steps, []int{3}) || role.kinds[0] != dawport.ActionCutRange {
			t.Errorf("DawUndoLast = %+v, %v (sent %v %v); want %+v", got, err, role.kinds, role.steps, answer)
		}
	}
	for _, err := range []error{bridge.ErrNoAnswer, bridge.ErrUnavailable, context.DeadlineExceeded, errors.New("boom")} {
		if got, gotErr := dawUndoLastIn(t.Context(), "REAPER", available(), &fakeUndoer{err: err}, "cut_range", 1); gotErr != nil || got.OK || got.Refused == "" {
			t.Errorf("%v: %+v, %v; want a refusal", err, got, gotErr)
		}
	}
	if got, err := dawUndoLastIn(t.Context(), "REAPER", available(), nil, "cut_range", 1); err != nil || got.OK || got.Refused == "" {
		t.Errorf("no role = %+v, %v", got, err)
	}
	role := &fakeUndoer{answer: undoneInREAPER()}
	for _, kind := range []string{"", "fx_range", brand.Name + ": delete words", "Recorded media"} {
		if _, err := dawUndoLastIn(t.Context(), "REAPER", available(), role, kind, 1); !errors.Is(err, dawport.ErrActionKind) || len(role.kinds) != 0 {
			t.Errorf("kind %q: err = %v (asked %v); want ErrActionKind", kind, err, role.kinds)
		}
	}
}

// #3752: on a slow link the answer comes after the usual 3 s, and "no answer" would stop the Undo before it is sent.
func TestDawLastActionIsAPatientRead(t *testing.T) {
	role := &fakeUndoer{last: dawport.LastActionThis}
	host := deleteRangeHost(t, "REAPER", liveReachability(), nil)
	host.mu.Lock()
	host.lastActionUndoer = role
	host.mu.Unlock()

	got := bindingAnswer[dawport.LastAction](t)(host.DawLastAction("cut_range"))

	if got != dawport.LastActionThis || !role.patient {
		t.Fatalf("DawLastAction = %q, patient %v; want this from a patient read", got, role.patient)
	}
}

// The undo_last capability's own sentence for each launch the resolver refuses, checked first, and nothing asked; DawLastAction is
// unknown for each.
func TestDawUndoLastRefusesWithTheResolversSentenceAndAsksNothing(t *testing.T) {
	for name, c := range map[string]struct {
		kind   string
		reach  *daw.Reachability
		reason dawport.Reason
	}{
		"standalone":    {"", liveReachability(), dawport.ReasonStandalone},
		"not answering": {"REAPER", daw.NewReachability(nil), dawport.ReasonNotRunning},
	} {
		t.Run(name, func(t *testing.T) {
			role := &fakeUndoer{answer: undoneInREAPER(), last: dawport.LastActionThis}
			host := deleteRangeHost(t, c.kind, c.reach, nil)
			host.mu.Lock()
			host.lastActionUndoer = role
			host.mu.Unlock()
			resolver, _ := host.dawResolverFor(host.services())
			support := resolver.Support(dawport.CapUndoLast)
			if support.Available || support.Reason != c.reason {
				t.Fatalf("undo_last support = %+v, want reason %s", support, c.reason)
			}
			got := decodeDawResult(t)(host.DawUndoLast("cut_range", 1))
			if !reflect.DeepEqual(got, dawport.Refused(support.Message)) || len(role.kinds) != 0 {
				t.Fatalf("DawUndoLast = %+v, asked %v; want Refused(%q)", got, role.kinds, support.Message)
			}
			if last := bindingAnswer[dawport.LastAction](t)(host.DawLastAction("cut_range")); last != dawport.LastActionUnknown || len(role.kinds) != 0 {
				t.Fatalf("DawLastAction = %q, asked %v; want unknown", last, role.kinds)
			}
		})
	}
}

// TestDawUndoLastContractGoldenIsCurrent pins the bindings' answers: a cut undone in REAPER, two of three, REAPER's refusal when its
// last action is not the cut, the undo_last capability's refusal, a take undone in REAPER, and DawLastAction's this and unknown. UPDATE_CONTRACTS=1 rewrites
// tests/fixtures/contracts/daw-undo-last-*.json and daw-last-action-*.json.
func TestDawUndoLastContractGoldenIsCurrent(t *testing.T) {
	refusedCapability := dawport.Support{Message: "REAPER is not answering. Check that REAPER is open, then try again."}
	cases := map[string]struct {
		support dawport.Support
		answer  dawport.Result
	}{
		"daw-undo-last-done":               {available(), undoneInREAPER()},
		"daw-undo-last-partial":            {available(), undonePartlyInREAPER()},
		"daw-undo-last-refused-not-last":   {available(), notLastInREAPER()},
		"daw-undo-last-refused-capability": {refusedCapability, undoneInREAPER()},
		"daw-undo-last-unconfirmed":        {available(), unconfirmed(fmt.Sprintf(undoLastLateSentence, "REAPER"))},
	}
	for _, name := range slices.Sorted(maps.Keys(cases)) {
		c := cases[name]
		t.Run(name, func(t *testing.T) {
			got, err := dawUndoLastIn(t.Context(), "REAPER", c.support, &fakeUndoer{answer: c.answer}, "cut_range", 3)
			if err != nil {
				t.Fatal(err)
			}
			contractfile.Check(t, name, got)
		})
	}
	t.Run("daw-undo-last-take-done", func(t *testing.T) {
		got, err := dawUndoLastIn(t.Context(), "REAPER", available(), &fakeUndoer{answer: dawport.OK("Undid the take in REAPER.", true).WithUndoSteps(0)}, "record_take", 1)
		if err != nil {
			t.Fatal(err)
		}
		contractfile.Check(t, "daw-undo-last-take-done", got)
	})
	for name, support := range map[string]dawport.Support{"daw-last-action-this": available(), "daw-last-action-unknown": refusedCapability} {
		t.Run(name, func(t *testing.T) {
			got, err := dawLastActionIn(t.Context(), support, &fakeUndoer{last: dawport.LastActionThis}, "cut_range")
			if err != nil {
				t.Fatal(err)
			}
			contractfile.Check(t, name, got)
		})
	}
}

// #4417: the undo may still land, so the sentence sends the narrator to look before pressing again.
func TestDawUndoLastThatIsNotConfirmedSaysToLookFirst(t *testing.T) {
	got := undoLastRefusal("REAPER", bridge.ErrAnswerLate)

	want := dawport.Refused("REAPER took the undo but did not confirm it. Look in REAPER, and use Edit > Undo there if it is still needed.")
	want.Code = dawport.CodeUnconfirmed
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("refusal = %+v; want %+v", got, want)
	}
}

// filesAdapter is the fake DAW with a track state role the test sets the items of.
type filesAdapter struct {
	*dawporttest.Fake
	reader dawport.TrackStateReader
}

func (a filesAdapter) Role(c dawport.Capability) any {
	if c == dawport.CapTrackState {
		return dawport.TrackStateReader(a.reader)
	}
	return a.Fake.Role(c)
}

// takeHost is the Alice project linked to its track, a fake DAW whose track items the test sets, and a Booth that listens
// through the fake sidecar.
type takeHost struct {
	t        *testing.T
	host     *Host
	chapter  string
	listener *teleprompter.Service
	reader   *fakeTrackStates
	undoer   *fakeUndoer
}

func newTakeHost(t *testing.T) *takeHost {
	t.Helper()
	t.Setenv(fakeTeleprompterEnv, "1")
	host, ids := newReadAloudReaperHost(t)
	f := &takeHost{t: t, host: host, chapter: ids[0], reader: &fakeTrackStates{}, undoer: &fakeUndoer{answer: dawport.OK("Undid the take in REAPER.", true).WithUndoSteps(0)}}
	sidecars := process.NewSupervisor()
	f.listener = teleprompter.New(teleprompter.Config{Project: host.config.projectFolder, SessionDir: t.TempDir(), Python: os.Args[0]}, sidecars, nil, nil)
	adapter := filesAdapter{dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(dawport.Supported)), f.reader}
	client, err := bridge.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	host.mu.Lock()
	// The bridge makes the launch a REAPER one, so the undo binding has its capability.
	host.bridge, host.config.daw = client, "REAPER"
	host.teleprompter, host.lastActionUndoer = f.listener, f.undoer
	host.dawPortResolver = dawport.NewResolver(dawport.ResolverConfig{
		Adapter: adapter,
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})
	host.mu.Unlock()
	t.Cleanup(func() {
		_ = f.listener.Close(context.Background())
		_ = sidecars.Close()
	})
	return f
}

// holds sets the files of the items on the chapter's track.
func (f *takeHost) holds(files ...string) {
	var items []bridge.TrackItem
	for _, file := range files {
		items = append(items, bridge.TrackItem{SourceFile: file})
	}
	f.reader.state = bridge.TrackState{Items: items}
}

// listen runs one listening session from word from to word read, calling during while it listens.
func (f *takeHost) listen(from, read string, during func()) {
	f.t.Helper()
	f.t.Setenv(fakeTeleprompterPositionEnv, `{"type":"position","read":`+read+`,"status":"listening"}`)
	if err := f.listener.Start(map[string]string{"chapter": f.chapter, "device": "Mic", "model": "tiny", "startWord": from}); err != nil {
		f.t.Fatal(err)
	}
	if err := f.listener.AwaitReady(10 * time.Second); err != nil {
		f.t.Fatal(err)
	}
	during()
	f.listener.Stop()
	for deadline := time.Now().Add(10 * time.Second); f.listener.Busy() && time.Now().Before(deadline); {
		time.Sleep(10 * time.Millisecond)
	}
}

// take records one take of the app's that makes file on the track, as Record, the listening and Stop do.
func (f *takeHost) take(from, read string, before []string, file string) {
	f.t.Helper()
	f.holds(before...)
	recorder := &fakeRecorder{}
	f.host.setReadAloudRecording(f.chapter, recorder)
	f.host.noteTakeSources(f.host.services(), f.reader, f.chapter)
	<-f.host.takeSources.read
	f.listen(from, read, func() {
		f.holds(append(before, file)...)
		recorder.ended(bridge.RecordEnded{UndoPoints: 1})
	})
	f.host.awaitTakeNamed() // the take's files are read behind the stop
}

func (f *takeHost) followed() []recordedthrough.Range {
	f.t.Helper()
	got, err := teleprompter.LoadReading(f.host.config.projectFolder, f.chapter)
	if err != nil {
		f.t.Fatal(err)
	}
	if got == nil {
		return nil
	}
	return got.Followed()
}

func (f *takeHost) wantFollowed(want ...recordedthrough.Range) {
	f.t.Helper()
	if got := f.followed(); !slices.Equal(got, want) {
		f.t.Fatalf("followed = %v, want %v", got, want)
	}
}

// An undone take's words no longer count as recorded (#5080): Undo of it through the binding the history calls. A refused
// undo, which leaves the take on the track, leaves the reading as it is.
func TestDawUndoLastOfATakeTakesBackTheWordsTheBoothFollowed(t *testing.T) {
	f := newTakeHost(t)
	f.take("0", "2", nil, "one.wav")
	f.undoer.answer = notLastInREAPER()
	decodeDawResult(t)(f.host.DawUndoLast("record_take", 1))
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
	f.holds()
	f.undoer.answer = dawport.OK("Undid the take in REAPER.", true).WithUndoSteps(0)
	if got := decodeDawResult(t)(f.host.DawUndoLast("record_take", 1)); !got.OK || len(f.undoer.kinds) != 2 {
		t.Fatalf("DawUndoLast = %+v, asked %v", got, f.undoer.kinds)
	}
	f.wantFollowed()
}

// readChapters reads the chapter list as a page does, and waits for the check behind it.
func (f *takeHost) readChapters() {
	f.t.Helper()
	if _, err := f.host.ManuscriptChapters(); err != nil {
		f.t.Fatal(err)
	}
	f.host.chapterSyncEmits.Wait()
}

// The list is answered while the DAW has not said what the track holds.
func TestTheChapterListDoesNotWaitForTheCheckOfTheTakes(t *testing.T) {
	f := newTakeHost(t)
	f.take("0", "2", nil, "one.wav")
	release := make(chan struct{})
	f.host.mu.Lock()
	f.host.dawPortResolver = dawport.NewResolver(dawport.ResolverConfig{
		Adapter: filesAdapter{dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(dawport.Supported)), gatedReader{f.reader, release}},
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})
	f.host.mu.Unlock()
	f.holds()
	if _, err := f.host.ManuscriptChapters(); err != nil {
		t.Fatal(err)
	}
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
	close(release)
	f.host.chapterSyncEmits.Wait()
	f.wantFollowed()
}

// A take started in the DAW has no files to be known by: Undo of it in the app takes its words back, as the DAW confirms it.
func TestUndoInTheAppOfATakeStartedInTheDawTakesItsWordsBack(t *testing.T) {
	f := newTakeHost(t)
	f.take("0", "2", nil, "one.wav")
	f.holds("one.wav", "daw.wav")
	f.listen("2", "4", func() { f.host.takeEnded(1) }) // started in the DAW, stopped by the app
	f.undoer.undoes = func() { f.holds("one.wav") }
	decodeDawResult(t)(f.host.DawUndoLast("record_take", 1))
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
}

// A take undone in the DAW itself is seen when the chapter list is read again, as a page does when the window is back (#5102).
func TestATakeUndoneInTheDawStopsCountingWhenTheChaptersAreRead(t *testing.T) {
	f := newTakeHost(t)
	f.take("0", "2", nil, "one.wav")
	f.readChapters()
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
	f.holds() // Edit > Undo in REAPER
	f.readChapters()
	f.wantFollowed()
}

// Two takes, the second undone in the DAW, then Undo in the app: the words taken back are those of the takes that are
// gone, and never those of one still on the track (#5102).
func TestUndoInTheAppAfterUndoInTheDawTakesBackTheRightWords(t *testing.T) {
	f := newTakeHost(t)
	f.take("0", "2", nil, "one.wav")
	f.take("2", "4", []string{"one.wav"}, "two.wav")
	f.holds("one.wav") // Edit > Undo in REAPER took the second take
	decodeDawResult(t)(f.host.DawUndoLast("record_take", 1))
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
}

// An Undo pressed before the take's files were read waits for them, so the take can still be known by them (#5102).
func TestUndoPressedBeforeTheTakesFilesAreReadStillTakesItsWordsBack(t *testing.T) {
	f := newTakeHost(t)
	recorder := &fakeRecorder{}
	f.holds()
	f.host.setReadAloudRecording(f.chapter, recorder)
	f.host.noteTakeSources(f.host.services(), f.reader, f.chapter)
	<-f.host.takeSources.read
	release := make(chan struct{})
	f.listen("0", "2", func() {
		f.holds("one.wav")
		f.host.takeEndedWith(f.host.services(), gatedReader{f.reader, release}, 1)
	})
	f.undoer.undoes = func() { f.holds() }
	time.AfterFunc(100*time.Millisecond, func() { close(release) })
	if got := decodeDawResult(t)(f.host.DawUndoLast("record_take", 1)); !got.OK {
		t.Fatalf("DawUndoLast = %+v", got)
	}
	f.wantFollowed()
}

// gatedReader answers once release is closed.
type gatedReader struct {
	reader  *fakeTrackStates
	release chan struct{}
}

func (g gatedReader) ChapterTrackState(ctx context.Context, guid string) (bridge.TrackState, error) {
	<-g.release
	return g.reader.ChapterTrackState(ctx, guid)
}

// A take whose stop got no answer is forgotten: a take started in the DAW next is its own (#5080).
func TestALostStopDoesNotJoinItsTakeToTheNextOne(t *testing.T) {
	f := newTakeHost(t)
	f.host.setReadAloudRecording(f.chapter, &fakeRecorder{})
	f.listen("0", "2", func() { f.host.clearReadAloudRecording() }) // the stop that was never answered
	var daw *teleprompter.Take
	f.listen("2", "4", func() { daw = f.listener.TakeEnded(1) }) // a take started and stopped in the DAW
	f.listener.NameTake(daw, teleprompter.TakeAudio{ChapterID: f.chapter, Before: map[string]bool{}, Files: map[string]bool{"daw.wav": true}})
	f.holds()
	f.host.checkTakes(context.Background(), f.host.services(), f.reader)
	f.wantFollowed(recordedthrough.Range{From: 0, To: 2})
}
