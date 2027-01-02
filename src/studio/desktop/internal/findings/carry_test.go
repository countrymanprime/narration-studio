package findings

import (
	"math"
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
