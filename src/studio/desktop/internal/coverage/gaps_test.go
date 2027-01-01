package coverage

import (
	"encoding/json"
	"reflect"
	"slices"
	"strings"
	"testing"
)

func paras(spec ...any) []ParagraphLine {
	lines := []ParagraphLine{}
	for i := 0; i < len(spec); i += 2 {
		lines = append(lines, ParagraphLine{ID: spec[i].(string), Tokens: 4, Present: spec[i+1].(int)})
	}
	return lines
}

func region(kind string, count int, ids ...string) RegionLine {
	return RegionLine{Kind: kind, ParagraphIDs: ids, TokenCount: count, FirstWord: "a", LastWord: "z"}
}

func TestRegionKindsMapToGapKinds(t *testing.T) {
	rows := []struct {
		region string
		gap    GapKind
		isGap  bool
	}{
		{"skip", GapMissing, true},
		{"different_text", GapMisread, true},
		{"short_read", GapMisread, true},
		{"head", "", false},
		{"tail", "", false},
		{"future_kind", GapOther, true},
	}
	for _, row := range rows {
		kind, isGap := gapKindOf(row.region)
		if kind != row.gap || isGap != row.isGap {
			t.Errorf("%s = %q, %v; want %q, %v", row.region, kind, isGap, row.gap, row.isGap)
		}
	}
	// A region kind the table does not know is carried as other, never dropped.
	report := Report{Paragraphs: paras("p1", 4, "p2", 0, "p3", 4), Regions: []RegionLine{region("future_kind", 2, "p2")}}
	gaps, _ := ClassifyGaps(report)
	if len(gaps) != 1 || gaps[0].Kind != GapOther {
		t.Fatalf("gaps = %+v", gaps)
	}
}

func TestAnUnreadParagraphBetweenReadOnesIsMissing(t *testing.T) {
	report := Report{Paragraphs: paras("p1", 4, "p2", 0, "p3", 4), Regions: []RegionLine{region("skip", 4, "p2")}}
	gaps, unfinished := ClassifyGaps(report)
	if len(gaps) != 1 || gaps[0].Kind != GapMissing || !reflect.DeepEqual(gaps[0].ParagraphIDs, []string{"p2"}) || gaps[0].TokenCount != 4 {
		t.Fatalf("gaps = %+v", gaps)
	}
	if unfinished != (Unfinished{}) {
		t.Fatalf("unfinished = %+v", unfinished)
	}
}

func TestAnUnreadStartAndEndAreUnfinishedNeverGaps(t *testing.T) {
	report := Report{
		Paragraphs: paras("p1", 0, "p2", 0, "p3", 4, "p4", 4, "p5", 0),
		Regions:    []RegionLine{region("head", 8, "p1", "p2"), region("tail", 4, "p5")},
	}
	gaps, unfinished := ClassifyGaps(report)
	if len(gaps) != 0 {
		t.Fatalf("an unread start and end are not gaps: %+v", gaps)
	}
	if unfinished != (Unfinished{Start: 2, End: 1}) {
		t.Fatalf("unfinished = %+v", unfinished)
	}
	// Only the start, only the end.
	_, start := ClassifyGaps(Report{Paragraphs: paras("p1", 0, "p2", 4)})
	_, end := ClassifyGaps(Report{Paragraphs: paras("p1", 4, "p2", 0)})
	if start != (Unfinished{Start: 1}) || end != (Unfinished{End: 1}) {
		t.Fatalf("start = %+v, end = %+v", start, end)
	}
}

func TestNothingReadIsAllUnfinished(t *testing.T) {
	report := Report{Paragraphs: paras("p1", 0, "p2", 0, "p3", 0), Regions: []RegionLine{region("head", 12, "p1", "p2", "p3")}}
	gaps, unfinished := ClassifyGaps(report)
	if len(gaps) != 0 || unfinished != (Unfinished{Start: 3}) {
		t.Fatalf("gaps = %+v, unfinished = %+v", gaps, unfinished)
	}
	if gaps == nil {
		t.Fatal("gaps must be an empty list, never null")
	}
}

