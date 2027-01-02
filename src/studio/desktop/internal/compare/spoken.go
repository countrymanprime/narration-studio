// Package compare is the Go home of Transcript Compare's text logic
// (src/studio/sidecars/transcript-compare/core/compare.py and the parts of
// narration_common.spoken_forms it uses): the tokenizer, the number-word
// merge, the homophone canon, the sentence split, the chapter units and the
// word alignment the take markers and recording coverage both read. Each
// function is a faithful port: the goldens under
// src/studio/sidecars/transcript-compare/tests/fixtures/ hold it to the
// output the Python wrote, byte for byte, so Python's string rules (its
// whitespace, its lowercasing, its float repr) are reproduced, not Go's.
package compare

import (
	_ "embed"
	"math/big"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// numberWords is spoken_forms.NUMBER_WORDS.
var numberWords = map[string]int64{
	"zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9,
	"ten": 10, "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15, "sixteen": 16,
	"seventeen": 17, "eighteen": 18, "nineteen": 19, "twenty": 20, "thirty": 30, "forty": 40, "fifty": 50,
	"sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90, "hundred": 100, "thousand": 1000,
	"million": 1000000, "billion": 1000000000,
}

// IsNumberWord reports whether token is one of spoken_forms.NUMBER_WORDS.
func IsNumberWord(token string) bool {
	_, ok := numberWords[token]
	return ok
}

// fillerWords is spoken_forms.FILLER_WORDS: dropped from a transcript before
// it is aligned.
var fillerWords = map[string]bool{"uh": true, "um": true, "umm": true, "uhh": true, "erm": true, "hmm": true, "mhm": true, "huh": true}

// IsFiller reports whether token is a filler word the alignment drops.
func IsFiller(token string) bool { return fillerWords[token] }

// homophonesCSV is the homophone groups, once spoken_forms.HOMOPHONE_GROUPS:
// the Python copy is gone, so this is the only list.
//
//go:embed homophones.csv
var homophonesCSV string

var homophoneCanon = BuildCanon(LoadEquivalenceGroups(homophonesCSV))

// EquivalenceWords is the words of one line of an equivalences file as the file holds them: the comment is cut, the line split
// at its commas and each word stripped, as LoadEquivalenceGroups reads it before lowercasing.
func EquivalenceWords(line string) []string {
	line, _, _ = strings.Cut(line, "#")
	var words []string
	for _, word := range strings.Split(line, ",") {
		if word = PyStrip(word); word != "" {
			words = append(words, word)
		}
	}
	return words
}

// LoadEquivalenceGroups is compare.py's load_equivalence_groups over text
// already read: one comma-separated group per line, '#' starts a comment,
// words are stripped and lowercased as Python does, and a group of fewer than
// two words is skipped.
func LoadEquivalenceGroups(text string) [][]string {
	text = strings.ReplaceAll(text, "\r\n", "\n")
	text = strings.ReplaceAll(text, "\r", "\n") // Python's universal newlines
	var groups [][]string
	for _, line := range strings.Split(text, "\n") {
		var words []string
		for _, word := range EquivalenceWords(line) {
			words = append(words, PyLower(word))
		}
		if len(words) >= 2 {
			groups = append(groups, words)
		}
	}
	return groups
}

// BuildCanon is spoken_forms.build_canon: every word of every group mapped to
// the group's first member; a word in several groups takes the last group's,
// as the Python dict comprehension does. A word's edge apostrophes are dropped,
// as RawTokens drops them. It builds the built-in canon; a project's list is
// keyed as heard words are folded (NewTokenizer).
func BuildCanon(groups [][]string) map[string]string {
	canon := map[string]string{}
	for _, group := range groups {
		for _, word := range group {
			canon[strings.Trim(word, "'")] = strings.Trim(group[0], "'")
		}
	}
	return canon
}

// quoteFold is spoken_forms.QUOTE_NORMALIZE_TABLE: typographic single quotes
// become the ASCII apostrophe (so "Sentinel’s" stays one token) and
// typographic double quotes ASCII ones (which the token pattern drops).
var quoteFold = map[rune]rune{
	'‘': '\'', '’': '\'', '‛': '\'', 'ʼ': '\'', '`': '\'', '´': '\'',
	'“': '"', '”': '"', '„': '"', '‟': '"',
}

// isTokenRune is spoken_forms.TOKEN_RE's class, [A-Za-z0-9']: ASCII only, so
// after the quote fold every other rune separates tokens.
func isTokenRune(r rune) bool {
	return r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '\''
}

// RawTokens is spoken_forms.TOKEN_RE.findall over the text with quotes
// folded: the runs of [A-Za-z0-9'], as written, without the apostrophes at a
// run's edges. Those are mostly single quotation marks, which are not spoken, so
// a run of nothing else is no token (#5200).
func RawTokens(text string) []string {
	out := []string{}
	var token []byte
	keep := func() {
		if word := strings.Trim(string(token), "'"); word != "" {
			out = append(out, word)
		}
		token = token[:0]
	}
	for _, r := range text {
		if folded, ok := quoteFold[r]; ok {
			r = folded
		}
		if isTokenRune(r) {
			token = utf8.AppendRune(token, r)
			continue
		}
		keep()
	}
	keep()
	return out
}

// TokenSpans is where each of RawTokens' runs stands in word, as byte offsets, the run widened over the letters and
// digits beside it that the tokens leave out (the é of "café"). It is how a flag quotes the part of a word it matched.
func TokenSpans(word string) [][2]int {
	var spans [][2]int
	start, end := -1, 0
	keep := func() {
		if start < 0 {
			return
		}
		from, to := start, end
		for from > 0 {
			r, size := utf8.DecodeLastRuneInString(word[:from])
			if isTokenRune(r) || !unicode.IsLetter(r) && !unicode.IsDigit(r) {
				break
			}
			from -= size
		}
		for to < len(word) {
			r, size := utf8.DecodeRuneInString(word[to:])
			if isTokenRune(r) || !unicode.IsLetter(r) && !unicode.IsDigit(r) {
				break
			}
			to += size
		}
		spans = append(spans, [2]int{from, to})
		start = -1
	}
	for i, r := range word {
		folded := r
		if f, ok := quoteFold[r]; ok {
			folded = f
		}
		switch {
		case !isTokenRune(folded):
			keep()
		case folded != '\'': // an apostrophe at a run's edge is not part of it
			if start < 0 {
				start = i
			}
			end = i + utf8.RuneLen(r)
		}
	}
	keep()
	return spans
}

// FoldToken is canonical_tokens' folding of one lowercased token: the
// homophone canon, then a trailing possessive 's into a plain -s.
func FoldToken(token string) string {
	if canon, ok := homophoneCanon[token]; ok {
		token = canon
	}
	if strings.HasSuffix(token, "'s") && len(token) > 2 {
		token = token[:len(token)-2] + "s"
	}
	return token
}

// CanonicalTokens is spoken_forms.canonical_tokens: lowercase tokens with
// quotes folded, everything outside [A-Za-z0-9'] a separator, homophones
// canonicalized and a trailing possessive 's folded into a plain -s.
func CanonicalTokens(text string) []string {
	tokens := RawTokens(text)
	for k, token := range tokens {
		tokens[k] = FoldToken(strings.ToLower(token)) // ASCII only: Go and Python agree
	}
	return tokens
}

// SpokenKey is spoken_forms.spoken_key: one string for how text is said, its
// canonical tokens with numbers merged, joined with no separator and no
// apostrophe, so "daisy chain" and "daisy-chain", "twenty three" and "23", or
// "there" and "their" give the same key.
func SpokenKey(text string) string {
	tokens := CanonicalTokens(text)
	identity := make([]int, len(tokens))
	merged, _ := MergeNumberWords(tokens, identity)
	return strings.ReplaceAll(strings.Join(merged, ""), "'", "")
}

// MergeNumberWords is spoken_forms.merge_number_words: each run of
// spelled-out cardinal numbers collapses into one digit token ("twenty three"
// to "23", "one hundred and five" to "105"); an "and" continues a run only
// when another number word follows it. indexMap, parallel to tokens, is
// carried through: each output token points at its first input token's
// entry. Python's integers are unbounded, so a run past int64 ("billion"
// said a dozen times) is summed with math/big.
func MergeNumberWords(tokens []string, indexMap []int) ([]string, []int) {
	outTokens := make([]string, 0, len(tokens))
	outIndex := make([]int, 0, len(tokens))
	for i := 0; i < len(tokens); {
		if !IsNumberWord(tokens[i]) {
			outTokens = append(outTokens, tokens[i])
			outIndex = append(outIndex, indexMap[i])
			i++
			continue
		}
		start := i
		var sum numberSum
		j := i
		for j < len(tokens) {
			if value, ok := numberWords[tokens[j]]; ok {
				sum.add(value)
				j++
				continue
			}
			if tokens[j] == "and" && j+1 < len(tokens) && IsNumberWord(tokens[j+1]) {
				j++
				continue
			}
			break
		}
		outTokens = append(outTokens, sum.String())
		outIndex = append(outIndex, indexMap[start])
		i = j
	}
	return outTokens, outIndex
}

// numberSum is merge_number_words' (total, chunk) pair, in int64 until a step
// would overflow and in math/big from then on.
type numberSum struct {
	total, chunk int64
	big          *[2]big.Int // total, chunk once past int64
}

func (s *numberSum) add(value int64) {
	if s.big == nil && !s.fits(value) {
		s.big = &[2]big.Int{}
		s.big[0].SetInt64(s.total)
		s.big[1].SetInt64(s.chunk)
	}
	if s.big != nil {
		total, chunk := &s.big[0], &s.big[1]
		orOne := chunk
		if chunk.Sign() == 0 {
			orOne = big.NewInt(1)
		}
		switch {
		case value == 100:
			chunk.Mul(orOne, big.NewInt(100))
		case value >= 1000:
			total.Add(total, new(big.Int).Mul(orOne, big.NewInt(value)))
			chunk.SetInt64(0)
		default:
			chunk.Add(chunk, big.NewInt(value))
		}
		return
	}
	orOne := s.chunk
	if orOne == 0 {
		orOne = 1
	}
	switch {
	case value == 100:
		s.chunk = orOne * 100
	case value >= 1000:
		s.total += orOne * value
		s.chunk = 0
	default:
		s.chunk += value
	}
}

// fits reports whether the next step keeps total and chunk under 2^61, so
// that total+chunk cannot overflow int64.
func (s *numberSum) fits(value int64) bool {
	const limit = int64(1) << 61
	orOne := s.chunk
	if orOne == 0 {
		orOne = 1
	}
	switch {
	case value == 100:
		return orOne < limit/100 && s.total < limit
	case value >= 1000:
		return orOne < limit/value && s.total < limit-orOne*value
	default:
		return s.chunk < limit-value && s.total < limit
	}
}

func (s *numberSum) String() string {
	if s.big != nil {
		return new(big.Int).Add(&s.big[0], &s.big[1]).String()
	}
	return strconv.FormatInt(s.total+s.chunk, 10)
}
