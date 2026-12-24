package findings

import (
	"bytes"
	"os"
	"testing"
	"time"

	"desktop/internal/persist"
)

func heldSample(t *testing.T, store *Store, scope, id string) {
	t.Helper()
	f := testFinding(id, "c-1", "v1")
	if _, err := store.SaveAnalyzerFindings(f.Analyzer, scope, []Finding{f}); err != nil {
		t.Fatal(err)
	}
}

func decodedDuring(work func()) int64 {
	before, _ := persist.Work()
	work()
	after, _ := persist.Work()
	return after - before
}

// Unchanged files are decoded once, whatever is asked of them; a write is decoded again, and only the file it wrote (issue 3805).
func TestReadsOfUnchangedFindingsDecodeEachFileOnce(t *testing.T) {
	store := NewStore(t.TempDir())
	heldSample(t, store, "c-1", "one")
	heldSample(t, store, "c-2", "two")
	read := func() {
		if _, err := store.Summary(); err != nil {
			t.Fatal(err)
		}
		if _, err := store.List(Query{}); err != nil {
			t.Fatal(err)
		}
		if _, found, err := store.Get("two"); err != nil || !found {
			t.Fatalf("Get: %v %v", found, err)
		}
	}
	if got := decodedDuring(read); got != 2 {
		t.Fatalf("the first reads decoded %d files, want 2", got)
	}
	if got := decodedDuring(read); got != 0 {
		t.Fatalf("reads of unchanged files decoded %d, want 0", got)
	}
	heldSample(t, store, "c-2", "three")
	if got := decodedDuring(read); got > 1 {
		t.Fatalf("after one write the reads decoded %d files, want 1", got)
	}
}

// Another writer's file of the same size and time is still seen, and a removed file's findings are not answered.
func TestAHeldFindingsFileRewrittenOrRemovedIsSeen(t *testing.T) {
	store := NewStore(t.TempDir())
	heldSample(t, store, "c-1", "one")
	if _, found, _ := store.Get("one"); !found {
		t.Fatal("not found")
	}
	f := testFinding("one", "c-1", "v1")
	path, err := store.scopePath(f.Analyzer, "c-1")
	if err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, bytes.ReplaceAll(raw, []byte(`"one"`), []byte(`"uno"`)), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, time.Now(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if _, found, _ := store.Get("uno"); !found {
		t.Fatal("the rewritten file was not decoded again")
	}
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	summary, err := store.Summary()
	if err != nil || summary.Total != 0 {
		t.Fatalf("after the removal: %+v, %v", summary, err)
	}
	store.mu.Lock()
	defer store.mu.Unlock()
	if len(store.held) != 0 {
		t.Fatalf("%d removed files are still held", len(store.held))
	}
}

// A decision changes the finding the next read answers, and not the one an earlier read handed out.
func TestADecisionDoesNotChangeAnEarlierAnswer(t *testing.T) {
	store := NewStore(t.TempDir())
	heldSample(t, store, "c-1", "one")
	before, err := store.List(Query{})
	if err != nil {
		t.Fatal(err)
	}
	if _, found, err := store.RecordDecision("one", "v1", StatusAccepted, "", "2026-01-01T00:00:00Z"); err != nil || !found {
		t.Fatalf("RecordDecision: %v %v", found, err)
	}
	after, _, _ := store.Get("one")
	if after.Review.Status != StatusAccepted || before[0].Review.Status != StatusUnreviewed {
		t.Fatalf("after %q, before %q", after.Review.Status, before[0].Review.Status)
	}
}
