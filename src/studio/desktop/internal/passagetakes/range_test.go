package passagetakes

import (
	"reflect"
	"testing"

	"desktop/internal/coverage"
	"desktop/internal/dawport"
)

func rangeToken(index int, paragraph string, word int, item *int, start, end float64) coverage.TokenLine {
	line := coverage.TokenLine{Index: index, Word: word, Item: item, Status: "read"}
	if paragraph != "" {
		line.ParagraphID = &paragraph
	}
	if item != nil {
		line.Start, line.End = &start, &end
	}
	return line
}

func itemIndex(i int) *int { return &i }

// rangeView is one paragraph of four words: three heard on item 0, which sits at 10 s in the project and plays its source
// from 2 s at rate 2, the fourth on item 1. The fifth token was not heard.
func rangeView() coverage.AlignmentView {
	return coverage.AlignmentView{
		Tokens: []coverage.TokenLine{
			rangeToken(0, "p-1", 0, itemIndex(0), 4, 5),
			rangeToken(1, "p-1", 1, itemIndex(0), 5, 6),
			rangeToken(2, "p-1", 2, itemIndex(0), 6, 8),
			rangeToken(3, "p-1", 3, itemIndex(1), 1, 2),
			rangeToken(4, "p-1", 4, nil, 0, 0),
		},
		Items: []coverage.AlignmentItem{
			{Index: 0, ItemGUID: "{ITEM-1}", Live: true, TakeGUID: "{TAKE-1}", SourceStart: 2, PlayRate: 2, Position: 10, Length: 4},
			{Index: 1, ItemGUID: "{ITEM-2}", Live: true, TakeGUID: "{TAKE-2}", Position: 20, Length: 5},
		},
	}
}

