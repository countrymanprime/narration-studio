package coverage

import (
	"fmt"
	"slices"
	"strings"
	"unicode"
)

// GapKind is what a gap in the recording is: the stretch of script
// not said (missing), words said that are not in the script (extra), other
// words said in place of the script's (misread), or a region kind this reader
// does not know yet (other, carried so a newer sidecar never loses a gap).
type GapKind string

const (
	GapMissing GapKind = "missing"
	GapExtra   GapKind = "extra"
	GapMisread GapKind = "misread"
	GapOther   GapKind = "other"
)

// ConfNoWordScores is the reason every gap's confidence is null: no score exists for the gap. The words file
// carries Whisper's word probabilities, but they only choose passages to re-check, and no calibrated
// mapping from them to a gap's confidence exists, so a number would be made up.
const ConfNoWordScores = "no_word_scores"

// gapKinds maps a sidecar region kind to a gap kind. head and tail are not
// here: an unread start or end is unfinished recording (Unfinished), not a
// pickup. A kind that is in neither place is carried as GapOther.
var gapKinds = map[string]GapKind{
	"skip":           GapMissing,
	"different_text": GapMisread,
	"short_read":     GapMisread,
}

// gapKindOf reports the gap kind of a region kind, and false for head and tail.
func gapKindOf(regionKind string) (GapKind, bool) {
	if regionKind == "head" || regionKind == "tail" {
		return "", false
	}
	if kind, known := gapKinds[regionKind]; known {
		return kind, true
	}
	return GapOther, true
}

// GapLine is one line to redo in the read part of a chapter. Confidence is a
// number or null: it is always null with a ConfReason today.
type GapLine struct {
	ID           string   `json:"id"`
	Kind         GapKind  `json:"kind"`
	ParagraphIDs []string `json:"paragraphIds"`
	TokenCount   int      `json:"tokenCount"`
	FirstWord    string   `json:"firstWord"`
	LastWord     string   `json:"lastWord"`
	Text         *string  `json:"text,omitempty"`
	RepeatOf     *string  `json:"repeatOf,omitempty"`
	// AfterLastAudio marks chapter text read again after the last audio, wherever in the chapter it stands (#5114).
	AfterLastAudio bool `json:"afterLastAudio,omitempty"`
	// StopsAt is the last word of a retake that stops before its paragraph ends.
	StopsAt string `json:"-"`
	// RepeatFirst and RepeatEnd are the chapter tokens a retake reads again: from RepeatFirst up to, not including, RepeatEnd.
	RepeatFirst int             `json:"-"`
	RepeatEnd   int             `json:"-"`
	Position    *RegionPosition `json:"position,omitempty"`
	Before      *RegionPosition `json:"before,omitempty"`
	After       *RegionPosition `json:"after,omitempty"`
	Confidence  *float64        `json:"confidence"`
	ConfReason  string          `json:"confReason"`
}

// Unfinished counts the paragraphs not read at the start and at the end of the
// chapter. They are recording still to do, not pickups. A chapter with nothing
// read has Start set to every paragraph.
type Unfinished struct {
	Start int `json:"start"`
	End   int `json:"end"`
}

