package gapreview

import (
	"maps"
	"os"
	"testing"

	"desktop/internal/coverage"
	"desktop/internal/findings"
)

// An update to the recording check makes the chapter be checked again: what the narrator answered about a gap answers
// the same gap of the new result, whose words lost their quote marks and whose ids moved (#5200). Another gap is asked
// about, and a check the narrator asked for themselves starts unanswered as before.
func TestAnswersMoveToTheSameGapsAfterAnUpdateToTheCheck(t *testing.T) {
	f := newFixture(t)
	quoted := "'and then'"
	before := []coverage.GapLine{
		{ID: "missing:p-1:3", Kind: coverage.GapMissing, ParagraphIDs: []string{"p-1"}, TokenCount: 5, FirstWord: "'the", LastWord: "door"},
		{ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &quoted, FirstWord: "'and", LastWord: "then'"},
	}
	f.current.Gaps = before
	if _, err := f.service.Accept("c-1", "missing:p-1:3"); err != nil {
		t.Fatal(err)
	}
	if err := f.service.Ignore("c-1", "extra:p-1:9"); err != nil {
		t.Fatal(err)
	}
	f.service.config.Previous = func(key string) ([]coverage.GapLine, bool) { return before, key == "rec-1" }
	text := "and then"
	f.current = Current{EvidenceKey: "rec-2", Gaps: []coverage.GapLine{
		{ID: "missing:p-1:2", Kind: coverage.GapMissing, ParagraphIDs: []string{"p-1"}, TokenCount: 4, FirstWord: "the", LastWord: "door"},
		{ID: "extra:p-1:7", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, TokenCount: 2, Text: &text, FirstWord: "and", LastWord: "then"},
		{ID: "missing:p-2:20", Kind: coverage.GapMissing, ParagraphIDs: []string{"p-2"}, TokenCount: 4, FirstWord: "the", LastWord: "door"},
	}}
	for run := range 2 { // carried once, however often the check is recorded
		if err := f.service.Record("c-1", false); err != nil {
			t.Fatal(err)
		}
		got, err := f.service.Reviews("c-1")
		want := map[string]Decision{"missing:p-1:2": Accepted, "extra:p-1:7": Ignored}
		if err != nil || !maps.Equal(got, want) {
			t.Fatalf("run %d: %v, %v", run, got, err)
		}
	}
	file, err := f.service.read()
	if err != nil || len(file.Reviews) != 4 {
		t.Fatalf("reviews = %+v, %v", file.Reviews, err)
	}

	f.current.EvidenceKey = "rec-3" // the next check, made by the same version
	if err := f.service.Record("c-1", false); err != nil {
		t.Fatal(err)
	}
	if got, err := f.service.Reviews("c-1"); err != nil || len(got) != 0 {
		t.Fatalf("after another check: %v, %v", got, err)
	}
}

// A review file that cannot be read fails the carry only: the retakes the check heard are listed all the same.
func TestAReviewFileThatCannotBeReadStillListsTheRetakes(t *testing.T) {
	f := newFixture(t)
	f.service.config.Previous = func(string) ([]coverage.GapLine, bool) { return nil, false }
	if err := os.MkdirAll(File(f.project), 0o755); err != nil { // a folder in the file's place
		t.Fatal(err)
	}
	text := "and then"
	at := coverage.RegionPosition{ItemGUID: "{I}", SourceTime: 4}
	f.current.Gaps = []coverage.GapLine{{
		ID: "extra:p-1:9", Kind: coverage.GapExtra, ParagraphIDs: []string{"p-1"}, Text: &text, FirstWord: "and", LastWord: "then",
		AfterLastAudio: true, Position: &at, Before: &at, After: &coverage.RegionPosition{ItemGUID: "{I}", SourceTime: 6},
	}}
	if err := f.service.Record("c-1", true); err == nil {
		t.Fatal("the review file that cannot be read was not reported")
	}
	if listed, err := f.store.List(findings.Query{Analyzer: RetakeAnalyzer}); err != nil || len(listed) != 1 {
		t.Fatalf("listed = %+v, %v", listed, err)
	}
}