func tokenAt(i int, para, status string) TokenLine {
	return TokenLine{Index: i, ParagraphID: &para, Text: "w", Status: status}
}

func extraAfter(token int, text string) ExtraLine {
	return ExtraLine{Text: text, Tokens: len(strings.Fields(text)), AfterToken: &token}
}

func TestExtrasInsideTheReadPartAreExtraGaps(t *testing.T) {
	report := Report{
		Paragraphs: paras("p1", 4, "p2", 4),
		Tokens: []TokenLine{
			tokenAt(0, "p1", "read"), tokenAt(1, "p1", "read"), tokenAt(2, "p2", "read"), tokenAt(3, "p2", "misread"),
		},
		Extras: []ExtraLine{extraAfter(1, "um well"), extraAfter(3, "thank you")},
	}
	gaps, _ := ClassifyGaps(report)
	if len(gaps) != 1 {
		t.Fatalf("the extra after the last read word is not a pickup: %+v", gaps)
	}
	g := gaps[0]
	if g.Kind != GapExtra || g.Text == nil || *g.Text != "um well" || g.TokenCount != 2 || g.FirstWord != "um" || g.LastWord != "well" || !reflect.DeepEqual(g.ParagraphIDs, []string{"p1"}) {
		t.Fatalf("gap = %+v", g)
	}
	// Before anything was heard is outside too.
	before := Report{Paragraphs: paras("p1", 4), Tokens: []TokenLine{tokenAt(0, "p1", "read"), tokenAt(1, "p1", "read")}, Extras: []ExtraLine{{Text: "hm", Tokens: 1}}}
	if gaps, _ := ClassifyGaps(before); len(gaps) != 0 {
		t.Fatalf("gaps = %+v", gaps)
	}
}

// TestARepeatInsideTheReadPartIsAnExtraGapNamingTheWordsItRepeats: issue #2251 item 30. The gap stays an extra (the
// UI's kinds are unchanged) and carries the chapter words said again, so a reader can call it a second take.
func TestARepeatInsideTheReadPartIsAnExtraGapNamingTheWordsItRepeats(t *testing.T) {
	again := extraAfter(1, "once more w w")
	again.RepeatOf = &ExtraRepeat{Start: 0, End: 2, First: 2, Last: 4, Text: "w w"}
	report := Report{
		Paragraphs: paras("p1", 4, "p2", 4),
		Tokens:     []TokenLine{tokenAt(0, "p1", "read"), tokenAt(1, "p1", "read"), tokenAt(2, "p2", "read"), tokenAt(3, "p2", "read")},
		Extras:     []ExtraLine{again, extraAfter(2, "um well")},
	}
	gaps, _ := ClassifyGaps(report)
	if len(gaps) != 2 || gaps[0].Kind != GapExtra || gaps[0].RepeatOf == nil || *gaps[0].RepeatOf != "w w" {
		t.Fatalf("the repeat must be an extra gap naming what it repeats: %+v", gaps)
	}
	if gaps[1].RepeatOf != nil {
		t.Fatalf("an aside repeats nothing: %+v", gaps[1])
	}
}

