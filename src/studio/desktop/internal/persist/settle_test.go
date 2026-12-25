package persist

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// An editor that saves by emptying the file and filling it again is read in between (#4590): the file is looked at again after a
// moment, and a save that has finished by then is loaded, not moved aside or replaced by the previous copy.
func TestASaveStillBeingWrittenIsNotDamage(t *testing.T) {
	for name, test := range map[string]struct {
		previous string
		looks    []string // what the file holds at each look after the first, which finds it empty
	}{
		"no previous copy":             {looks: []string{`{"a":1}`}},
		"a previous copy":              {previous: `{"a":0}`, looks: []string{`{"a":1}`}},
		"filled in two steps":          {looks: []string{`{"a":`, `{"a":1}`}},
		"two steps and a previous one": {previous: `{"a":0}`, looks: []string{`{"a":`, `{"a":1}`}},
	} {
		t.Run(name, func(t *testing.T) {
			reporter, recorded := newReporter()
			path := filepath.Join(t.TempDir(), "settings.json")
			write(t, path, "")
			if test.previous != "" {
				write(t, path+PreviousSuffix, test.previous)
			}
			looks := 0
			reporter.settle = func() {
				write(t, path, test.looks[looks])
				looks++
			}
			var got string
			outcome := reporter.ReadJSON(path, "settings", NarratorData, func(raw []byte) error {
				got = string(raw)
				return decodeObject(raw)
			})
			if outcome != Loaded || got != `{"a":1}` {
				t.Fatalf("outcome %v, read %q", outcome, got)
			}
			if held, err := os.ReadFile(path); err != nil || string(held) != `{"a":1}` {
				t.Fatalf("the file holds %q (%v)", held, err)
			}
			if kept, _ := filepath.Glob(path + ".corrupt-*"); len(kept) != 0 || len(recorded.notices) != 0 {
				t.Fatalf("kept aside %v, told %v", kept, recorded.notices)
			}
		})
	}
}

// A file that has stopped changing and does not decode is still damage, after one more look; one that never stops is given up on.
func TestDamageIsStillHandledAfterTheLooks(t *testing.T) {
	for name, test := range map[string]struct {
		change bool
		looks  int
	}{"unchanged": {looks: 1}, "always changing": {change: true, looks: settleLooks}} {
		t.Run(name, func(t *testing.T) {
			reporter, _ := newReporter()
			path := filepath.Join(t.TempDir(), "settings.json")
			write(t, path, "{")
			looks, content := 0, "{"
			reporter.settle = func() {
				looks++
				if test.change {
					content += "{"
					write(t, path, content)
				}
			}
			if outcome := reporter.ReadJSON(path, "settings", NarratorData, decodeObject); outcome != Quarantined || looks != test.looks {
				t.Fatalf("outcome %v after %d looks", outcome, looks)
			}
		})
	}
}

// A disposable file is healed at once, and a file that goes away during the wait is missing.
func TestTheWaitIsOnlyForANarratorsFile(t *testing.T) {
	reporter, _ := newReporter()
	path := filepath.Join(t.TempDir(), "recent.json")
	write(t, path, "")
	looks := 0
	reporter.settle = func() {
		looks++
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
	}
	if outcome := reporter.ReadJSON(path, "recent projects", Disposable, decodeObject); outcome != Healed || looks != 0 {
		t.Fatalf("disposable: outcome %v after %d looks", outcome, looks)
	}
	if outcome := reporter.ReadJSON(path, "settings", NarratorData, decodeObject); outcome != Missing || looks != 1 {
		t.Fatalf("narrator: outcome %v after %d looks", outcome, looks)
	}
}

// A save that lands while the previous copy is going in is kept, and the empty damaged copy made on the way is not left behind.
func TestASaveDuringARestoreLeavesNoEmptyCopy(t *testing.T) {
	reporter, _ := newReporter()
	reporter.settle = func() {}
	path := filepath.Join(t.TempDir(), "settings.json")
	write(t, path, "")
	write(t, path+PreviousSuffix, `{"a":0}`)
	reporter.now = func() time.Time { // asked for the kept copy's name, between the damaged read and the second look
		write(t, path, `{"a":1}`)
		return time.Date(2026, 9, 21, 10, 15, 30, 0, time.UTC)
	}
	if outcome := reporter.ReadJSON(path, "settings", NarratorData, decodeObject); outcome != Loaded {
		t.Fatalf("outcome %v", outcome)
	}
	if kept, _ := filepath.Glob(path + ".corrupt-*"); len(kept) != 0 {
		t.Fatalf("left behind: %v", kept)
	}
}

// A file that cannot be read at the second look is left where it is, not moved aside on the strength of the first.
func TestAFileThatCannotBeReadAfterTheWaitIsLeftAlone(t *testing.T) {
	reporter, recorded := newReporter()
	path := filepath.Join(t.TempDir(), "settings.json")
	write(t, path, "{")
	reporter.settle = func() {
		if err := os.Remove(path); err != nil {
			t.Fatal(err)
		}
		if err := os.Mkdir(path, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	if outcome := reporter.ReadJSON(path, "settings", NarratorData, decodeObject); outcome != Unreadable {
		t.Fatalf("outcome %v", outcome)
	}
	if kept, _ := filepath.Glob(path + ".corrupt-*"); len(kept) != 0 || len(recorded.notices) != 0 {
		t.Fatalf("kept aside %v, told %v", kept, recorded.notices)
	}
}
