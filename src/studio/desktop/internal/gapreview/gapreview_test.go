package gapreview

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"desktop/internal/coverage"
	"desktop/internal/findings"
)

type fixture struct {
	project string
	store   *findings.Store
	current Current
	err     error
	service *Service
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{project: t.TempDir()}
	f.store = findings.NewStore(f.project)
	text := "and then"
	f.current = Current{EvidenceKey: "rec-1", Gaps: []coverage.GapLine{
		{ID: "missing:p-1:3", Kind: coverage.GapMissing, ParagraphIDs: []string{"p-1"}, TokenCount: 4, FirstWord: "the", LastWord: "door", ConfReason: coverage.ConfNoWordScores},
		{ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &text, FirstWord: "and", LastWord: "then", ConfReason: coverage.ConfNoWordScores},
	}}
	f.service = New(Config{Project: f.project, Findings: f.store, Current: func(string) (Current, error) { return f.current, f.err }})
	return f
}

func (f *fixture) summary(t *testing.T) findings.Summary {
	t.Helper()
	summary, err := f.store.Summary()
	if err != nil {
		t.Fatal(err)
	}
	return summary
}

func TestAcceptMakesOneNoteWithTheSuggestedDecision(t *testing.T) {
	f := newFixture(t)
	finding, err := f.service.Accept("c-1", "missing:p-1:3")
	if err != nil {
		t.Fatal(err)
	}
	if finding.Category != findings.CategoryPickup || finding.Analyzer != AnalyzerName || finding.Review.Status != findings.StatusAccepted {
		t.Fatalf("finding = %+v", finding)
	}
	if finding.Confidence != nil || finding.ConfidenceReason != coverage.ConfNoWordScores {
		t.Fatalf("confidence = %v %q", finding.Confidence, finding.ConfidenceReason)
	}
	if finding.Manuscript == nil || finding.Manuscript.Span == nil || finding.Manuscript.Span.ParagraphID != "p-1" || finding.Manuscript.Expected != "the … door" {
		t.Fatalf("manuscript = %+v", finding.Manuscript)
	}
	if summary := f.summary(t); summary.Total != 1 || summary.Decided != 1 || summary.Cleared != 0 {
		t.Fatalf("summary = %+v", summary)
	}
}

func TestAnExtraGapKeepsWhatWasHeard(t *testing.T) {
	f := newFixture(t)
	finding, err := f.service.Accept("c-1", "extra:p-1:9")
	if err != nil {
		t.Fatal(err)
	}
	if finding.Manuscript.Recorded != "and then" || finding.Manuscript.Expected != "" {
		t.Fatalf("manuscript = %+v", finding.Manuscript)
	}
}

// TestARepeatGapIsADuplicateReadNotAPickup: issue #2251 item 30. Chapter text said twice is a second take, fixed in the
// edit, so accepting it makes a duplicate_read note that names the words said again.
func TestARepeatGapIsADuplicateReadNotAPickup(t *testing.T) {
	f := newFixture(t)
	text, again := "sorry and then", "and then"
	f.current.Gaps = append(f.current.Gaps, coverage.GapLine{
		ID: "extra:p-1:12", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 3, Text: &text, RepeatOf: &again,
		FirstWord: "sorry", LastWord: "then", ConfReason: coverage.ConfNoWordScores,
	})
	finding, err := f.service.Accept("c-1", "extra:p-1:12")
	if err != nil {
		t.Fatal(err)
	}
	if finding.Category != findings.CategoryDuplicateRead || finding.Manuscript.Recorded != text || finding.Manuscript.Expected != again {
		t.Fatalf("finding = %+v %+v", finding.Category, finding.Manuscript)
	}
	if finding.Evidence["repeat_of"] != again {
		t.Fatalf("evidence = %+v", finding.Evidence)
	}
	plain, err := f.service.Accept("c-1", "extra:p-1:9")
	if err != nil {
		t.Fatal(err)
	}
	if plain.Category != findings.CategoryPickup {
		t.Fatalf("an aside stays a pickup: %+v", plain.Category)
	}
}

