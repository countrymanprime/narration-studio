package transcript

import (
	"testing"

	"desktop/internal/findings"
)

func flag(id, version, expected, recorded string, at float64) findings.Finding {
	return findings.Finding{
		SchemaVersion: findings.SchemaVersion, ID: id, Analyzer: analyzerName, EvidenceVersion: version,
		Source:     findings.Source{File: "take.wav"},
		TimeRange:  &findings.TimeRange{Start: at, End: at},
		Manuscript: &findings.Manuscript{ChapterID: "chapter-1", Expected: expected, Recorded: recorded, Span: &findings.Span{ParagraphID: "p1"}},
		Category:   findings.CategoryTranscriptDiscrepancy, Severity: findings.SeverityWarning,
		Evidence: map[string]any{"kind": "MISREAD"},
		Review:   findings.ReviewState{Status: findings.StatusUnreviewed},
	}
}

// A flag an earlier comparison wrote with its quote marks keeps its decision, note, type and thread when the next one
// writes the same words without them (#5200), whether that changes its id or only its evidence.
func TestAReviewMovesToTheFlagAsWrittenNow(t *testing.T) {
	for name, c := range map[string]struct{ prior, next findings.Finding }{
		"a new id":           {flag("old", "v1", "'dinah", "dino", 12), flag("new", "v2", "dinah", "dino", 12)},
		"the same id":        {flag("one", "v1", "dinah", "'dino", 12), flag("one", "v2", "dinah", "dino", 12.2)},
		"a mark on its own":  {flag("old", "v1", "not ' high", "nigh", 12), flag("new", "v2", "not high", "nigh", 12)},
		"a narrower flag":    {flag("old", "v1", "'now dinah", "now dino", 12), flag("new", "v2", "dinah", "dino", 12.5)},
		"a folded spelling":  {flag("old", "v1", "collar", "colour", 12), flag("new", "v2", "collar", "color", 12)},
		"a cut-short phrase": {flag("old", "v1", "'a b c d e f g ...", "x", 12), flag("new", "v2", "a b c d e f g h ...", "x", 12)},
	} {
		t.Run(name, func(t *testing.T) {
			store := findings.NewStore(t.TempDir())
			save := func(f findings.Finding) []findings.Finding {
				t.Helper()
				if err := store.CarryReviews(analyzerName, "chapter-1", []findings.Finding{f}, rewritten); err != nil {
					t.Fatal(err)
				}
				saved, err := store.SaveAnalyzerFindings(analyzerName, "chapter-1", []findings.Finding{f})
				if err != nil {
					t.Fatal(err)
				}
				return saved
			}
			save(c.prior)
			if _, _, err := store.RecordDecision(c.prior.ID, "v1", findings.StatusDismissed, "a name", "2027-01-01T00:00:00Z"); err != nil {
				t.Fatal(err)
			}
			if _, _, err := store.RecordType(c.prior.ID, "v1", findings.NoteTypes()[0], "2027-01-01T00:00:00Z"); err != nil {
				t.Fatal(err)
			}
			if _, _, err := store.RecordThread(c.prior.ID, findings.ThreadEntry{Op: findings.ThreadAdd, Who: findings.ThreadYou, Text: "checked it"}, "2027-01-01T00:00:00Z"); err != nil {
				t.Fatal(err)
			}
			for run := range 2 { // a later run keeps what was moved
				saved := save(c.next)
				if len(saved) != 1 {
					t.Fatalf("run %d lists %d findings, want the new one alone: %+v", run, len(saved), saved)
				}
				review := saved[0].Review
				if saved[0].ID != c.next.ID || review.Status != findings.StatusDismissed || review.Note != "a name" || review.Type != findings.NoteTypes()[0] {
					t.Fatalf("run %d: %s %+v", run, saved[0].ID, review)
				}
				if len(review.Thread) != 1 {
					t.Fatalf("run %d: thread = %+v", run, review.Thread)
				}
			}
		})
	}
}

func TestAnotherFlagTakesNoReview(t *testing.T) {
	prior := flag("old", "v1", "'dinah", "dino", 12)
	for name, next := range map[string]findings.Finding{
		"other words":    flag("new", "v2", "dinah", "air", 12),
		"another place":  flag("new", "v2", "dinah", "dino", 40),
		"other evidence": flag("new", "v2", "dino", "dinah", 12),
		"now a skip":     flag("new", "v2", "dinah", "", 12),
	} {
		if _, ok := unquoted(prior, next); ok {
			t.Errorf("%s: matched", name)
		}
	}
	if writtenBefore(flag("old", "v1", "dinah", "dino", 12)) {
		t.Error("a flag as written now reads as written the old way")
	}
}

// A flag written now is not one written before, whatever it quotes: so a flag that is gone for a run and comes back gets
// its own review again, and nothing is moved between ordinary runs (#5214).
func TestAFlagQuotingTheAuthorIsNotReadAsWrittenBefore(t *testing.T) {
	build := func(quoted, matched string, at float64, ordinals map[string]int) findings.Finding {
		row := map[string]any{"kind": "MISREAD", "docText": quoted, "audioText": "griffin", "chapter": "One", "paragraph": 1, "srcpos": at, "projectTime": at}
		ev := map[string]markerEvidence{rowID(0, at): {matched: map[string]string{"MISREAD|" + quoted: matched}}}
		f, _ := buildFinding(row, ev, nil, findings.Project{Path: "p"}, nil, ordinals)
		return f
	}
	for quoted, matched := range map[string]string{"Gryphon": "griffin", "O’Brien": "o'brien", "forty two": "42", "grey storey": "gray story"} {
		if writtenBefore(build(quoted, matched, 10, map[string]int{})) {
			t.Errorf("%q reads as written before", quoted)
		}
	}
	all := func(from int) []findings.Finding {
		ordinals, out := map[string]int{}, []findings.Finding{}
		for _, at := range []float64{10, 50, 90}[from:] {
			out = append(out, build("Gryphon", "griffin", at, ordinals))
		}
		return out
	}
	store := findings.NewStore(t.TempDir())
	run := func(fresh []findings.Finding) []findings.Finding {
		t.Helper()
		if err := store.CarryReviews(analyzerName, "chapter-1", fresh, rewritten); err != nil {
			t.Fatal(err)
		}
		saved, err := store.SaveAnalyzerFindings(analyzerName, "chapter-1", fresh)
		if err != nil {
			t.Fatal(err)
		}
		return saved
	}
	run(all(0))
	first := all(0)[0]
	if _, _, err := store.RecordDecision(first.ID, first.EvidenceVersion, findings.StatusDismissed, "mine", "t"); err != nil {
		t.Fatal(err)
	}
	run(all(1)) // the first is gone for a run, as if fixed
	for _, f := range run(all(0)) {
		if f.ID == first.ID && (f.Review.Status != findings.StatusDismissed || f.Review.Note != "mine") {
			t.Fatalf("review = %+v", f.Review)
		}
	}
}
