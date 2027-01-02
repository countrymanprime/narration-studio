package compare

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"desktop/internal/layout"
)

// parity is tests/fixtures/compare-parity/cases.json: Python's own answers,
// which compare.py wrote before its tokenizer was deleted; the file is frozen.
// One answer is no longer Python's: a token has no apostrophes at its edges
// (#5200), which unquoted and unquotedPairs apply to the frozen ones.
type parity struct {
	Texts           []string             `json:"texts"`
	Tokenize        [][]string           `json:"tokenize"`
	TokenizeWithRaw [][2][]string        `json:"tokenizeWithRaw"`
	SplitSentences  [][]string           `json:"splitSentences"`
	RawMerge        [][2]json.RawMessage `json:"mergeNumberWords"`
	Split           [][]string           `json:"split"`
	Strip           []string             `json:"strip"`
	Chapter         struct {
		Title      string   `json:"title"`
		Paragraphs []string `json:"paragraphs"`
		Units      [][2]any `json:"units"`
		Tokens     []string `json:"tokens"`
		UnitIdx    []int    `json:"unitIdx"`
		RawWords   []string `json:"rawWords"`
	} `json:"chapter"`
	Equivalences struct {
		Text   string     `json:"text"`
		Groups [][]string `json:"groups"`
	} `json:"equivalences"`
	Lower   [][2]string `json:"lower"`
	Difflib []struct {
		A, B     string
		Autojunk bool
		Opcodes  [][5]any
		Ratio    float64
	} `json:"difflib"`
	FloatRepr [][2]any `json:"floatRepr"`
	Round3    [][2]any `json:"round3"`
	Sum       [][2]any `json:"sum"`
}

func loadParity(t *testing.T) parity {
	t.Helper()
	working, _ := os.Getwd()
	raw, err := os.ReadFile(filepath.Join(layout.FindRoot(working), "tests", "fixtures", "compare-parity", "cases.json"))
	if err != nil {
		t.Fatal(err)
	}
	var cases parity
	if err := json.Unmarshal(raw, &cases); err != nil {
		t.Fatal(err)
	}
	if len(cases.Texts) == 0 || len(cases.Difflib) == 0 {
		t.Fatal("the parity file has no cases")
	}
	return cases
}

func same(t *testing.T, what string, got, want any) {
	t.Helper()
	if !reflect.DeepEqual(got, want) {
		t.Errorf("%s:\n got %#v\nwant %#v", what, got, want)
	}
}

// unquoted is Python's tokens as this tokenizer gives them.
func unquoted(tokens []string) []string {
	out := []string{}
	for _, token := range tokens {
		// A possessive was folded after Python saw the quote: 's' stayed "'s'".
		if word := FoldToken(strings.Trim(token, "'")); word != "" {
			out = append(out, word)
		}
	}
	return out
}

// unquotedPairs is unquoted for tokenize_with_raw's tokens and their words.
func unquotedPairs(pair [2][]string) [2][]string {
	out := [2][]string{{}, {}}
	for k, token := range pair[0] {
		for _, word := range unquoted([]string{token}) {
			out[0], out[1] = append(out[0], word), append(out[1], pair[1][k])
		}
	}
	return out
}

func TestTheTokenizerSplitsAndSentencesArePythons(t *testing.T) {
	cases := loadParity(t)
	var tokenizer Tokenizer
	for k, text := range cases.Texts {
		same(t, "tokenize "+text, tokenizer.Tokenize(text), unquoted(cases.Tokenize[k]))
		tokens, raw := tokenizer.TokenizeWithRaw(text)
		same(t, "tokenize_with_raw "+text, [2][]string{tokens, raw}, unquotedPairs(cases.TokenizeWithRaw[k]))
		same(t, "split_sentences "+text, tokenizer.SplitSentences(text), cases.SplitSentences[k])
		same(t, "str.split "+text, PySplit(text), cases.Split[k])
		same(t, "str.strip "+text, PyStrip(text), cases.Strip[k])
		var wantTokens []string
		var wantIndex []int
		_ = json.Unmarshal(cases.RawMerge[k][0], &wantTokens)
		_ = json.Unmarshal(cases.RawMerge[k][1], &wantIndex)
		identity := make([]int, len(cases.Tokenize[k]))
		for n := range identity {
			identity[n] = n
		}
		merged, index := MergeNumberWords(cases.Tokenize[k], identity)
		same(t, "merge_number_words "+text, [2]any{merged, index}, [2]any{wantTokens, wantIndex})
	}
}