func TestAcceptTwiceIsOne(t *testing.T) {
	f := newFixture(t)
	first, err := f.service.Accept("c-1", "missing:p-1:3")
	if err != nil {
		t.Fatal(err)
	}
	second, err := f.service.Accept("c-1", "missing:p-1:3")
	if err != nil {
		t.Fatal(err)
	}
	if first.ID != second.ID || f.summary(t).Total != 1 {
		t.Fatalf("ids %q %q, total %d", first.ID, second.ID, f.summary(t).Total)
	}
}

func TestIgnoreMakesNoNoteAndReadsAsIgnored(t *testing.T) {
	f := newFixture(t)
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	if f.summary(t).Total != 0 {
		t.Fatal("ignoring made a finding")
	}
	reviews, err := f.service.Reviews("c-1")
	if err != nil || len(reviews) != 1 || reviews["extra:p-1:9"] != Ignored {
		t.Fatalf("reviews = %v, %v", reviews, err)
	}
}

func TestReviewsReadAsAMap(t *testing.T) {
	f := newFixture(t)
	if reviews, _ := f.service.Reviews("c-1"); len(reviews) != 0 {
		t.Fatalf("reviews = %v", reviews)
	}
	if _, err := f.service.Accept("c-1", "missing:p-1:3"); err != nil {
		t.Fatal(err)
	}
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	reviews, _ := f.service.Reviews("c-1")
	if len(reviews) != 2 || reviews["missing:p-1:3"] != Accepted || reviews["extra:p-1:9"] != Ignored {
		t.Fatalf("reviews = %v", reviews)
	}
	if other, _ := f.service.Reviews("c-2"); len(other) != 0 {
		t.Fatalf("another chapter's reviews = %v", other)
	}
}

func TestAStaleOrAbsentResultAndAnUnknownGapAreRefusedAndWriteNothing(t *testing.T) {
	f := newFixture(t)
	for _, id := range []string{"nope", "../../etc/passwd", ""} {
		if _, err := f.service.Accept("c-1", id); err == nil {
			t.Fatalf("accepted unknown gap %q", id)
		}
		if err := f.service.Ignore("c-1", id); err == nil {
			t.Fatalf("ignored unknown gap %q", id)
		}
	}
	for _, chapter := range []string{"../c-1", "a/b", ""} {
		if _, err := f.service.Accept(chapter, "missing:p-1:3"); err == nil {
			t.Fatalf("accepted for chapter %q", chapter)
		}
	}
	f.err = ErrNotCurrent
	if _, err := f.service.Accept("c-1", "missing:p-1:3"); !errors.Is(err, ErrNotCurrent) {
		t.Fatalf("err = %v", err)
	}
	if err := f.service.Ignore("c-1", "missing:p-1:3"); !errors.Is(err, ErrNotCurrent) {
		t.Fatalf("err = %v", err)
	}
	if reviews, err := f.service.Reviews("c-1"); err != nil || len(reviews) != 0 {
		t.Fatalf("reviews = %v, %v", reviews, err)
	}
	if _, err := os.Stat(File(f.project)); !os.IsNotExist(err) {
		t.Fatal("a refusal wrote the review file")
	}
	if f.summary(t).Total != 0 {
		t.Fatal("a refusal wrote a finding")
	}
}

