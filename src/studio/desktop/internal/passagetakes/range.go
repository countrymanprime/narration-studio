package passagetakes

import (
	"math"
	"slices"

	"desktop/internal/coverage"
	"desktop/internal/dawport"
)

// Sentences ResolveRange refuses with. The stale ones carry dawport.CodeStale.
const (
	rangeNotInAlignmentSentence = "That selection is not in this chapter's alignment any more, so nothing was changed. Reload the chapter and select the words again."
	rangeCrossesItemsSentence   = "These words cross two REAPER items. Select words from one item at a time."
	rangeNotHeardSentence       = "These words weren't heard in the recording, so there's no audio to cut. Run the check again if the chapter has changed."
	rangeNoTimeSentence         = "These words have no time in their audio to cut."
	rangeInTitleSentence        = "The chapter title’s words cannot be changed here. Leave them out of the selection, or change them in your DAW."
	rangeItemGoneSentence       = "These words' item is no longer in the REAPER project as it was checked, so nothing was changed. Run the check again to find it where it is now."
	rangeSaidApartSentence      = "Those words are not next to each other in the recording, so nothing was changed. Select them again."
	rangeItemSharedSentence     = "Two items in the project share an id, so which audio these words are in is not known, and nothing was changed. Change it in the DAW."
	rangeItemMovedSentence      = "These words' item no longer covers where they were heard (it was trimmed or moved), so nothing was changed. Run the check again."
)

// rangeSlack is how far, in seconds, a range may sit outside its item's played span and still be the item's: the saved
// project rounds positions to a few decimals.
const rangeSlack = 1e-6

// Word is one chapter word a range holds, as the edit log keys it: its paragraph and its ordinal there. A title or
// subtitle token has no paragraph.
type Word struct {
	ParagraphID string
	Ordinal     int
}

// CutRange is a token range resolved on the host: the request a RangeCutter is sent and the words it holds.
type CutRange struct {
	Request dawport.RangeRequest
	Words   []Word
}

// ResolveRange joins tokens first..last of chapterID's stored alignment, and any words said and not in the script (said,
// their places in the view's added words, counted across its extra runs), to one item and the project seconds they were
// heard at, from the alignment and the item as the saved project has it: the page sends indices only, never a GUID or a
// time (threat model row 5f). first and last are both -1 for a range of said words alone. It refuses, as a Result and
// never an error, because these are the narrator's selection: the chapter title's words, an index outside the alignment or
// a range read backwards (stale: the page's copy is out of date), words heard on two items (one item per request), a word
// nothing was heard for or with no time of its own, said words that are not beside the rest (the cut would take what lies
// between), and an item the saved project no longer has or that no longer covers the words (both stale).
func ResolveRange(view coverage.AlignmentView, chapterID string, first, last int, said ...int) (CutRange, *dawport.Result) {
	// A title or subtitle token has no paragraph, so no record of an edit to it could be kept: every edit is refused here,
	// before the DAW is asked (#4561).
	if first >= 0 && last >= first && last < len(view.Tokens) {
		for _, token := range view.Tokens[first : last+1] {
			if token.ParagraphID == nil {
				result := dawport.Refused(rangeInTitleSentence)
				return CutRange{}, &result
			}
		}
	}
	return ResolveWindow(view, chapterID, first, last, said...)
}

