package main

import (
	"context"
	"slices"
	"testing"
	"time"

	"desktop/internal/bridge"
)

// lateLoop reads the loop and does not confirm it; a stop is answered with stopErr.
type lateLoop struct {
	*fakeNavigator
	stopErr error
}

func (f lateLoop) Loop(_ context.Context, target bridge.Target) (bridge.LoopStarted, error) {
	_ = f.record("loop", target)
	return bridge.LoopStarted{}, bridge.ErrAnswerLate
}

func (f lateLoop) StopLoop(context.Context) (bridge.LoopStopped, error) {
	_ = f.record("stop", bridge.Target{})
	return bridge.LoopStopped{}, f.stopErr
}

// #3752: a loop REAPER read and has not confirmed may still start, on top of the app's own play of the note, with the host knowing
// of no loop. A stop is sent behind it; only a stop that fails leaves the loop remembered, to be stopped again.
func TestALoopConfirmedLateIsStoppedBehind(t *testing.T) {
	for name, c := range map[string]struct {
		stopErr error
		looping string
	}{
		"the stop is taken":  {nil, ""},
		"the stop is missed": {bridge.ErrNoAnswer, "with-item"},
	} {
		t.Run(name, func(t *testing.T) {
			fake := lateLoop{fakeNavigator: &fakeNavigator{}, stopErr: c.stopErr}
			host := newNavigationHost(t, fake)
			if got := bindingAnswer[FindingNavigation](t)(host.FindingsLoop("with-item")); got.Outcome != "refused" {
				t.Fatalf("got %+v", got)
			}
			deadline := time.Now().Add(5 * time.Second)
			for reaperStatus(host.services()).LoopingFindingID != c.looping || !slices.Equal(fake.sent(), []string{"loop", "stop"}) {
				if time.Now().After(deadline) {
					t.Fatalf("looping %q, sent %v; want %q after loop, stop", reaperStatus(host.services()).LoopingFindingID, fake.sent(), c.looping)
				}
				time.Sleep(time.Millisecond)
			}
		})
	}
}