func TestADecidedGapIsNotDecidedTheOtherWay(t *testing.T) {
	f := newFixture(t)
	if err := f.service.Ignore("c-1", "missing:p-1:3"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.service.Accept("c-1", "missing:p-1:3"); err == nil {
		t.Fatal("an ignored gap was accepted")
	}
	if _, err := f.service.Accept("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err == nil {
		t.Fatal("an accepted gap was ignored")
	}
}

func TestAReviewFollowsTheEvidence(t *testing.T) {
	f := newFixture(t)
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	accepted, err := f.service.Accept("c-1", "missing:p-1:3")
	if err != nil {
		t.Fatal(err)
	}
	// A new check run: a new evidence key, the same gap ids.
	f.current.EvidenceKey = "rec-2"
	if reviews, _ := f.service.Reviews("c-1"); len(reviews) != 0 {
		t.Fatalf("old reviews still read: %v", reviews)
	}
	raw, err := os.ReadFile(File(f.project))
	if err != nil || strings.Count(string(raw), `"evidenceKey": "rec-1"`) != 2 {
		t.Fatalf("history was dropped: %s %v", raw, err)
	}
	// The accepted note stays in the store as any note does.
	if got, found, err := f.store.Get(accepted.ID); err != nil || !found || got.Review.Status != findings.StatusAccepted {
		t.Fatalf("note = %+v %v %v", got, found, err)
	}
	// The same gap in the new run is a different finding.
	again, err := f.service.Accept("c-1", "missing:p-1:3")
	if err != nil || again.ID == accepted.ID {
		t.Fatalf("again = %q (%v), first %q", again.ID, err, accepted.ID)
	}
}

func TestTheFileIsNarratorData(t *testing.T) {
	f := newFixture(t)
	path := File(f.project)
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := f.service.Ignore("c-1", "missing:p-1:3"); err != nil {
		t.Fatal(err)
	}
	aside, _ := filepath.Glob(path + ".corrupt-*")
	if len(aside) != 1 {
		t.Fatalf("corrupt file not kept aside: %v", aside)
	}
	if reviews, _ := f.service.Reviews("c-1"); reviews["missing:p-1:3"] != Ignored {
		t.Fatalf("reviews = %v", reviews)
	}

	newer := `{"schemaVersion":99,"reviews":[]}`
	if err := os.WriteFile(path, []byte(newer), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err == nil {
		t.Fatal("a newer file was written over")
	}
	if raw, _ := os.ReadFile(path); string(raw) != newer {
		t.Fatalf("a newer file was changed: %s", raw)
	}
	if leftover, _ := filepath.Glob(path + ".tmp"); len(leftover) != 0 {
		t.Fatalf("temporary file left: %v", leftover)
	}
}

// A retake after the last audio is a finding as soon as a check hears it (#5114), and the same retake in a later check is the same
// finding with what was decided on it.
func TestARetakeIsListedAndKeepsItsDecisionThroughLaterChecks(t *testing.T) {
	f := newFixture(t)
	again := "and then"
	// Each reading is its own audio: an item, and where in its source the words start and end.
	retake := func(id, item string, at float64) coverage.GapLine {
		return coverage.GapLine{
			ID: id, Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &again, RepeatOf: &again, AfterLastAudio: true,
			ConfReason: coverage.ConfNoWordScores,
			Position:   &coverage.RegionPosition{ItemGUID: item, SourceTime: at},
			After:      &coverage.RegionPosition{ItemGUID: item, SourceTime: at + 1},
		}
	}
	f.current.Gaps = []coverage.GapLine{retake("extra:p-1:9", "a", 10), retake("extra:p-1:9:2", "a", 20)}
	listed := func() []findings.Finding {
		t.Helper()
		if err := f.service.Record("c-1", true); err != nil {
			t.Fatal(err)
		}
		list, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
		if err != nil {
			t.Fatal(err)
		}
		return list
	}
	first := listed()
	if len(first) != 2 || first[0].ID == first[1].ID || first[0].Category != findings.CategoryDuplicateRead || first[0].Review.Status != findings.StatusUnreviewed {
		t.Fatalf("listed = %+v", first)
	}

	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	accepted, err := f.service.Accept("c-1", "extra:p-1:9:2")
	if err != nil || accepted.Analyzer != RetakeAnalyzer || accepted.Review.Status != findings.StatusAccepted {
		t.Fatalf("accepted = %+v, %v", accepted, err)
	}

	// A later check: the words before moved, so the gap ids and the record did.
	f.current = Current{EvidenceKey: "rec-2", Gaps: []coverage.GapLine{retake("extra:p-1:14", "a", 10.1), retake("extra:p-1:14:2", "a", 20)}}
	later := listed()
	if len(later) != 2 || f.summary(t).Total != 2 {
		t.Fatalf("later = %+v, total %d", later, f.summary(t).Total)
	}
	reviews, err := f.service.Reviews("c-1")
	if err != nil || reviews["extra:p-1:14"] != Ignored || reviews["extra:p-1:14:2"] != Accepted {
		t.Fatalf("reviews = %v, %v", reviews, err)
	}

	// A check that no longer hears them marks both.
	f.current = Current{EvidenceKey: "rec-3"}
	if err := f.service.Record("c-1", false); err != nil {
		t.Fatal(err)
	}
	if left, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer}); err != nil || len(left) != 0 {
		t.Fatalf("still listed = %+v, %v", left, err)
	}
	gone, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer, IncludeNotInLatestRun: true})
	if err != nil || len(gone) != 2 || !gone[0].NotInLatestRun || !gone[1].NotInLatestRun {
		t.Fatalf("gone = %+v, %v", gone, err)
	}
}