// ResolveWindow is ResolveRange for a backup, which keeps no word record and changes no audio, so the title may be inside it
// (an Audacity stack whose region has the title read again).
func ResolveWindow(view coverage.AlignmentView, chapterID string, first, last int, said ...int) (CutRange, *dawport.Result) {
	refuse := func(result dawport.Result) (CutRange, *dawport.Result) { return CutRange{}, &result }
	var tokens []coverage.TokenLine
	if first != -1 || last != -1 || len(said) == 0 {
		if first < 0 || last < first || last >= len(view.Tokens) {
			return refuse(dawport.RefusedStale(rangeNotInAlignmentSentence))
		}
		tokens = view.Tokens[first : last+1]
	}
	words := make([]Word, 0, len(tokens))
	itemIndex := -1
	from, to := math.Inf(1), math.Inf(-1)
	for _, token := range tokens {
		if token.Item == nil {
			return refuse(dawport.Refused(rangeNotHeardSentence))
		}
		if itemIndex >= 0 && *token.Item != itemIndex {
			return refuse(dawport.Refused(rangeCrossesItemsSentence))
		}
		itemIndex = *token.Item
		word := Word{Ordinal: token.Word}
		if token.ParagraphID != nil {
			word.ParagraphID = *token.ParagraphID
		}
		words = append(words, word)
	}
	if len(tokens) > 0 {
		start, end := tokens[0].Start, tokens[len(tokens)-1].End
		if start == nil || end == nil || !(*end > *start) {
			return refuse(dawport.Refused(rangeNoTimeSentence))
		}
		from, to = *start, *end
	}
	added, result := saidWords(view, first, last, said)
	if result != nil {
		return refuse(*result)
	}
	for _, word := range added {
		if itemIndex >= 0 && word.Item != itemIndex {
			return refuse(dawport.Refused(rangeCrossesItemsSentence))
		}
		itemIndex = word.Item
		if word.Timing == coverage.TimingUnplaced || !(word.End > word.Start) {
			return refuse(dawport.Refused(rangeNoTimeSentence))
		}
		from, to = min(from, word.Start), max(to, word.End)
	}
	item, ok := itemAt(view.Items, itemIndex)
	if !ok || item.ItemGUID == "" || !item.Live {
		return refuse(dawport.RefusedStale(rangeItemGoneSentence))
	}
	if item.Shared {
		return refuse(dawport.Refused(rangeItemSharedSentence))
	}
	rate := item.PlayRate
	if rate <= 0 {
		rate = 1
	}
	at := func(source float64) float64 { return item.Position + (source-item.SourceStart)/rate }
	from, to = at(from), at(to)
	if math.IsNaN(from) || math.IsNaN(to) || from < item.Position-rangeSlack || to > item.Position+item.Length+rangeSlack {
		return refuse(dawport.RefusedStale(rangeItemMovedSentence))
	}
	from, to = max(from, item.Position), min(to, item.Position+item.Length)
	return CutRange{
		Request: dawport.RangeRequest{ChapterID: chapterID, ItemGUID: item.ItemGUID, Start: from, End: to, Words: len(tokens) + len(added)},
		Words:   words,
	}, nil
}

// saidWords are the added words said names, each checked to sit beside the tokens first..last: after the last of them at
// the latest, and no token that was heard between it and the first. With no tokens they are one unbroken run after one token.
func saidWords(view coverage.AlignmentView, first, last int, said []int) ([]coverage.ExtraWord, *dawport.Result) {
	if len(said) == 0 {
		return nil, nil
	}
	var all []coverage.ExtraWord
	var after []int
	for _, extra := range view.WireExtras() {
		at := -1
		if extra.AfterToken != nil {
			at = *extra.AfterToken
		}
		for _, word := range extra.Words {
			all, after = append(all, word), append(after, at)
		}
	}
	sorted := slices.Compact(slices.Sorted(slices.Values(said)))
	if sorted[0] < 0 || sorted[len(sorted)-1] >= len(all) {
		result := dawport.RefusedStale(rangeNotInAlignmentSentence)
		return nil, &result
	}
	apart := dawport.Refused(rangeSaidApartSentence)
	named := map[int]bool{}
	for _, index := range sorted {
		named[index] = true
	}
	words := make([]coverage.ExtraWord, 0, len(sorted))
	for position, index := range sorted {
		if first < 0 {
			if index != sorted[0]+position || after[index] != after[sorted[0]] {
				return nil, &apart
			}
		} else {
			if after[index] > last {
				return nil, &apart
			}
			for between := after[index] + 1; between < first; between++ {
				if view.Tokens[between].Item != nil {
					return nil, &apart
				}
			}
			// An added word lying between this one and the tokens would be cut with them, so it has to be named too.
			for other := index + 1; after[index] < first && other < len(all) && after[other] < first; other++ {
				if !named[other] {
					return nil, &apart
				}
			}
			for other := index - 1; after[index] == last && other >= 0 && after[other] == last; other-- {
				if !named[other] {
					return nil, &apart
				}
			}
		}
		words = append(words, all[index])
	}
	return words, nil
}

// itemAt is the view's item with the token's item index.
func itemAt(items []coverage.AlignmentItem, index int) (coverage.AlignmentItem, bool) {
	for _, item := range items {
		if item.Index == index {
			return item, true
		}
	}
	return coverage.AlignmentItem{}, false
}

// AllCut reports whether every word of r is one cut already holds: cut answers whether a paragraph's word at an ordinal is
// in a cut the edit log keeps. A title or subtitle word is never in a cut.
func (r CutRange) AllCut(cut func(Word) bool) bool {
	if len(r.Words) == 0 {
		return false
	}
	for _, word := range r.Words {
		if word.ParagraphID == "" || !cut(word) {
			return false
		}
	}
	return true
}
