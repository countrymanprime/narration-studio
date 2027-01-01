package main

import (
	"context"
	"desktop/internal/contractfile"
	"errors"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/coverage"
	"desktop/internal/dawport"
)

// A take stops a running background check, and Record never waits for it (#5062).

// runningBackgroundCheck is a host whose background check is running and stays so until it is asked to stop.
func runningBackgroundCheck(t *testing.T) (*Host, *switchableSidecar, time.Time) {
	t.Helper()
	host, sidecar, now := staleCoverageHost(t)
	sidecar.use(heldCoverageSidecar())
	if decision := host.backgroundCheckTick(now); decision.ChapterID != "c-0001" {
		t.Fatalf("decision = %+v", decision)
	}
	return host, sidecar, now
}

// ended waits for the check to have stopped and answers what it said.
func ended(t *testing.T, host *Host) coverage.State {
	t.Helper()
	host.services().coverage.Wait()
	host.chapterSyncEmits.Wait()
	return host.services().coverage.State()
}

func TestAPressOfRecordStopsARunningCheckAndItIsCheckedAfterTheTake(t *testing.T) {
	host, sidecar, now := runningBackgroundCheck(t)

	release := host.startingRecording(nil, nil) // the press, before the DAW has answered

	if state := ended(t, host); state.Phase != coverage.PhaseCancelled {
		t.Fatalf("state = %+v", state)
	}
	if during := host.backgroundCheckTick(now.Add(time.Minute)); during.ChapterID != "" {
		t.Fatalf("a check started as the take was starting: %+v", during)
	}
	release()
	sidecar.use(fakeCoverageSidecar(9))
	if after := host.backgroundCheckTick(now.Add(2 * time.Minute)); after.ChapterID != "c-0001" {
		t.Fatalf("after the take = %+v, want the stopped chapter again", after)
	}
	ended(t, host)
}

// The narrator's own check waits for the take: it is stopped, and once no take has run for a while the page is told to go on.
func TestTheNarratorsOwnCheckWaitsForTheTakeAndIsToldWhenItIsOver(t *testing.T) {
	host, sidecar, now := staleCoverageHost(t)
	var states []coverage.State
	var mu sync.Mutex
	heard := func() []coverage.State {
		mu.Lock()
		defer mu.Unlock()
		return slices.Clone(states)
	}
	sidecar.use(heldCoverageSidecar())
	host.coverageHeard = func(state coverage.State) {
		mu.Lock()
		defer mu.Unlock()
		states = append(states, state)
	}
	if got := decodeAnswer(t)(host.CoverageStart("c-0001", nil)); got["status"] != "started" {
		t.Fatalf("start = %v", got)
	}

	release := host.startingRecording(nil, nil)
	state := ended(t, host)
	if state.Phase != coverage.PhaseCancelled || !state.ForTake || state.Background {
		t.Fatalf("state = %+v, want a run stopped for the take", state)
	}
	contractfile.Check(t, "coverage-state-for-take", contractForTake(state))
	sidecar.use(fakeCoverageSidecar(9)) // the ticks below may start a background check of their own

	resumes := func() int {
		return len(slices.DeleteFunc(heard(), func(s coverage.State) bool { return !s.Resume }))
	}
	host.backgroundCheckTick(now.Add(time.Hour)) // the take still runs
	release()
	// The take was last seen at +1h; the quiet is counted from a look later, since it may have ended just after.
	host.backgroundCheckTick(now.Add(time.Hour + coverage.BackgroundQuiet))
	if resumes() != 0 {
		t.Fatal("told to go on before the quiet was over")
	}
	host.backgroundCheckTick(now.Add(time.Hour + coverage.BackgroundQuiet + backgroundCheckInterval))
	host.backgroundCheckTick(now.Add(2 * time.Hour))
	if resumes() != 1 {
		t.Fatalf("told to go on %d times, want once", resumes())
	}
	for _, s := range heard() {
		if s.Resume {
			contractfile.Check(t, "coverage-state-resume", s)
		}
	}
	host.services().coverage.Wait()
	host.chapterSyncEmits.Wait()
}