func TestTheChapterUnitsArePythons(t *testing.T) {
	cases := loadParity(t)
	var tokenizer Tokenizer
	units := tokenizer.BuildChapterUnits(cases.Chapter.Title, cases.Chapter.Paragraphs)
	want := make([]SentenceUnit, len(cases.Chapter.Units))
	for k, unit := range cases.Chapter.Units {
		want[k] = SentenceUnit{unit[0].(string), int(unit[1].(float64))}
	}
	same(t, "units", units.Sentences, want)
	wantTokens := unquotedPairs([2][]string{cases.Chapter.Tokens, cases.Chapter.RawWords})
	same(t, "tokens", units.Tokens, wantTokens[0])
	same(t, "unit_idx", units.UnitIdx, cases.Chapter.UnitIdx)
	same(t, "raw_words", units.RawWords, wantTokens[1])
}

func TestTheEquivalenceListAndLowercasingArePythons(t *testing.T) {
	cases := loadParity(t)
	same(t, "load_equivalence_groups", LoadEquivalenceGroups(cases.Equivalences.Text), cases.Equivalences.Groups)
	for _, pair := range cases.Lower {
		same(t, "str.lower "+pair[0], PyLower(pair[0]), pair[1])
	}
	tokenizer := NewTokenizer(LoadEquivalenceGroups(cases.Equivalences.Text))
	same(t, "a project's own canon", tokenizer.Tokenize("Alyce met alice"), []string{"alice", "met", "alice"})
	same(t, "no project list", NewTokenizer(nil), Tokenizer{})
}

func TestSequenceMatcherIsCPythons(t *testing.T) {
	for _, c := range loadParity(t).Difflib {
		m := NewSequenceMatcher([]rune(c.A), []rune(c.B), c.Autojunk)
		want := make([]Opcode, len(c.Opcodes))
		for k, op := range c.Opcodes {
			want[k] = Opcode{op[0].(string), int(op[1].(float64)), int(op[2].(float64)), int(op[3].(float64)), int(op[4].(float64))}
		}
		same(t, "opcodes "+c.A+" / "+c.B, m.Opcodes(), want)
		if m.Ratio() != c.Ratio {
			t.Errorf("ratio %q %q = %v, want %v", c.A, c.B, m.Ratio(), c.Ratio)
		}
	}
}

func TestFloatsAreWrittenRoundedAndSummedAsPythonDoes(t *testing.T) {
	cases := loadParity(t)
	for _, pair := range cases.FloatRepr {
		same(t, "repr", PyFloatRepr(pair[0].(float64)), pair[1])
	}
	for _, pair := range cases.Round3 {
		same(t, "round", PyFloatRepr(PyRound(pair[0].(float64), 3)), pair[1])
	}
	for _, pair := range cases.Sum {
		values := []float64{}
		for _, v := range pair[0].([]any) {
			values = append(values, v.(float64))
		}
		total, ok := PySum(values)
		got := "0" // Python's sum of no floats is the integer 0
		if ok {
			got = PyFloatRepr(total)
		}
		same(t, "sum", got, pair[1])
	}
}

func TestAlignDropsFillersMergesNumbersAndFusesHyphenSplits(t *testing.T) {
	var tokenizer Tokenizer
	units := tokenizer.BuildChapterUnits("Chapter 4", []string{"They carried 214 barrels and a notebook."})
	words := []Word{}
	for k, text := range strings.Fields("chapter four um they carried two hundred fourteen barrels and a note book") {
		words = append(words, Word{text, float64(k), float64(k) + 0.5})
	}
	a := tokenizer.Align(units, words)
	same(t, "doc tokens", a.DocTokens, []string{"chapter", "4", "they", "carried", "214", "barrels", "and", "a", "notebook"})
	same(t, "audio tokens", a.AudioTokens, []string{"chapter", "4", "they", "carried", "214", "barrels", "and", "a", "note", "book"})
	same(t, "index map", a.IndexMap, []int{0, 1, 3, 4, 5, 8, 9, 10, 11, 12})
	same(t, "opcodes", a.Opcodes, []Opcode{{"equal", 0, 8, 0, 8}, {"equal", 8, 9, 8, 10}})
	same(t, "unit idx", a.UnitIdx, []int{HeadingUnit, HeadingUnit, 0, 0, 0, 0, 0, 0, 0})
}