// TestARestartIsAGapOnTheLineItRestarts: a run that says the next line's first words again sits after the line before,
// but the second take is of the next line, so the gap names that one (the Editing page shows it there).
func TestARestartIsAGapOnTheLineItRestarts(t *testing.T) {
	restart := extraAfter(1, "w w w sorry")
	restart.RepeatOf = &ExtraRepeat{Start: 2, End: 5, First: 0, Last: 3, Text: "w w w"}
	report := Report{
		Paragraphs: paras("p1", 4, "p2", 4),
		Tokens: []TokenLine{
			tokenAt(0, "p1", "read"), tokenAt(1, "p1", "read"), tokenAt(2, "p2", "read"), tokenAt(3, "p2", "read"), tokenAt(4, "p2", "read"), tokenAt(5, "p2", "read"),
		},
		Extras: []ExtraLine{restart},
	}
	gaps, _ := ClassifyGaps(report)
	if len(gaps) != 1 || !reflect.DeepEqual(gaps[0].ParagraphIDs, []string{"p2"}) || gaps[0].ID != "extra:p2:2" {
		t.Fatalf("a restart is a gap on the line it restarts: %+v", gaps)
	}
}

func TestConfidenceIsNullWithAReason(t *testing.T) {
	report := Report{
		Paragraphs: paras("p1", 4, "p2", 0, "p3", 4),
		Regions:    []RegionLine{region("skip", 4, "p2"), region("different_text", 2, "p3")},
	}
	gaps, _ := ClassifyGaps(report)
	if len(gaps) != 2 {
		t.Fatalf("gaps = %+v", gaps)
	}
	for _, g := range gaps {
		if g.Confidence != nil || g.ConfReason != ConfNoWordScores {
			t.Errorf("gap %s: confidence %v, reason %q", g.ID, g.Confidence, g.ConfReason)
		}
	}
	raw, _ := json.Marshal(gaps[0])
	if !strings.Contains(string(raw), `"confidence":null`) || !strings.Contains(string(raw), `"confReason":"no_word_scores"`) {
		t.Fatalf("wire = %s", raw)
	}
}

// The words file carries Whisper's probabilities since docs/utilities/recording-coverage.md, and they choose which passages a larger model re-checks.
// They do not score a gap: no calibrated mapping from word probabilities to a gap's confidence exists, so a gap's
// confidence stays null (ConfNoWordScores) and ClassifyGaps takes no scores. Making the words files again is what keeps a
// chapter checked before that from silently showing no doubted passage.
func TestWordsFilesAreMadeAgainOnceTheyCarryProbabilities(t *testing.T) {
	if wordsVersion != "3" {
		t.Fatalf("wordsVersion = %q: the words file carries probabilities, so the cache key must be 3", wordsVersion)
	}
}

func TestGapsAreOrderedAndStable(t *testing.T) {
	report := Report{
		Paragraphs: paras("p1", 4, "p2", 0, "p3", 4, "p4", 4),
		Regions:    []RegionLine{region("different_text", 2, "p3"), region("skip", 4, "p2")},
		Tokens: []TokenLine{
			tokenAt(0, "p1", "read"), tokenAt(1, "p2", "skip"), tokenAt(2, "p3", "different_text"), tokenAt(3, "p3", "read"), tokenAt(4, "p4", "read"),
		},
		Extras: []ExtraLine{extraAfter(0, "uh")},
	}
	first, _ := ClassifyGaps(report)
	second, _ := ClassifyGaps(report)
	if !reflect.DeepEqual(first, second) {
		t.Fatal("the same input must give the same gaps")
	}
	kinds := []GapKind{}
	ids := map[string]bool{}
	for _, g := range first {
		kinds = append(kinds, g.Kind)
		ids[g.ID] = true
	}
	if !reflect.DeepEqual(kinds, []GapKind{GapExtra, GapMissing, GapMisread}) || len(ids) != 3 {
		t.Fatalf("kinds = %v, ids = %v", kinds, ids)
	}
	if first[1].ID != "missing:p2:1" {
		t.Fatalf("id = %q, want kind, first paragraph and first token", first[1].ID)
	}
}