// contractForTake is a state without what differs from run to run.
func contractForTake(state coverage.State) coverage.State {
	state.RunID, state.RecordID, state.StartedAt, state.CompletedAt, state.Activity = "run-1", "record-1", nil, nil, nil
	state.Percent = 0
	return state
}

// A check started while a take runs waits like one the take found running.
func TestACheckStartedDuringATakeWaitsForIt(t *testing.T) {
	host, sidecar, _ := staleCoverageHost(t)
	release := host.startingRecording(nil, nil)
	defer release()
	sidecar.use(heldCoverageSidecar())

	if got := decodeAnswer(t)(host.CoverageStart("c-0001", nil)); got["status"] != "started" {
		t.Fatalf("start = %v", got)
	}

	if state := ended(t, host); state.Phase != coverage.PhaseCancelled || !state.ForTake {
		t.Fatalf("state = %+v", state)
	}
}

// Record, then Cancel while the background check is still stopping: the cancel holds (#5062).
func TestACancelAfterThePressOfRecordHolds(t *testing.T) {
	host, sidecar, now := staleCoverageHost(t)
	stop := make(chan struct{})
	inner := heldCoverageSidecar()
	sidecar.use(func(ctx context.Context, program string, args ...string) (coverage.Child, error) {
		child, err := inner(ctx, program, args...)
		return slowToEnd{child, stop}, err
	})
	if decision := host.backgroundCheckTick(now); decision.ChapterID == "" {
		t.Fatalf("decision = %+v", decision)
	}

	host.startingRecording(nil, nil)()
	host.chapterSyncEmits.Wait()
	if _, err := host.CoverageCancel(); err != nil {
		t.Fatal(err)
	}
	close(stop)
	ended(t, host)

	if again := host.backgroundCheckTick(now.Add(2 * time.Minute)); again.ChapterID != "" {
		t.Fatalf("the cancelled check started again: %+v", again)
	}
}

// A take the narrator starts in REAPER itself is only known from its heartbeat.
func TestATakeStartedInReaperStopsARunningCheck(t *testing.T) {
	host, _, _ := runningBackgroundCheck(t)
	client, err := bridge.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	host.mu.Lock()
	host.bridge, host.config.daw = client, "REAPER"
	host.mu.Unlock()
	setReachability(host, fakeBackgroundHeartbeat{reachable: true, hasTransport: true, transport: dawport.Transport{Recording: true}})

	host.pollDawTransport()

	if state := ended(t, host); state.Phase != coverage.PhaseCancelled {
		t.Fatalf("state = %+v", state)
	}
}

// The first-use question is never raised over a take.
func TestTheNoticeIsNotRaisedDuringATake(t *testing.T) {
	conditions := coverage.BackgroundConditions{Enabled: true, Recording: true}
	if got := coverage.NextBackground(conditions, nil).Wait; got != coverage.WaitRecording {
		t.Fatalf("wait = %q, want recording, not the notice", got)
	}
}

// The stop is asked for behind the press: a check that takes long to end holds nothing up.
func TestAPressOfRecordDoesNotWaitForTheCheckToEnd(t *testing.T) {
	host, sidecar, now := staleCoverageHost(t)
	stop := make(chan struct{})
	inner := heldCoverageSidecar()
	sidecar.use(func(ctx context.Context, program string, args ...string) (coverage.Child, error) {
		child, err := inner(ctx, program, args...)
		return slowToEnd{child, stop}, err
	})
	if decision := host.backgroundCheckTick(now); decision.ChapterID == "" {
		t.Fatalf("decision = %+v", decision)
	}

	host.startingRecording(nil, nil)()

	if !host.services().coverage.Busy() {
		t.Fatal("the press waited for the check to end")
	}
	close(stop)
	ended(t, host)
}

// slowToEnd is a sidecar that has been asked to stop and has not yet.
type slowToEnd struct {
	coverage.Child
	stop chan struct{}
}

func (s slowToEnd) HasExited() bool {
	select {
	case <-s.stop:
		return s.Child.HasExited()
	default:
		return false
	}
}