func TestACheckWithNoRetakeReadsAndWritesNothing(t *testing.T) {
	f := newFixture(t)
	f.err = errors.New("the stored result is not to be read")
	if err := f.service.Record("c-1", false); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(f.project, filepath.FromSlash(findings.Dir), RetakeAnalyzer)); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("a folder was made: %v", err)
	}
}

// An answer stays with the audio it was given about: a reading deleted in the DAW takes its answer with it, and neither the same
// words read again nor the reading beside it inherits it.
func TestAnAnswerNeverMovesToAnotherReadingOfTheSameWords(t *testing.T) {
	again := "and then"
	retake := func(id, item string, at float64) coverage.GapLine {
		return coverage.GapLine{
			ID: id, Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &again, RepeatOf: &again, AfterLastAudio: true,
			ConfReason: coverage.ConfNoWordScores,
			Position:   &coverage.RegionPosition{ItemGUID: item, SourceTime: at},
			After:      &coverage.RegionPosition{ItemGUID: item, SourceTime: at + 1},
		}
	}
	for name, c := range map[string]struct{ before, after []coverage.GapLine }{
		"deleted, then read again":          {[]coverage.GapLine{retake("extra:p-1:9", "a", 10)}, []coverage.GapLine{retake("extra:p-1:9", "b", 10)}},
		"the first of two deleted":          {[]coverage.GapLine{retake("extra:p-1:9", "a", 10), retake("extra:p-1:9:2", "b", 10)}, []coverage.GapLine{retake("extra:p-1:9", "b", 10)}},
		"recorded elsewhere in one item":    {[]coverage.GapLine{retake("extra:p-1:9", "a", 10)}, []coverage.GapLine{retake("extra:p-1:9", "a", 30)}},
		"with no place in the audio at all": {[]coverage.GapLine{{ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, RepeatOf: &again, AfterLastAudio: true}}, []coverage.GapLine{{ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, RepeatOf: &again, AfterLastAudio: true}}},
	} {
		f := newFixture(t)
		f.current.Gaps = c.before
		if err := f.service.Record("c-1", true); err != nil {
			t.Fatal(name, err)
		}
		if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
			t.Fatal(name, err)
		}
		f.current = Current{EvidenceKey: "rec-2"}
		if err := f.service.Record("c-1", false); err != nil {
			t.Fatal(name, err)
		}
		f.current = Current{EvidenceKey: "rec-3", Gaps: c.after}
		if err := f.service.Record("c-1", true); err != nil {
			t.Fatal(name, err)
		}
		reviews, err := f.service.Reviews("c-1")
		open, listErr := f.store.List(findings.Query{Analyzer: RetakeAnalyzer, Status: findings.StatusUnreviewed})
		if err != nil || listErr != nil || len(reviews) != 0 || len(open) != 1 {
			t.Errorf("%s: reviews = %v, open = %d, %v %v", name, reviews, len(open), err, listErr)
		}
	}
}

