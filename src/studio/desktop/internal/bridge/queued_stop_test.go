package bridge

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// commandFiles is the names of the command files waiting for REAPER, in the order it reads them.
func commandFiles(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(dir, "commands"))
	if err != nil {
		t.Fatal(err)
	}
	names := make([]string, 0, len(entries))
	for _, entry := range entries {
		names = append(names, entry.Name())
	}
	return names
}

// The stop behind an unconfirmed start waits in the folder, and a later client of the session numbers its own commands after it, so it
// is neither overwritten nor read after a newer one (#4355).
func TestAQueuedStopWaitsAndTheNextClientNumbersAfterIt(t *testing.T) {
	actions, _, dir := newActionsSession(t, true)
	if err := actions.QueueRecordStop(); err != nil {
		t.Fatal(err)
	}
	// A file that is not a numbered command (one half written, or left by something else) takes no part in the numbering.
	for _, other := range []string{"notes.txt", "later.cmd"} {
		if err := os.WriteFile(filepath.Join(dir, "commands", other), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	next, err := New(dir)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := next.Send("record_start", []string{"run"}); err != nil {
		t.Fatal(err)
	}

	want := []string{"00000000.cmd", "00000001.cmd", "later.cmd", "notes.txt"}
	if got := commandFiles(t, dir); !slices.Equal(got, want) {
		t.Fatalf("command files %v, want %v", got, want)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "commands", "00000000.cmd"))
	if err != nil || !strings.Contains(string(raw), "record_stop") {
		t.Fatalf("the waiting stop reads %q, %v", raw, err)
	}
}

func TestAFolderThatCannotBeListedStartsTheNumberingAtZero(t *testing.T) {
	if got := nextCommandNumber(filepath.Join(t.TempDir(), "missing")); got != 0 {
		t.Fatalf("next command number %d, want 0", got)
	}
}

func TestAQueuedStopIsRefusedByTheGateAndReportsAFailedSend(t *testing.T) {
	refused, _, dir := newActionsSession(t, false)
	if err := refused.QueueRecordStop(); !errors.Is(err, errGateRefused) {
		t.Fatalf("err = %v, want errGateRefused", err)
	}
	if got := commandFiles(t, dir); len(got) != 0 {
		t.Fatalf("a refused stop wrote %v", got)
	}

	actions, _, dir := newActionsSession(t, true)
	if err := os.RemoveAll(filepath.Join(dir, "commands")); err != nil {
		t.Fatal(err)
	}
	if err := actions.QueueRecordStop(); err == nil {
		t.Fatal("a stop that could not be written was reported as queued")
	}
}