func TestANumberRunPastInt64IsSummedExactly(t *testing.T) {
	tokens := strings.Fields(strings.Repeat("billion ", 12))
	merged, _ := MergeNumberWords(tokens, make([]int, len(tokens)))
	// Python: total += (chunk or 1) * value for each, so twelve billions sum to 12e9, and "billion" after "hundred" grows the chunk.
	same(t, "twelve billions", merged, []string{"12000000000"})
	tokens = strings.Fields("nine hundred " + strings.Repeat("hundred ", 20) + "one")
	merged, _ = MergeNumberWords(tokens, make([]int, len(tokens)))
	same(t, "hundreds past int64", merged, []string{"9" + strings.Repeat("0", 41) + "1"})
}

func TestThePythonJSONWriterSortsKeysAndEscapesOnlyWhatPythonEscapes(t *testing.T) {
	value := PyObject{"b": []any{1, 2.5, nil, true}, "a": "é\"\\\n\x01\u2028<>&", "c": PyObject{}, "d": RawJSON(`{"x":1}`)}
	same(t, "compact", DumpPy(value, true), `{"a":"é\"\\\n\u0001`+"\u2028"+`<>&","b":[1,2.5,null,true],"c":{},"d":{"x":1}}`)
	same(t, "default", DumpPy([]any{1, PyObject{"k": "v"}}, false), `[1, {"k": "v"}]`)
	same(t, "indent", DumpPyIndent(PyObject{"a": []any{}, "b": []any{1, PyObject{"c": nil}}}, 1), "{\n \"a\": [],\n \"b\": [\n  1,\n  {\n   \"c\": null\n  }\n ]\n}")
}

// A single quotation mark is not part of the word beside it; an apostrophe
// inside a word is (#5200).
func TestQuoteMarksAtAWordsEdgeAreNotTheWord(t *testing.T) {
	var tokenizer Tokenizer
	for text, want := range map[string][]string{
		"‘and what is the use,’ thought Alice": {"and", "what", "is", "the", "use", "thought", "alice"},
		"‘ — ’ '' '":                           {},
		"don't, she’ll":                        {"don't", "she'll"},
		"the dogs' bones, ’tis said":           {"the", "dogs", "bones", "tis", "said"},
		"‘Alice’s!’":                           {"alices"},
	} {
		same(t, "tokenize "+text, tokenizer.Tokenize(text), want)
	}
	same(t, "a listed word with an apostrophe", NewTokenizer([][]string{{"them", "'em"}}).Tokenize("get ’em"), []string{"get", "them"})
}

// A word listed as the same as two words ("dormouse, door mouse") matches where it was heard in two; any other two words
// heard for it are still a difference (#3780).
func TestAListedWordHeardAsTwoIsTheSameAndAnotherIsNot(t *testing.T) {
	differences := func(tokenizer Tokenizer, heard string) int {
		words := []Word{}
		for k, word := range strings.Fields(heard) {
			words = append(words, Word{Text: word, Start: float64(k), End: float64(k) + 0.5})
		}
		chapter := tokenizer.BuildChapterUnits("", []string{"Then the Dormouse said nothing."})
		count := 0
		for _, op := range tokenizer.Align(chapter, words).Opcodes {
			if op.Tag != "equal" {
				count++
			}
		}
		return count
	}
	listed := NewTokenizer(LoadEquivalenceGroups("dormouse, door mouse\n"))
	for heard, want := range map[string]int{
		"then the door mouse said nothing": 0,
		"then the dormouse said nothing":   0,
		"then the doormouse said nothing":  0,
		"then the door house said nothing": 1,
		"then the mouse said nothing":      1,
		"then the door said nothing":       1,
	} {
		if got := differences(listed, heard); got != want {
			t.Errorf("%q: %d differences, want %d", heard, got, want)
		}
	}
	if differences(Tokenizer{}, "then the door mouse said nothing") != 1 {
		t.Error("with no list, the two words match")
	}
}