// Text read again after the last audio is one extra gap on the paragraph it repeats; other words there are still dropped. Only a second
// read of something further back than the last line said is marked as one Editing does not show.
func TestARetakeAfterTheLastAudioIsAGapOnTheParagraphItRepeats(t *testing.T) {
	ids := []string{"p-1", "p-2"}
	report := Report{}
	for _, id := range ids {
		report.Paragraphs = append(report.Paragraphs, ParagraphLine{ID: id, Tokens: 6, Present: 6})
	}
	for i := range 12 {
		id := ids[i/6]
		report.Tokens = append(report.Tokens, TokenLine{Index: i, ParagraphID: &id, Word: i % 6, Status: "read"})
	}
	after := 11
	for name, test := range map[string]struct {
		repeat    ExtraRepeat
		paragraph string
		further   bool
	}{
		"an earlier paragraph":      {ExtraRepeat{Start: 0, End: 6, Last: 0, Text: "alpha bravo charlie delta echo foxtrot"}, "p-1", true},
		"the last line, said again": {ExtraRepeat{Start: 6, End: 12, Last: 6, Text: "golf hotel india juliet kilo lima"}, "p-2", false},
	} {
		report.Extras = []ExtraLine{
			{Text: test.repeat.Text, Tokens: 6, AfterToken: &after, RepeatOf: &test.repeat},
			{Text: "that is all", Tokens: 3, AfterToken: &after},
		}

		gaps, _ := ClassifyGaps(report)

		var extras []GapLine
		for _, gap := range gaps {
			if gap.Kind == GapExtra {
				extras = append(extras, gap)
			}
		}
		if len(extras) != 1 || extras[0].AfterLastAudio != test.further || extras[0].RepeatOf == nil || !slices.Equal(extras[0].ParagraphIDs, []string{test.paragraph}) {
			t.Fatalf("%s: extras = %+v", name, extras)
		}
	}
}

// A retake that stops before its paragraph ends names the word it got to; a whole one names none.
func TestARetakeThatStopsHalfWayNamesTheWordItGotTo(t *testing.T) {
	id := "p-1"
	report := Report{Paragraphs: []ParagraphLine{{ID: id, Tokens: 6, Present: 6}, {ID: "p-2", Tokens: 6, Present: 6}}}
	for i := range 12 {
		paragraph := []string{id, "p-2"}[i/6]
		report.Tokens = append(report.Tokens, TokenLine{Index: i, ParagraphID: &paragraph, Word: i % 6, Status: "read"})
	}
	after := 11
	for end, want := range map[int]string{4: "rabbit-hole", 6: ""} {
		report.Extras = []ExtraLine{{Text: "x", Tokens: end, AfterToken: &after, RepeatOf: &ExtraRepeat{Start: 0, End: end, Text: "down the “rabbit-hole,”"}}}
		gaps, _ := ClassifyGaps(report)
		if len(gaps) != 1 || gaps[0].StopsAt != want {
			t.Fatalf("end %d: gaps = %+v", end, gaps)
		}
	}
}

// Several retakes of one paragraph in a row follow the same last word: each keeps its own id, so each is accepted or ignored alone.
func TestSeveralRetakesOfOneParagraphAreEachTheirOwnGap(t *testing.T) {
	id := "p-1"
	report := Report{Paragraphs: []ParagraphLine{{ID: id, Tokens: 6, Present: 6}}}
	for i := range 6 {
		report.Tokens = append(report.Tokens, TokenLine{Index: i, ParagraphID: &id, Word: i, Status: "read"})
	}
	after := 5
	again := ExtraLine{Text: "alpha bravo charlie delta echo foxtrot", Tokens: 6, AfterToken: &after, RepeatOf: &ExtraRepeat{Start: 0, End: 6, Text: "alpha bravo charlie delta echo foxtrot"}}
	report.Extras = []ExtraLine{again, again, again}

	gaps, _ := ClassifyGaps(report)

	ids := []string{}
	for _, gap := range gaps {
		ids = append(ids, gap.ID)
	}
	if !slices.Equal(ids, []string{"extra:p-1:6", "extra:p-1:6:2", "extra:p-1:6:3"}) {
		t.Fatalf("ids = %v", ids)
	}
}
