package bridge

import (
	"context"
	"errors"
	"testing"
	"time"
)

// #3752: a loop REAPER read and has not confirmed may still start, after the app has taken the play over. A stop_loop is left behind
// it, written and never taken back: REAPER reads commands in order, so it runs after the late loop however long REAPER stalls.
func TestALoopREAPERHasNotConfirmedHasAStopLeftBehindIt(t *testing.T) {
	onVirtualClock(t, func(t *testing.T) {
		navigator, client, dir := newNavigatorSession(t)
		navigator.SetTimeout(30 * time.Millisecond)
		navigator.SetLateWait(noLateAnswerWithin)
		// REAPER reads the loop and then stalls well past both waits: a stop that could be taken back would be gone by then.
		var fake *fakeReaper
		ready := make(chan struct{})
		fake = startFakeReaper(t, client, dir, func(command []string) [][]string {
			if command[1] == "loop_context" {
				<-ready
				fake.stall(10 * (30*time.Millisecond + noLateAnswerWithin))
			}
			return nil
		})
		close(ready)
		_, err := navigator.Loop(context.Background(), Target{ItemGUID: testItem, SourceStart: seconds(3)})
		if !errors.Is(err, ErrAnswerLate) {
			t.Fatalf("got %v, want ErrAnswerLate", err)
		}
		deadline := time.Now().Add(fakeAnswersWithin)
		for len(fake.commands()) < 2 {
			if time.Now().After(deadline) {
				t.Fatalf("REAPER was sent %v, want a stop_loop behind the loop", fake.commands())
			}
			time.Sleep(time.Millisecond)
		}
		if got := fake.commands(); got[0][1] != "loop_context" || got[1][1] != "stop_loop" {
			t.Fatalf("sent %v", got)
		}
	})
}