// A retake's finding is its only answer: taken back on Proof it is taken back on the card, and neither answer overwrites the other.
func TestTheCardAnswersARetakeFromItsFindingAlone(t *testing.T) {
	f := newFixture(t)
	again := "and then"
	f.current.Gaps = []coverage.GapLine{{ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &again, RepeatOf: &again, AfterLastAudio: true, ConfReason: coverage.ConfNoWordScores}}
	decide := func(finding findings.Finding, status findings.Status) {
		t.Helper()
		if _, _, err := f.store.RecordDecision(finding.ID, finding.EvidenceVersion, status, "my words", "2026-01-01T00:00:00Z"); err != nil {
			t.Fatal(err)
		}
	}
	accepted, err := f.service.Accept("c-1", "extra:p-1:9")
	if err != nil {
		t.Fatal(err)
	}
	decide(accepted, findings.StatusAccepted)
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err == nil {
		t.Fatal("ignored over a note")
	}
	if kept, _, _ := f.store.Get(accepted.ID); kept.Review.Status != findings.StatusAccepted || kept.Review.Note != "my words" {
		t.Fatalf("the note changed: %+v", kept.Review)
	}
	decide(accepted, findings.StatusDismissed)
	if _, err := f.service.Accept("c-1", "extra:p-1:9"); err == nil {
		t.Fatal("accepted over a dismissal")
	}
	decide(accepted, findings.StatusUnreviewed)
	if reviews, err := f.service.Reviews("c-1"); err != nil || len(reviews) != 0 {
		t.Fatalf("reviews = %v, %v", reviews, err)
	}
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
}

// TestARetakeIsListedWithItsParagraphsAndItsPlace: the note says which paragraphs were read again, the word a retake that
// stops half way got to, and where it is, so it can be heard (#5114).
func TestARetakeIsListedWithItsParagraphsAndItsPlace(t *testing.T) {
	f := newFixture(t)
	text, again := "the white rabbit", "The White Rabbit"
	f.current.Paragraphs = []string{"p-0", "p-1", "p-2"}
	f.current.Gaps = []coverage.GapLine{{
		ID: "extra:p-1:20", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1", "p-2"}, TokenCount: 3, Text: &text, RepeatOf: &again,
		AfterLastAudio: true, StopsAt: "Rabbit",
		Position: &coverage.RegionPosition{ItemGUID: "{A}", SourceTime: 40}, After: &coverage.RegionPosition{ItemGUID: "{B}", SourceTime: 3},
	}}
	f.current.Place = func(position coverage.RegionPosition) (Placed, bool) {
		if position.ItemGUID == "{A}" {
			return Placed{Seconds: 842, File: "a.wav", ItemEnd: 44}, true
		}
		return Placed{Seconds: 849, File: "b.wav", ItemEnd: 9}, true
	}
	if err := f.service.Record("c-1", true); err != nil {
		t.Fatal(err)
	}
	listed, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
	if err != nil || len(listed) != 1 {
		t.Fatalf("listed = %v %v", listed, err)
	}
	got := listed[0]
	if got.Evidence["paragraph"] != float64(2) || got.Evidence["last_paragraph"] != float64(3) || got.Evidence["stops_at"] != "Rabbit" {
		t.Fatalf("evidence = %+v", got.Evidence)
	}
	// It ends in another item: the audio to hear stops where its own file's does.
	if r := got.TimeRange; r == nil || r.Start != 842 || r.End != 849 || *r.SourceStart != 40 || *r.SourceEnd != 44 || got.Source.File != "a.wav" {
		t.Fatalf("time = %+v, file %q", got.TimeRange, got.Source.File)
	}
}