// A background check the narrator cancelled stays cancelled: a press of Record before it has ended does not have it
// started again.
func TestAPressOfRecordDoesNotBringBackACancelledCheck(t *testing.T) {
	host, sidecar, now := staleCoverageHost(t)
	stop := make(chan struct{})
	inner := heldCoverageSidecar()
	sidecar.use(func(ctx context.Context, program string, args ...string) (coverage.Child, error) {
		child, err := inner(ctx, program, args...)
		return slowToEnd{child, stop}, err
	})
	if decision := host.backgroundCheckTick(now); decision.ChapterID == "" {
		t.Fatalf("decision = %+v", decision)
	}
	if _, err := host.CoverageCancel(); err != nil {
		t.Fatal(err)
	}

	host.startingRecording(nil, nil)()
	host.chapterSyncEmits.Wait()
	close(stop)
	ended(t, host)

	if again := host.backgroundCheckTick(now.Add(2 * time.Minute)); again.ChapterID != "" {
		t.Fatalf("the cancelled check started again: %+v", again)
	}
}

// A take shorter than the time between two looks still holds the check back for the whole quiet.
func TestAShortTakeBetweenTwoLooksStillHoldsTheResumeBack(t *testing.T) {
	host, sidecar, now := staleCoverageHost(t)
	sidecar.use(heldCoverageSidecar())
	var resumed atomic.Int32
	host.coverageHeard = func(state coverage.State) {
		if state.Resume {
			resumed.Add(1)
		}
	}
	host.backgroundChecksOff(t)
	if got := decodeAnswer(t)(host.CoverageStart("c-0001", nil)); got["status"] != "started" {
		t.Fatalf("start = %v", got)
	}
	host.backgroundCheckTick(now)
	host.startingRecording(nil, nil)() // begins and ends between two looks
	ended(t, host)

	host.backgroundCheckTick(now.Add(backgroundCheckInterval))
	if resumed.Load() != 0 {
		t.Fatal("told to go on straight after a short take")
	}
	host.backgroundCheckTick(now.Add(backgroundCheckInterval + coverage.BackgroundQuiet + backgroundCheckInterval))
	if resumed.Load() != 1 {
		t.Fatalf("told to go on %d times, want once", resumed.Load())
	}
}

// backgroundChecksOff keeps the looks from starting a check of their own.
func (h *Host) backgroundChecksOff(t *testing.T) {
	t.Helper()
	off := "false"
	if err := h.saveSettings(coverage.SettingsTool, "global", map[string]*string{"background_checks": &off}); err != nil {
		t.Fatal(err)
	}
}

// A check that gave way and then cannot start is tried once, not at every look.
func TestAGivenWayCheckThatCannotStartIsNotTriedAtEveryLook(t *testing.T) {
	host, sidecar, now := runningBackgroundCheck(t)
	host.startingRecording(nil, nil)()
	ended(t, host)
	var launches atomic.Int32
	sidecar.use(func(context.Context, string, ...string) (coverage.Child, error) {
		launches.Add(1)
		return nil, errors.New("no sidecar")
	})

	for look := range 8 {
		host.backgroundCheckTick(now.Add(time.Duration(look+1) * time.Minute))
		ended(t, host)
	}

	if got := launches.Load(); got != 1 {
		t.Fatalf("launched %d times, want once", got)
	}
}

// A DAW that died during a take of the app's does not hold every later check for it.
func TestATakeWhoseDawStoppedAnsweringDoesNotHoldChecks(t *testing.T) {
	host, _, _ := staleCoverageHost(t)
	host.mu.Lock()
	host.readAloudRecordingChapter = "c-0001"
	host.mu.Unlock()
	setReachability(host, fakeBackgroundHeartbeat{})
	if host.takeRuns() {
		t.Fatal("a take whose DAW is gone still counts")
	}
	setReachability(host, fakeBackgroundHeartbeat{reachable: true})
	if !host.takeRuns() {
		t.Fatal("a take whose DAW answers without a transport does not count")
	}
}
