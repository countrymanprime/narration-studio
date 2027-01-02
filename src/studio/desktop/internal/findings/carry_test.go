package findings

import (
	"errors"
	"math"
	"os"
	"strings"
	"testing"
)

// carried is an analyzer that used to write its words with a leading mark and numbers equal words.
var carried = Carry{
	Written: func(f Finding) bool { return strings.HasPrefix(f.Manuscript.Expected, "'") },
	Match: func(prior, next Finding) (float64, bool) {
		apart := math.Abs(prior.TimeRange.Start - next.TimeRange.Start)
		return apart, apart <= 1 && strings.TrimPrefix(prior.Manuscript.Expected, "'") == next.Manuscript.Expected
	},
}

func worded(id, version, words string, at float64) Finding {
	return Finding{
		SchemaVersion: SchemaVersion, ID: id, Analyzer: "words", EvidenceVersion: version,
		TimeRange:  &TimeRange{Start: at, End: at},
		Manuscript: &Manuscript{ChapterID: "c", Expected: words},
		Category:   CategoryTranscriptDiscrepancy, Severity: SeverityWarning,
		Review: ReviewState{Status: StatusUnreviewed},
	}
}

// answer decides, types and notes the finding under its own id.
func answer(t *testing.T, store *Store, f Finding, note string) {
	t.Helper()
	at := "2027-01-01T00:00:00Z"
	if _, _, err := store.RecordDecision(f.ID, f.EvidenceVersion, StatusDismissed, note, at); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordType(f.ID, f.EvidenceVersion, NoteTypes()[0], at); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordThread(f.ID, ThreadEntry{Op: ThreadAdd, Who: ThreadYou, Text: "thread " + note}, at); err != nil {
		t.Fatal(err)
	}
}

func run(t *testing.T, store *Store, fresh ...Finding) map[string]Finding {
	t.Helper()
	if err := store.CarryReviews("words", "c", fresh, carried); err != nil {
		t.Fatal(err)
	}
	saved, err := store.SaveAnalyzerFindings("words", "c", fresh)
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]Finding{}
	for _, f := range saved {
		byID[f.ID] = f
	}
	return byID
}

func wantReview(t *testing.T, f Finding, note string) {
	t.Helper()
	status, typed, thread := StatusDismissed, NoteTypes()[0], 1
	if note == "" {
		status, typed, thread = StatusUnreviewed, "", 0
	}
	review := f.Review
	if review.Status != status || review.Note != note || review.Type != typed || len(review.Thread) != thread {
		t.Errorf("%s: %+v, want %q", f.ID, review, note)
	}
	if thread == 1 && len(review.Thread) == 1 && review.Thread[0].Text != "thread "+note {
		t.Errorf("%s: thread %q, want that of %q", f.ID, review.Thread[0].Text, note)
	}
}

// Equal words are numbered, so dropping one mark passes each id to another finding: the review follows the place, and
// none shows another's (#5200). A later run changes nothing.
func TestAReviewFollowsItsPlaceWhenIDsPassAlong(t *testing.T) {
	for _, answered := range [][]bool{{true, true, true}, {true, false, true}, {false, true, false}} {
		store := NewStore(t.TempDir())
		// "'dinah" had an id of its own; the two unmarked ones were numbered without it.
		old := []Finding{worded("quoted-0", "v", "'dinah", 10), worded("dinah-0", "v", "dinah", 20), worded("dinah-1", "v", "dinah", 30)}
		run(t, store, old...)
		notes := []string{"first", "second", "third"}
		for i, f := range old {
			if answered[i] {
				answer(t, store, f, notes[i])
			}
		}
		now := []Finding{worded("dinah-0", "w", "dinah", 10), worded("dinah-1", "w", "dinah", 20), worded("dinah-2", "w", "dinah", 30)}
		for range 2 {
			saved := run(t, store, now...)
			if len(saved) != len(now) {
				t.Fatalf("%v: lists %d findings: %+v", answered, len(saved), saved)
			}
			for i, f := range now {
				want := ""
				if answered[i] {
					want = notes[i]
				}
				wantReview(t, saved[f.ID], want)
			}
		}
	}
}