// A used retake stands in its old read's place, so the next check does not hear it: it stays listed, to be put back (#5114).
func TestAUsedRetakeStaysListedAfterTheNextCheck(t *testing.T) {
	f := newFixture(t)
	text := "the white rabbit"
	f.current.Gaps = []coverage.GapLine{{ID: "extra:p-1:20", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, Text: &text, RepeatOf: &text, AfterLastAudio: true}}
	if err := f.service.Record("c-1", true); err != nil {
		t.Fatal(err)
	}
	listed, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
	if err != nil || len(listed) != 1 {
		t.Fatal(listed, err)
	}
	listed[0].Evidence["used"] = true
	if _, err := f.store.MergeAnalyzerFindings(RetakeAnalyzer, "c-1", listed); err != nil {
		t.Fatal(err)
	}
	f.current.Gaps = nil
	if err := f.service.Record("c-1", false); err != nil {
		t.Fatal(err)
	}
	after, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
	if err != nil || len(after) != 1 || after[0].NotInLatestRun {
		t.Fatalf("after = %+v, %v", after, err)
	}
}

// A move undone in the DAW itself leaves the retake after the last audio again: the next check opens its note, which was
// settled by the move. A decision the narrator made by hand stays.
func TestARetakeMovedBackInTheDAWOpensItsNoteAgain(t *testing.T) {
	for name, used := range map[string]bool{"used": true, "decided by hand": false} {
		f := newFixture(t)
		text := "the white rabbit"
		f.current.Gaps = []coverage.GapLine{{ID: "extra:p-1:20", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, Text: &text, RepeatOf: &text, AfterLastAudio: true}}
		if err := f.service.Record("c-1", true); err != nil {
			t.Fatal(err)
		}
		listed, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
		if err != nil || len(listed) != 1 {
			t.Fatal(listed, err)
		}
		if used {
			listed[0].Evidence["used"] = true
			if _, err := f.store.MergeAnalyzerFindings(RetakeAnalyzer, "c-1", listed); err != nil {
				t.Fatal(err)
			}
		}
		if _, _, err := f.store.RecordDecision(listed[0].ID, listed[0].EvidenceVersion, findings.StatusAccepted, "", "2027-01-01T00:00:00Z", findings.FixEdit); err != nil {
			t.Fatal(err)
		}
		if err := f.service.Record("c-1", true); err != nil {
			t.Fatal(err)
		}
		got, _, err := f.store.Get(listed[0].ID)
		if err != nil {
			t.Fatal(err)
		}
		want := findings.StatusAccepted
		if used {
			want = findings.StatusUnreviewed
		}
		if got.Review.Status != want || got.Evidence[UsedKey] != nil {
			t.Errorf("%s: review %+v, evidence %v", name, got.Review, got.Evidence)
		}
	}
}

// Used, then checked before the project is saved (the retake is still heard), then saved and checked again: the way back is
// still there (#5114).
func TestACheckBeforeTheSaveDoesNotLoseThatARetakeWasUsed(t *testing.T) {
	f := newFixture(t)
	text := "the white rabbit"
	gaps := []coverage.GapLine{{ID: "extra:p-1:20", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, Text: &text, RepeatOf: &text, AfterLastAudio: true}}
	f.current.Gaps = gaps
	record := func(heard bool) findings.Finding {
		t.Helper()
		if err := f.service.Record("c-1", heard); err != nil {
			t.Fatal(err)
		}
		listed, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer})
		if err != nil || len(listed) != 1 {
			t.Fatal(listed, err)
		}
		return listed[0]
	}
	first := record(true)
	first.Evidence[UsedKey], first.Evidence[UsedOnceKey] = true, true
	if _, err := f.store.MergeAnalyzerFindings(RetakeAnalyzer, "c-1", []findings.Finding{first}); err != nil {
		t.Fatal(err)
	}
	unsaved := record(true)
	if unsaved.Review.Status != findings.StatusUnreviewed || unsaved.Evidence[UsedKey] != nil || unsaved.Evidence[UsedOnceKey] != true {
		t.Fatalf("heard again: %+v %v", unsaved.Review, unsaved.Evidence)
	}
	f.current.Gaps = nil
	saved := record(false)
	if saved.Review.Status != findings.StatusAccepted || saved.Review.Fix != findings.FixEdit || saved.Evidence[UsedKey] != true {
		t.Fatalf("saved and checked: %+v %v", saved.Review, saved.Evidence)
	}
}
