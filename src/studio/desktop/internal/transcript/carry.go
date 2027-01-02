package transcript

import (
	"math"
	"slices"
	"strings"

	"desktop/internal/compare"
	"desktop/internal/findings"
)

// rewritten carries reviews over from a comparison that wrote a flag's words another way: with quote marks, before they
// stopped being part of a word (#5200), or in a spelling since folded into another (#3779).
var rewritten = findings.Carry{Written: writtenBefore, Match: unquoted}

// writtenBefore reports whether a flag's words are not the ones a comparison writes for them now. A flag that quotes the
// author (#5214) holds the matched words beside the quote, and those are what is looked at: the quote itself is not
// folded, and reading it as old would move reviews between ordinary runs. A second take's Expected is the chapter's text
// as written, so only what was heard is looked at there.
func writtenBefore(f findings.Finding) bool {
	differs := func(text string) bool {
		return strings.Join(compare.CanonicalTokens(text), " ") != strings.TrimSuffix(text, " ...")
	}
	if f.Manuscript == nil {
		return false
	}
	script, quoted := f.Evidence[evidenceMatched].(string)
	switch {
	case f.Category == findings.CategoryDuplicateRead:
		script = ""
	case !quoted:
		script = f.Manuscript.Expected
	}
	return differs(script) || differs(f.Manuscript.Recorded)
}

// unquoted reports whether next is prior as written now: the same words without their marks or, for a marked prior, the
// part of them still flagged once a marked word beside them matches, at the same time in the same audio. An unmarked
// prior counts too: equal words are numbered, so dropping one mark renumbers the others. The paragraph is not compared:
// a mark on its own can have placed prior in the one before. apart is the time between them, a whole match before a part.
func unquoted(prior, next findings.Finding) (apart float64, ok bool) {
	a, b := prior.Manuscript, next.Manuscript
	if a == nil || b == nil || prior.TimeRange == nil || next.TimeRange == nil {
		return 0, false
	}
	apart = math.Abs(prior.TimeRange.Start - next.TimeRange.Start)
	if prior.Evidence["kind"] != next.Evidence["kind"] || prior.Source.File != next.Source.File || apart > timingToleranceSeconds {
		return 0, false
	}
	if sameWords(a.Expected, b.Expected) && sameWords(a.Recorded, b.Recorded) {
		return apart, true
	}
	return apart + partPenalty, hasMark(prior) && keptWords(a.Expected, b.Expected) && keptWords(a.Recorded, b.Recorded)
}

// partPenalty puts a whole match before a part match at the same time.
const partPenalty = 1e-3

// sameWords reports whether two snippets are the same words without their quote marks, as far as a cut one goes.
func sameWords(prior, next string) bool {
	a, b := numbered(prior), numbered(next)
	if strings.HasSuffix(prior, " ...") && len(a) < len(b) {
		b = b[:len(a)]
	}
	return slices.Equal(a, b)
}

// numbered is a snippet's words as the comparison matches them: folded, with number words merged.
func numbered(snippet string) []string {
	tokens := compare.CanonicalTokens(snippet)
	merged, _ := compare.MergeNumberWords(tokens, make([]int, len(tokens)))
	return merged
}

// hasMark reports whether a flag's words carry a quote mark, as only a comparison before #5200 wrote them.
func hasMark(f findings.Finding) bool {
	return hasEdgeQuote(f.Manuscript.Expected) || hasEdgeQuote(f.Manuscript.Recorded)
}

func hasEdgeQuote(text string) bool {
	return slices.ContainsFunc(strings.Fields(text), func(word string) bool { return strings.Trim(word, "'") != word })
}

// keptWords reports whether next's words are among prior's, side by side and without their quote marks; nothing is kept
// only of nothing. A snippet cut short (" ...") holds its first words only, and one with fewer marks holds more of them,
// so a longer one is compared as far as prior goes.
func keptWords(prior, next string) bool {
	a, b := numbered(prior), numbered(next)
	if len(a) == 0 || len(b) == 0 {
		return len(a) == len(b)
	}
	if strings.HasSuffix(prior, " ...") && len(a) < len(b) {
		b = b[:len(a)]
	}
	for i := 0; i+len(b) <= len(a); i++ {
		if slices.Equal(a[i:i+len(b)], b) {
			return true
		}
	}
	return false
}