// The range resolves to its item's GUID and project seconds: position + (source - source start) / rate.
func TestResolveRangeAnswersTheItemAndTheProjectSecondsFromTheStoredAlignment(t *testing.T) {
	got, refused := ResolveRange(rangeView(), "c-1", 0, 2)
	if refused != nil {
		t.Fatalf("refused %+v", *refused)
	}
	want := CutRange{
		Request: dawport.RangeRequest{ChapterID: "c-1", ItemGUID: "{ITEM-1}", Start: 11, End: 13, Words: 3},
		Words:   []Word{{"p-1", 0}, {"p-1", 1}, {"p-1", 2}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("ResolveRange = %+v, want %+v", got, want)
	}
	one, refused := ResolveRange(rangeView(), "c-1", 3, 3)
	if refused != nil || one.Request.ItemGUID != "{ITEM-2}" || one.Request.Start != 21 || one.Request.End != 22 || one.Request.Words != 1 {
		t.Fatalf("one word on a rate-1 item = %+v, %v", one, refused)
	}
}

func TestResolveRangeRefusesWhatCannotBeCut(t *testing.T) {
	gone := rangeView()
	gone.Items[0].Live = false
	moved := rangeView()
	moved.Items[0].Length = 2
	noTime := rangeView()
	noTime.Tokens[0].Start = nil
	for name, c := range map[string]struct {
		view        coverage.AlignmentView
		first, last int
		want        dawport.Result
	}{
		"backwards":         {rangeView(), 2, 1, dawport.RefusedStale(rangeNotInAlignmentSentence)},
		"past the end":      {rangeView(), 4, 5, dawport.RefusedStale(rangeNotInAlignmentSentence)},
		"negative":          {rangeView(), -1, 0, dawport.RefusedStale(rangeNotInAlignmentSentence)},
		"two items":         {rangeView(), 2, 3, dawport.Refused(rangeCrossesItemsSentence)},
		"not heard":         {rangeView(), 3, 4, dawport.Refused(rangeNotHeardSentence)},
		"no time":           {noTime, 0, 1, dawport.Refused(rangeNoTimeSentence)},
		"item gone":         {gone, 0, 1, dawport.RefusedStale(rangeItemGoneSentence)},
		"item trimmed":      {moved, 0, 2, dawport.RefusedStale(rangeItemMovedSentence)},
		"an empty view":     {coverage.AlignmentView{}, 0, 0, dawport.RefusedStale(rangeNotInAlignmentSentence)},
		"an unindexed item": {coverage.AlignmentView{Tokens: rangeView().Tokens}, 0, 0, dawport.RefusedStale(rangeItemGoneSentence)},
	} {
		t.Run(name, func(t *testing.T) {
			got, refused := ResolveRange(c.view, "c-1", c.first, c.last)
			if refused == nil || !reflect.DeepEqual(*refused, c.want) || !reflect.DeepEqual(got, CutRange{}) {
				t.Fatalf("ResolveRange = %+v, %+v; want %+v", got, refused, c.want)
			}
		})
	}
}

func TestCutRangeAllCutHoldsOnlyWhenEveryParagraphWordIsCut(t *testing.T) {
	cut := map[Word]bool{{"p-1", 0}: true, {"p-1", 1}: true}
	in := func(w Word) bool { return cut[w] }
	if !(CutRange{Words: []Word{{"p-1", 0}, {"p-1", 1}}}).AllCut(in) {
		t.Fatal("two cut words are not all cut")
	}
	for _, words := range [][]Word{nil, {{"p-1", 1}, {"p-1", 2}}} {
		if (CutRange{Words: words}).AllCut(in) {
			t.Fatalf("%v reads as all cut", words)
		}
	}
	if (CutRange{Words: []Word{{"", 0}}}).AllCut(func(Word) bool { return true }) {
		t.Fatal("a title word reads as cut")
	}
}

// saidView is rangeView with words said and not in the script: "the the" after token 0 (added words 0 and 1), "um" after
// token 2 (2), and a run across two items, which has no place (3 and 4).
func saidView() coverage.AlignmentView {
	view := rangeView()
	run := func(after int, text string, fromItem int, from float64, toItem int, to float64) coverage.ExtraLine {
		return coverage.ExtraLine{Text: text, AfterToken: &after, Start: coverage.RegionPosition{ItemIndex: fromItem, SourceTime: from},
			End: coverage.RegionPosition{ItemIndex: toItem, SourceTime: to}}
	}
	view.Extras = []coverage.ExtraLine{run(0, "the the", 0, 4, 0, 5), run(2, "um", 0, 8, 0, 9), run(2, "no sorry", 0, 9, 1, 1)}
	return view
}

// A said word is cut by the time of its own audio, alone (tokens -1, -1) or with the script words beside it.
func TestResolveRangeAnswersTheSecondsOfSaidWords(t *testing.T) {
	for name, c := range map[string]struct {
		first, last int
		said        []int
		start, end  float64
		words       int
	}{
		"one of a run alone":      {-1, -1, []int{0}, 11, 11.25, 1},
		"the whole run alone":     {-1, -1, []int{1, 0, 0}, 11, 11.5, 2},
		"before the script words": {1, 2, []int{0, 1}, 11, 13, 4},
		"after the script words":  {1, 2, []int{2}, 11.5, 13.5, 3},
		"inside the script words": {0, 2, []int{0}, 11, 13, 4},
	} {
		got, refused := ResolveRange(saidView(), "c-1", c.first, c.last, c.said...)
		if refused != nil || got.Request.Start != c.start || got.Request.End != c.end || got.Request.Words != c.words || got.Request.ItemGUID != "{ITEM-1}" {
			t.Errorf("%s = %+v, %v; want %g to %g over %d words", name, got.Request, refused, c.start, c.end, c.words)
		}
	}
}

// An item whose id another shares is refused for added words alone too.
func TestResolveRangeRefusesSaidWordsOfASharedItem(t *testing.T) {
	view := saidView()
	view.Items[0].Shared = true
	if _, refused := ResolveRange(view, "c-1", -1, -1, 0); refused == nil || !reflect.DeepEqual(*refused, dawport.Refused(rangeItemSharedSentence)) {
		t.Fatalf("refused = %+v", refused)
	}
}

func TestResolveRangeRefusesSaidWordsItCannotPlace(t *testing.T) {
	stale := dawport.RefusedStale(rangeNotInAlignmentSentence)
	apart := dawport.Refused(rangeSaidApartSentence)
	for name, c := range map[string]struct {
		first, last int
		said        []int
		want        dawport.Result
	}{
		"past the end":                 {-1, -1, []int{5}, stale},
		"below zero":                   {-1, -1, []int{-1}, stale},
		"nothing at all":               {-1, -1, nil, stale},
		"one end only":                 {-1, 0, []int{0}, stale},
		"two runs with script between": {-1, -1, []int{1, 2}, apart},
		"after the range":              {0, 1, []int{2}, apart},
		"heard words lie between":      {2, 2, []int{0}, apart},
		"an unnamed word before them":  {1, 2, []int{0}, apart},
		"an unnamed word after them":   {0, 0, []int{1}, apart},
		"a run with no place":          {-1, -1, []int{3}, dawport.Refused(rangeNoTimeSentence)},
		"another item":                 {3, 3, []int{2, 3, 4}, dawport.Refused(rangeCrossesItemsSentence)},
	} {
		if _, refused := ResolveRange(saidView(), "c-1", c.first, c.last, c.said...); refused == nil || !reflect.DeepEqual(*refused, c.want) {
			t.Errorf("%s: refused = %+v, want %+v", name, refused, c.want)
		}
	}
}

// An edit over the title is refused; a backup's window over it is not.
func TestOnlyAnEditRefusesTheChapterTitle(t *testing.T) {
	view := rangeView()
	view.Tokens[1].ParagraphID = nil
	if _, refused := ResolveRange(view, "c-1", 0, 2); refused == nil || refused.Refused != rangeInTitleSentence {
		t.Fatalf("an edit = %+v", refused)
	}
	if window, refused := ResolveWindow(view, "c-1", 0, 2); refused != nil || window.Request.Start != 11 || window.Request.End != 13 {
		t.Fatalf("a backup = %+v, %+v", window, refused)
	}
}
