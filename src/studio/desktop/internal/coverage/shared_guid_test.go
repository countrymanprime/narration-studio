package coverage_test

import (
	"testing"

	"desktop/internal/coverage"
	"desktop/internal/passagetakes"
	"desktop/internal/tracks"
)

// #4550: two items with one GUID. The check's items are placed by GUID, so both get the first one's place, and a range of words
// heard in either is refused rather than named in the first.
func TestAWordRangeInAnItemThatSharesItsGUIDIsRefused(t *testing.T) {
	project := tracks.Project{Tracks: []tracks.Track{{Items: []tracks.Item{
		{GUID: "{A}", TakeGUID: "{T1}", Position: 0, Length: 10, PlayRate: 1},
		{GUID: "{A}", TakeGUID: "{T2}", Position: 20, Length: 10, PlayRate: 1},
		{GUID: "{B}", TakeGUID: "{T3}", Position: 40, Length: 10, PlayRate: 1},
	}}}}
	start, end, paragraph := 1.0, 2.0, "p-1"
	for item, refused := range []bool{true, true, false} {
		index := item
		view := coverage.AlignmentView{
			Items:  coverage.AlignmentItemsForTest([]coverage.ItemLine{{Index: 0, ItemGUID: "{A}"}, {Index: 1, ItemGUID: "{A}"}, {Index: 2, ItemGUID: "{B}"}}, project),
			Tokens: []coverage.TokenLine{{ParagraphID: &paragraph, Item: &index, Start: &start, End: &end}},
		}
		resolved, answer := passagetakes.ResolveRange(view, "c-0001", 0, 0)
		if (answer != nil) != refused {
			t.Errorf("a word in item %d: %+v, %+v; want refused %v", item, resolved.Request, answer, refused)
		}
	}
}