func TestAReviewAgainstOtherEvidenceStaysSoAndAScopeWithNothingOldIsLeftAlone(t *testing.T) {
	store := NewStore(t.TempDir())
	run(t, store, worded("old", "v1", "'hare", 10))
	answer(t, store, worded("old", "v0", "'hare", 10), "stale")
	saved := run(t, store, worded("new", "v2", "hare", 10))
	if review := saved["new"].Review; review.Status != StatusUnreviewed || review.Note != "stale" {
		t.Fatalf("review = %+v", review)
	}
	if err := store.CarryReviews("words", "c", []Finding{worded("newer", "v3", "hare", 10)}, carried); err != nil {
		t.Fatal(err)
	}
	if got, err := store.List(Query{}); err != nil || len(got) != 1 || got[0].ID != "new" {
		t.Fatalf("stored = %+v, %v", got, err)
	}
	if err := store.CarryReviews("a/b", "c", nil, carried); err == nil {
		t.Fatal("a bad analyzer name was accepted")
	}
}

// A history that cannot be read or written leaves the stored findings as they were, and says so.
func TestAReviewThatCannotBeMovedChangesNothing(t *testing.T) {
	for name, breakIt := range map[string]func(t *testing.T, store *Store){
		"unreadable history": func(t *testing.T, store *Store) {
			t.Helper()
			if err := os.Remove(store.reviewPath()); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(store.reviewPath(), 0o755); err != nil {
				t.Fatal(err)
			}
		},
		"a save that fails": func(t *testing.T, _ *Store) {
			t.Helper()
			previous := writeFile
			writeFile = func(string, []byte, os.FileMode) error { return errors.New("disk full") }
			t.Cleanup(func() { writeFile = previous })
		},
	} {
		t.Run(name, func(t *testing.T) {
			store := NewStore(t.TempDir())
			old := worded("old", "v", "'hare", 10)
			run(t, store, old)
			answer(t, store, old, "mine")
			breakIt(t, store)
			if err := store.CarryReviews("words", "c", []Finding{worded("new", "w", "hare", 10)}, carried); err == nil {
				t.Fatal("no error")
			}
			if got, err := store.readScope(mustPath(t, store)); err != nil || len(got) != 1 || got[0].ID != "old" {
				t.Fatalf("stored = %+v, %v", got, err)
			}
		})
	}
}

func mustPath(t *testing.T, store *Store) string {
	t.Helper()
	path, err := store.scopePath("words", "c")
	if err != nil {
		t.Fatal(err)
	}
	return path
}

// A chosen type and a thread with no decision move too, and the type of the id's old owner is cleared.
func TestATypeAloneMovesAndTheOldOwnersIsCleared(t *testing.T) {
	store := NewStore(t.TempDir())
	old := []Finding{worded("quoted-0", "v", "'dinah", 10), worded("dinah-0", "v", "dinah", 20)}
	run(t, store, old...)
	if _, _, err := store.RecordType("dinah-0", "v", NoteTypes()[0], "t"); err != nil {
		t.Fatal(err)
	}
	saved := run(t, store, worded("dinah-0", "w", "dinah", 10), worded("dinah-1", "w", "dinah", 20))
	if saved["dinah-0"].Review.Type != "" || saved["dinah-1"].Review.Type != NoteTypes()[0] {
		t.Fatalf("types = %q, %q", saved["dinah-0"].Review.Type, saved["dinah-1"].Review.Type)
	}
}

// The history is written and then the findings cannot be: the next run does not move the reviews again, from ids that
// already hold what was moved onto them (#5205).
func TestACarryThatFailedHalfWayIsNotMadeTwice(t *testing.T) {
	store := NewStore(t.TempDir())
	old := []Finding{worded("quoted-0", "v", "'dinah", 10), worded("dinah-0", "v", "dinah", 20), worded("dinah-1", "v", "dinah", 30)}
	run(t, store, old...)
	for i, note := range []string{"first", "second", "third"} {
		answer(t, store, old[i], note)
	}
	now := []Finding{worded("dinah-0", "w", "dinah", 10), worded("dinah-1", "w", "dinah", 20), worded("dinah-2", "w", "dinah", 30)}
	path := mustPath(t, store)
	previous := writeFile
	writeFile = func(name string, data []byte, mode os.FileMode) error {
		if name == path {
			return errors.New("disk full")
		}
		return previous(name, data, mode)
	}
	err := store.CarryReviews("words", "c", now, carried)
	writeFile = previous
	if err == nil {
		t.Fatal("the failed write was not reported")
	}
	saved := run(t, store, now...)
	for i, note := range []string{"first", "second", "third"} {
		wantReview(t, saved[now[i].ID], note)
	}
}