// ClassifyGaps derives the gap taxonomy from a stored report: the
// regions and extra runs inside the read part, in reading order, and the
// unread start and end. The list is never nil.
func ClassifyGaps(report Report) ([]GapLine, Unfinished) {
	index := map[string]int{}
	first, last := -1, -1
	for i, paragraph := range report.Paragraphs {
		index[paragraph.ID] = i
		if paragraph.Present > 0 {
			if first < 0 {
				first = i
			}
			last = i
		}
	}
	gaps := []GapLine{}
	if first < 0 {
		return gaps, Unfinished{Start: len(report.Paragraphs)}
	}
	unfinished := Unfinished{Start: first, End: len(report.Paragraphs) - 1 - last}

	type placed struct {
		paragraph, token int
		gap              GapLine
	}
	var found []placed
	claimed := map[int]bool{}
	for ordinal, region := range report.Regions {
		kind, isGap := gapKindOf(region.Kind)
		if !isGap || !withinRead(region.ParagraphIDs, index, first, last) {
			continue
		}
		paragraph := paragraphIndex(region.ParagraphIDs, index)
		token := -ordinal - 1
		if len(region.ParagraphIDs) > 0 {
			for i, t := range report.Tokens {
				if !claimed[i] && t.Status == region.Kind && t.ParagraphID != nil && *t.ParagraphID == region.ParagraphIDs[0] {
					token = i
					for n := 0; n < region.TokenCount && i+n < len(report.Tokens); n++ {
						claimed[i+n] = true
					}
					break
				}
			}
		}
		found = append(found, placed{paragraph, token, GapLine{
			ID: gapID(kind, region.ParagraphIDs, token), Kind: kind, ParagraphIDs: nonNil(region.ParagraphIDs),
			TokenCount: region.TokenCount, FirstWord: region.FirstWord, LastWord: region.LastWord,
			Position: region.Position, Before: region.Before, After: region.After, ConfReason: ConfNoWordScores,
		}})
	}

	firstHeard, lastHeard := -1, -1
	for _, token := range report.Tokens {
		if token.ParagraphID != nil && (token.Status == "read" || token.Status == "misread") {
			if firstHeard < 0 {
				firstHeard = token.Index
			}
			lastHeard = token.Index
		}
	}
	for _, extra := range report.Extras {
		after := extra.AfterToken
		if after == nil || *after < firstHeard || *after >= len(report.Tokens) {
			continue
		}
		// A run after the last words heard is outside the chapter as read, unless it reads some of it again (#5114).
		retake := *after >= lastHeard
		if retake && (extra.RepeatOf == nil || extra.RepeatOf.End > lastHeard+1) {
			continue
		}
		// The line the gap is on: the one heard before it, or, for a restart (a run that says the words after it
		// again), the line it restarts.
		owner := *after
		if repeat := extra.RepeatOf; repeat != nil && (repeat.Start > owner || retake) && repeat.Start >= 0 && repeat.Start < len(report.Tokens) {
			owner = repeat.Start
		}
		ids := []string{}
		paragraph := first
		if id := report.Tokens[owner].ParagraphID; id != nil {
			ids = []string{*id}
			paragraph = paragraphIndex(ids, index)
		}
		// A retake of several paragraphs names each of them.
		if retake && extra.RepeatOf != nil {
			for i := extra.RepeatOf.Start; i < min(extra.RepeatOf.End, len(report.Tokens)); i++ {
				if id := report.Tokens[i].ParagraphID; id != nil && !slices.Contains(ids, *id) {
					ids = append(ids, *id)
				}
			}
		}
		// Two retakes of one paragraph follow the same last word: each is its own gap, and is answered on its own.
		id := gapID(GapExtra, ids, *after+1)
		for n := 2; slices.ContainsFunc(found, func(p placed) bool { return p.gap.ID == id }); n++ {
			id = fmt.Sprintf("%s:%d", gapID(GapExtra, ids, *after+1), n)
		}
		words := strings.Fields(extra.Text)
		line := GapLine{
			ID: id, Kind: GapExtra, ParagraphIDs: ids, TokenCount: extra.Tokens,
			Text: &extra.Text, Position: &extra.Start, Before: &extra.Start, After: &extra.End, ConfReason: ConfNoWordScores,
		}
		if len(words) > 0 {
			line.FirstWord, line.LastWord = words[0], words[len(words)-1]
		}
		if extra.RepeatOf != nil {
			line.RepeatOf = &extra.RepeatOf.Text
			// The last line said again right where it ends is an ordinary retake, which Editing shows; only one from further back is not.
			line.AfterLastAudio = retake && extra.RepeatOf.End-1 != *after
			if line.AfterLastAudio {
				line.RepeatFirst, line.RepeatEnd = extra.RepeatOf.Start, extra.RepeatOf.End
			}
			if end := extra.RepeatOf.End; line.AfterLastAudio && stopsInside(report.Tokens, end) {
				if said := strings.Fields(extra.RepeatOf.Text); len(said) > 0 {
					line.StopsAt = strings.TrimFunc(said[len(said)-1], func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsDigit(r) })
				}
			}
		}
		found = append(found, placed{paragraph, *after + 1, line})
	}

	slices.SortStableFunc(found, func(a, b placed) int {
		if a.paragraph != b.paragraph {
			return a.paragraph - b.paragraph
		}
		return a.token - b.token
	})
	for _, p := range found {
		gaps = append(gaps, p.gap)
	}
	return gaps, unfinished
}

// stopsInside reports whether a stretch that ends before token end stops before its last paragraph does.
func stopsInside(tokens []TokenLine, end int) bool {
	if end <= 0 || end >= len(tokens) {
		return false
	}
	last, next := tokens[end-1].ParagraphID, tokens[end].ParagraphID
	return last != nil && next != nil && *last == *next
}

func gapID(kind GapKind, paragraphIDs []string, token int) string {
	paragraph := ""
	if len(paragraphIDs) > 0 {
		paragraph = paragraphIDs[0]
	}
	return fmt.Sprintf("%s:%s:%d", kind, paragraph, token)
}

// paragraphIndex is the position of the first paragraph a gap names (0 when none is known).
func paragraphIndex(ids []string, index map[string]int) int {
	if len(ids) > 0 {
		return index[ids[0]]
	}
	return 0
}

// withinRead reports whether every known paragraph of a region lies between the first and last read paragraph.
func withinRead(ids []string, index map[string]int, first, last int) bool {
	for _, id := range ids {
		if i, known := index[id]; known && (i < first || i > last) {
			return false
		}
	}
	return true
}
