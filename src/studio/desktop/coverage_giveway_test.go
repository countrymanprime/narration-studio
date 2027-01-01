package main

import (
	"context"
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

// The narrator's own check is theirs: a take leaves it running.
func TestAPressOfRecordLeavesTheNarratorsOwnCheckRunning(t *testing.T) {
	host, sidecar, _ := staleCoverageHost(t)
	sidecar.use(heldCoverageSidecar())
	if got := decodeAnswer(t)(host.CoverageStart("c-0001", nil)); got["status"] != "started" {
		t.Fatalf("start = %v", got)
	}

	host.startingRecording(nil, nil)()
	host.chapterSyncEmits.Wait()

	if !host.services().coverage.Busy() {
		t.Fatal("the narrator's check was stopped")
	}
	if _, err := host.CoverageCancel(); err != nil {
		t.Fatal(err)
	}
	ended(t, host)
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