// A listed pair matches whatever folding its words get on the way from speech: homophones, possessives, numbers and the
// project's other pairs (#3780).
func TestAListedPairMatchesHoweverItsWordsAreFolded(t *testing.T) {
	for _, c := range []struct{ list, written, heard string }{
		{"seymour, see more", "Seymour", "see more"},
		{"forester, four ester", "forester", "four ester"},
		{"hare, hair\ndormouse, hair mouse", "dormouse", "hair mouse"},
		{"hare, hair\ndormouse, hair mouse", "hare", "hair"},
		{"dormouse's, door mouse's", "Dormouse's", "door mouse's"},
		{"dinah's, dina's", "Dinah's", "Dina's"},
		{"cee, see", "Cee", "see"},
		{"noh, no", "Noh", "no"},
	} {
		tokenizer := NewTokenizer(LoadEquivalenceGroups(c.list + "\n"))
		words := []Word{}
		for k, word := range strings.Fields("then " + c.heard + " spoke") {
			words = append(words, Word{Text: word, Start: float64(k), End: float64(k) + 0.5})
		}
		alignment := tokenizer.Align(tokenizer.BuildChapterUnits("", []string{"Then " + c.written + " spoke."}), words)
		for _, op := range alignment.Opcodes {
			if op.Tag != "equal" {
				t.Errorf("%q: %q heard as %q still differs: %v %v", c.list, c.written, c.heard, alignment.DocTokens, alignment.AudioTokens)
				break
			}
		}
		if tokenizer.Key(c.written) != tokenizer.Key(c.heard) {
			t.Errorf("%q: keys %q and %q", c.list, tokenizer.Key(c.written), tokenizer.Key(c.heard))
		}
	}
}

// The same word in British and American spelling is one word; words that only look alike are not (#3779).
func TestBritishAndAmericanSpellingsCompareAsOneWord(t *testing.T) {
	var tokenizer Tokenizer
	same(t, "spellings", tokenizer.Tokenize("Colour, centre, travelled, grey, realised, favourite"), tokenizer.Tokenize("color center traveled gray realized favorite"))
	same(t, "a possessive of a listed plural", tokenizer.Tokenize("the neighbours’ flavours"), tokenizer.Tokenize("the neighbors flavors"))
	for _, pair := range [][2]string{{"learnt", "learned"}, {"whilst", "while"}, {"mum", "mom"}, {"aeroplane", "airplane"}, {"toward", "towards"}, {"colour", "collar"}} {
		if tokenizer.Tokenize(pair[0])[0] == tokenizer.Tokenize(pair[1])[0] {
			t.Errorf("%q and %q compare as one word", pair[0], pair[1])
		}
	}
}

// Words said alike compare as one whichever the recogniser writes; words that only look alike do not (#5226).
func TestWordsSaidAlikeCompareAsOneWord(t *testing.T) {
	var tokenizer Tokenizer
	same(t, "said alike", tokenizer.Tokenize("The Gryphon’s hare’s ears, O knave, curtseying"), tokenizer.Tokenize("the griffin's hair's ears oh nave curtsying"))
	for _, pair := range [][2]string{{"lory", "lorry"}, {"collar", "color"}, {"quadrille", "quadril"}, {"dinah", "dino"}, {"wander", "wonder"}} {
		if tokenizer.Tokenize(pair[0])[0] == tokenizer.Tokenize(pair[1])[0] {
			t.Errorf("%q and %q compare as one word", pair[0], pair[1])
		}
	}
}

// A word split or joined by the recogniser is the same word, judged before each piece is folded; one word heard as
// another, or pieces that spell something else, is not (#5226).
func TestASplitOrJoinedWordIsTheSameWord(t *testing.T) {
	differs := func(written, heard string) bool {
		var tokenizer Tokenizer
		words := []Word{}
		for k, word := range strings.Fields("then " + heard + " spoke") {
			words = append(words, Word{Text: word, Start: float64(k), End: float64(k) + 0.5})
		}
		for _, op := range tokenizer.Align(tokenizer.BuildChapterUnits("", []string{"Then " + written + " spoke."}), words).Opcodes {
			if op.Tag != "equal" {
				return true
			}
		}
		return false
	}
	for _, pair := range [][2]string{
		{"harebrained", "hare brained"}, {"hare-brained", "harebrained"}, {"harebell", "hare bell"}, {"hairpin", "hare pin"},
		{"nobody", "no body"}, {"soulmates", "soul mates"}, {"o’clock", "o clock"}, {"Ma’am", "ma am"}, {"Good-bye", "goodbye"},
	} {
		if differs(pair[0], pair[1]) {
			t.Errorf("%q heard as %q is flagged", pair[0], pair[1])
		}
	}
	for _, pair := range [][2]string{{"nobody", "no buddy"}, {"o’clock", "a clock"}, {"I’m", "i am"}, {"handsome", "hand some more"}} {
		if !differs(pair[0], pair[1]) {
			t.Errorf("%q heard as %q is not flagged", pair[0], pair[1])
		}
	}
}
