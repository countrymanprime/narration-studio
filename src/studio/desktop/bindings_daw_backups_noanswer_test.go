package main

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"desktop/internal/audacitybridge"
	"desktop/internal/dawport"
)

// A restore Audacity did not answer in time may still have put the audio back, so the refusal says it is not confirmed (#4045).
func TestDawRestoreBackupWithNoAnswerIsUnconfirmed(t *testing.T) {
	cases := map[string]struct {
		err  error
		code string
	}{
		"deadline":     {fmt.Errorf("paste: %w", context.DeadlineExceeded), dawport.CodeUnconfirmed},
		"pipe timeout": {audacitybridge.ErrTimeout, dawport.CodeUnconfirmed},
		"refused":      {errors.New("no such command"), ""},
	}
	for name, c := range cases {
		role := &fakeBackupKeeper{err: c.err}
		got, err := dawRestoreBackupIn(context.Background(), "Audacity", dawport.Support{Available: true}, role, "id")
		if err != nil || got.OK || got.Code != c.code || got.Refused == "" {
			t.Errorf("%s: got %+v, %v; want code %q", name, got, err, c.code)
		}
	}
}
