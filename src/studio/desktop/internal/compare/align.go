package compare

import "strings"

// Word is one transcript word and its start and end, in seconds.
type Word struct {
	Text       string
	Start, End float64
}

// Alignment is the alignment diff_and_build_markers computes and returns
// beside its markers: the opcodes over the chapter's merged tokens (DocTokens)
// and the transcript's filtered, merged tokens (AudioTokens). UnitIdx is each
// doc token's sentence unit (HeadingUnit for the heading), IndexMap each audio
// token's transcript word, ChapterIndexMap each doc token's original chapter
// token, and ChapterRawWords each original chapter token's word.
type Alignment struct {
	Opcodes         []Opcode
	DocTokens       []string
	AudioTokens     []string
	UnitIdx         []int
	IndexMap        []int
	ChapterIndexMap []int
	ChapterRawWords []string
}

// Align is the alignment half of compare.py's diff_and_build_markers: the
// transcript's tokens without fillers, both sides' number words merged, and
// SequenceMatcher's opcodes (autojunk off) with the hyphen-split fuse.
func (t Tokenizer) Align(chapter ChapterUnits, transcript []Word) Alignment {
	filtered, indexMap, heard := []string{}, []int{}, []string{}
	for i, word := range transcript {
		raw := RawTokens(word.Text)
		for k, token := range t.Tokenize(word.Text) {
			if IsFiller(token) {
				continue
			}
			filtered, heard = append(filtered, token), append(heard, raw[k])
			indexMap = append(indexMap, i)
		}
	}
	identity := make([]int, len(chapter.Tokens))
	for k := range identity {
		identity[k] = k
	}
	doc, chapterIndexMap := MergeNumberWords(chapter.Tokens, identity)
	positions := make([]int, len(filtered))
	for k := range positions {
		positions[k] = k
	}
	filtered, positions = MergeNumberWords(filtered, positions)
	words := indexMap
	indexMap = make([]int, len(positions))
	for k, position := range positions {
		indexMap[k] = words[position]
	}
	unitIdx := make([]int, len(chapterIndexMap))
	for k, original := range chapterIndexMap {
		if original < len(chapter.UnitIdx) {
			unitIdx[k] = chapter.UnitIdx[original]
		}
	}
	opcodes := t.FuseSplits(NewSequenceMatcher(doc, filtered, false).Opcodes(), doc, filtered)
	fuseUnfolded(opcodes, unfolded(chapter), heard, chapterIndexMap, positions)
	return Alignment{
		Opcodes: opcodes, DocTokens: doc, AudioTokens: filtered, UnitIdx: unitIdx,
		IndexMap: indexMap, ChapterIndexMap: chapterIndexMap, ChapterRawWords: chapter.RawWords,
	}
}

// FuseSplits is compare.py's _fuse_hyphen_split_opcodes: a replace whose one
// side, joined with no separator, is the other side's one token
// ("superpowered" against "super-powered") is equal. So is one where the
// joined words are listed as the same as that token in the project's
// equivalences ("door mouse" for "dormouse", #3780).
func (t Tokenizer) FuseSplits(opcodes []Opcode, doc, audio []string) []Opcode {
	fixed := make([]Opcode, 0, len(opcodes))
	for _, op := range opcodes {
		if op.Tag == "replace" {
			docWords, audioWords := doc[op.I1:op.I2], audio[op.J1:op.J2]
			if len(docWords) == 1 && len(audioWords) > 1 && docWords[0] == t.Canon(strings.Join(audioWords, "")) ||
				len(audioWords) == 1 && len(docWords) > 1 && audioWords[0] == t.Canon(strings.Join(docWords, "")) {
				op.Tag = "equal"
			}
		}
		fixed = append(fixed, op)
	}
	return fixed
}

// unfolded is each of the chapter's tokens as written, before any folding: the run of its word it was made from.
func unfolded(chapter ChapterUnits) []string {
	out := make([]string, len(chapter.Tokens))
	var runs []string
	run := 0
	for k := range out {
		// A word's tokens stand side by side, one for each of its runs, so a word said twice starts again at the first.
		if k == 0 || chapter.RawWords[k] != chapter.RawWords[k-1] || run+1 >= len(runs) {
			runs, run = RawTokens(chapter.RawWords[k]), 0
		} else {
			run++
		}
		if run < len(runs) {
			out[k] = runs[run]
		}
	}
	return out
}

// fuseUnfolded makes equal each replace that is only a word split or joined, judged on the words as written and heard:
// folding each half on its own can keep them apart ("no body" for "nobody" reads "knowbody"), and an apostrophe can
// ("o clock" for "o'clock") (#5226). The sides must differ in their number of words, so one word heard as another is
// never forgiven here. written and heard are the unfolded words before numbers were merged, and docAt and heardAt say
// where each merged token starts among them.
func fuseUnfolded(opcodes []Opcode, written, heard []string, docAt, heardAt []int) {
	span := func(words []string, at []int, from, to int) []string {
		end := len(words)
		if to < len(at) {
			end = at[to]
		}
		return words[at[from]:end]
	}
	letters := func(words []string) string {
		return strings.ToLower(strings.ReplaceAll(strings.Join(words, ""), "'", ""))
	}
	for i, op := range opcodes {
		if op.Tag != "replace" {
			continue
		}
		doc, audio := span(written, docAt, op.I1, op.I2), span(heard, heardAt, op.J1, op.J2)
		if len(doc) != len(audio) && (len(doc) == 1 || len(audio) == 1) && letters(doc) == letters(audio) {
			opcodes[i].Tag = "equal"
		}
	}
}
