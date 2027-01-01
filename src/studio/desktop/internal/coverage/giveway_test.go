package coverage

import (
	"context"
	"os"
	"sync/atomic"
	"testing"
	"time"
)

// stoppable holds every run until it is asked to stop, then exits as a cancelled sidecar does.
func stoppable(_ context.Context, _ string, args ...string) (Child, error) {
	progress := ""
	for i := 0; i+1 < len(args); i++ {
		if args[i] == "--progress" {
			progress = args[i+1]
		}
	}
	child := &stoppedChild{}
	go func() {
		for {
			if _, err := os.Stat(progress + ".cancel"); err == nil {
				child.exited.Store(true)
				return
			}
			time.Sleep(time.Millisecond)
		}
	}()
	return child, nil
}

type stoppedChild struct{ exited atomic.Bool }

func (c *stoppedChild) HasExited() bool       { return c.exited.Load() }
func (c *stoppedChild) ExitCode() (int, bool) { return exitCancelled, c.exited.Load() }

// heldProject is a project with two chapters and a service whose runs go on until they are asked to stop.
func heldProject(t *testing.T) *Service {
	t.Helper()
	p := newTestProject(t)
	p.addSecondChapter()
	service := p.service(&fakeSidecar{})
	service.launch = stoppable
	t.Cleanup(func() {
		service.Cancel()
		service.Wait()
	})
	return service
}

// A take stops every run (#5062): each ends as one that gave way, a background chapter may be started again, once, and a
// run the narrator cancels stays cancelled.

func TestStopForTakeEndsEveryRunForTheTake(t *testing.T) {
	service := heldProject(t)
	ended := make(chan State, 4)
	service.changed = func(state State) {
		if state.Phase == PhaseCancelled {
			ended <- state
		}
	}
	background := request(testChapter, 2)
	background.Background = true
	for _, r := range []Request{background, request(testSecondChapter, 2)} {
		if _, err := service.Start(r); err != nil {
			t.Fatal(err)
		}
	}

	service.StopForTake()
	service.Wait()

	for range 2 {
		if state := <-ended; !state.ForTake {
			t.Fatalf("state = %+v, want ended for the take", state)
		}
	}
	if !service.GaveWay(testChapter) || service.GaveWay(testSecondChapter) {
		t.Fatal("only the background chapter gave way")
	}
	if _, err := service.Start(background); err != nil {
		t.Fatal(err)
	}
	if service.GaveWay(testChapter) {
		t.Fatal("the give-way was not used up by the next start")
	}
}

func TestARunTheNarratorCancelsAfterATakeDidNotGiveWay(t *testing.T) {
	service := heldProject(t)
	release := make(chan struct{})
	service.launch = func(ctx context.Context, program string, args ...string) (Child, error) {
		child, err := stoppable(ctx, program, args...)
		return endsWhenReleased{child, release}, err
	}
	background := request(testChapter, 1)
	background.Background = true
	if _, err := service.Start(background); err != nil {
		t.Fatal(err)
	}

	service.StopForTake()
	service.Cancel()
	close(release)
	service.Wait()

	if service.GaveWay(testChapter) {
		t.Fatal("a cancelled run gave way")
	}
}

// endsWhenReleased is a sidecar that has been asked to stop and ends only once released.
type endsWhenReleased struct {
	Child
	release chan struct{}
}

func (e endsWhenReleased) HasExited() bool {
	select {
	case <-e.release:
		return e.Child.HasExited()
	default:
		return false
	}
}

// A run that starts while a take runs is stopped at once.
func TestARunStartedDuringATakeIsStoppedForIt(t *testing.T) {
	service := heldProject(t)
	service.config.TakeRunning = func() bool { return true }
	if _, err := service.Start(request(testChapter, 1)); err != nil {
		t.Fatal(err)
	}
	service.Wait()

	if state := service.State(); state.Phase != PhaseCancelled || !state.ForTake {
		t.Fatalf("state = %+v", state)
	}
}
