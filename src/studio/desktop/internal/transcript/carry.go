package transcript

import (
	"math"
	"slices"
	"strings"

	"desktop/internal/compare"
	"desktop/internal/findings"
)

// unquoted reports whether next is prior as a comparison made before quote marks stopped being part of a word would have
// written it (#5200): prior's words carry a mark, and next's are those words without it, or the part of them still
// flagged once a marked word beside them matches, at the same time in the same audio. The narrator's review of prior is
// then next's. The paragraph is not compared: a mark on its own can have placed prior in the one before.
func unquoted(prior, next findings.Finding) bool {
	a, b := prior.Manuscript, next.Manuscript
	if a == nil || b == nil || prior.TimeRange == nil || next.TimeRange == nil {
		return false
	}
	if prior.Evidence["kind"] != next.Evidence["kind"] || prior.Source.File != next.Source.File ||
		math.Abs(prior.TimeRange.Start-next.TimeRange.Start) > timingToleranceSeconds {
		return false
	}
	marked := hasEdgeQuote(a.Expected) || hasEdgeQuote(a.Recorded)
	return marked && keptWords(a.Expected, b.Expected) && keptWords(a.Recorded, b.Recorded)
}

func hasEdgeQuote(text string) bool {
	return slices.ContainsFunc(strings.Fields(text), func(word string) bool { return strings.Trim(word, "'") != word })
}

// keptWords reports whether next's words are among prior's, side by side and without their quote marks; nothing is kept
// only of nothing. A snippet cut short (" ...") holds its first words only, and one with fewer marks holds more of them,
// so a longer one is compared as far as prior goes.
func keptWords(prior, next string) bool {
	a, b := compare.CanonicalTokens(prior), compare.CanonicalTokens(next)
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
