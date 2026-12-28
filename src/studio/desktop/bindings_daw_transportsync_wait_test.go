package main

import (
	"context"
	"testing"
	"time"

	"desktop/internal/bridge"
)

// #3752: on a link slower than 3 s a watch renewal taken back reads as a refused lease, and the page ends the play it is following.
// Every call of the transport is waited for as a slow link needs; a DAW gone quiet is the page's to see, from positions that stop.
func TestAWatchRenewalIsWaitedForOnASlowLink(t *testing.T) {
	for action, wait := range map[string]time.Duration{"watch": writeCommandTimeout, "play": writeCommandTimeout} {
		ctx, cancel := transportSyncContext(action)
		defer cancel()
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) < wait-time.Second {
			t.Errorf("%s: waits until %v, want %v from now", action, deadline, wait)
		}
		if bridge.IsPatientRead(ctx) != (action == "watch") {
			t.Errorf("%s: patient read = %v", action, bridge.IsPatientRead(ctx))
		}
		if ctx.Err() != nil {
			t.Errorf("%s: %v", action, context.Cause(ctx))
		}
	}
}
