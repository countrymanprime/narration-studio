// The flag corpus (#3782): what Proof flags over real readings, scored
// against the hand-labelled places where the narrator said something else than
// the manuscript. A flag that covers one is true, any other is false. The
// stage-verdict corpus is proofing/corpus_test.go; this one counts flags, so it
// sits beside Markers.
//
// PROVISIONAL (tests/fixtures/proof-flags/README.md): public-domain readings,
// labelled from two speech models rather than by ear.

package comparerun

import (
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"desktop/internal/compare"
)

// The floor: the true and false flags measured over the corpus. A change that
// does better lowers corpusFalseCeiling; one that raises it says why.
const (
	corpusPrecisionFloor = 0.142
	corpusFalseCeiling   = 180
)

// corpusSlack is how far, in seconds, a flag may sit from its label: a skip is
// placed at the next word heard.
const corpusSlack = 0.5

var proofFlags = filepath.Join("..", "..", "..", "..", "..", "tests", "fixtures", "proof-flags")

// corpusLabel is one place where the reading and the manuscript differ: Doc is
// the manuscript's words there and Heard the narrator's.
type corpusLabel struct {
	Recording string  `json:"recording"`
	At        float64 `json:"at"`
	Doc       string  `json:"doc"`
	Heard     string  `json:"heard"`
}

// corpusPlant is a difference made by changing the manuscript under a faithful
// reading: Find, which occurs once in the chapter, reads Replace instead.
type corpusPlant struct {
	corpusLabel
	Find    string `json:"find"`
	Replace string `json:"replace"`
}

type corpusLabels struct {
	Recordings []struct {
		ID      string `json:"id"`
		Chapter string `json:"chapter"`
	} `json:"recordings"`
	Deviations []corpusLabel `json:"deviations"`
	Plants     []corpusPlant `json:"planted"`
}

type corpusFlag struct {
	at, end    float64
	doc, heard string
	name       string
}

// covers reports whether the flag points at the label: at its time, showing its
// words. Quote marks at a word's edge are not part of the word.
func (f corpusFlag) covers(label corpusLabel) bool {
	return label.At >= f.at-corpusSlack && label.At <= f.end+corpusSlack &&
		hasWords(f.doc, label.Doc) && hasWords(f.heard, label.Heard)
}

func hasWords(text, want string) bool {
	words := strings.Fields(text)
	for i, word := range words {
		words[i] = strings.Trim(word, "'")
	}
	return strings.Contains(" "+strings.Join(words, " ")+" ", " "+want+" ") || want == ""
}

// corpusFlags runs the product's alignment and markers over one recording's
// words and its chapter, with plants applied to the chapter text.
func corpusFlags(t *testing.T, chapter compare.Chapter, recording string, plants []corpusPlant) []corpusFlag {
	t.Helper()
	var file struct {
		Words [][3]any `json:"words"`
	}
	readJSON(t, filepath.Join(proofFlags, "words", recording+".json"), &file)
	words, ok := parseWords(file.Words)
	if !ok || len(words) == 0 {
		t.Fatalf("%s: unreadable words", recording)
	}
	paragraphs := slices.Clone(chapter.Paragraphs)
	for _, plant := range plants {
		if plant.Recording != recording {
			continue
		}
		found := 0
		for i, paragraph := range paragraphs {
			if n := strings.Count(paragraph, plant.Find); n > 0 {
				found += n
				paragraphs[i] = strings.Replace(paragraph, plant.Find, plant.Replace, 1)
			}
		}
		if found != 1 {
			t.Fatalf("%s: planted %q occurs %d times, want 1", recording, plant.Find, found)
		}
	}
	tokenizer := compare.NewTokenizer(nil)
	units := tokenizer.BuildChapterUnits(chapter.Heading(), paragraphs)
	alignment := tokenizer.Align(units, words)
	markers, _ := Markers(alignment, units, words, MinWords)
	flags := make([]corpusFlag, 0, len(markers))
	for _, marker := range markers {
		end := marker.Time
		if marker.J2 > marker.J1 {
			end = words[alignment.IndexMap[marker.J2-1]].End
		}
		flags = append(flags, corpusFlag{at: marker.Time, end: end, doc: marker.Doc, heard: marker.Audio, name: marker.Name})
	}
	return flags
}

// TestProofFlagsOverTheCorpus reports how many Proof flags over the labelled
// readings are real, and that every real or planted difference is flagged.
func TestProofFlagsOverTheCorpus(t *testing.T) {
	var labels corpusLabels
	readJSON(t, filepath.Join(proofFlags, "labels.json"), &labels)
	chapters, err := compare.LoadManuscriptChapters(filepath.Join(proofFlags, "manuscript.json"))
	if err != nil {
		t.Fatal(err)
	}
	byID := map[string]compare.Chapter{}
	for _, chapter := range chapters {
		byID[chapter.ID] = chapter
	}

	trueFlags, falseFlags, caught := 0, 0, 0
	for _, recording := range labels.Recordings {
		chapter, ok := byID[recording.Chapter]
		if !ok {
			t.Fatalf("%s: no chapter %s", recording.ID, recording.Chapter)
		}
		deviations := slices.DeleteFunc(slices.Clone(labels.Deviations), func(l corpusLabel) bool { return l.Recording != recording.ID })
		claimed := make([]bool, len(deviations))
		for _, flag := range corpusFlags(t, chapter, recording.ID, nil) {
			real := false
			for i, deviation := range deviations {
				if !claimed[i] && flag.covers(deviation) {
					claimed[i], real = true, true
				}
			}
			if real {
				trueFlags++
			} else {
				falseFlags++
				t.Logf("false: %s %.2f %s", recording.ID, flag.at, flag.name)
			}
		}
		for i, deviation := range deviations {
			if !claimed[i] {
				t.Errorf("%s: no flag at %.2f for %q heard as %q", recording.ID, deviation.At, deviation.Doc, deviation.Heard)
			}
		}
		planted := corpusFlags(t, chapter, recording.ID, labels.Plants)
		for _, plant := range labels.Plants {
			if plant.Recording != recording.ID {
				continue
			}
			if slices.ContainsFunc(planted, func(f corpusFlag) bool { return f.covers(plant.corpusLabel) }) {
				caught++
			} else {
				t.Errorf("%s: planted %q -> %q at %.2f is not flagged", recording.ID, plant.Find, plant.Replace, plant.At)
			}
		}
	}

	precision := float64(trueFlags) / float64(max(trueFlags+falseFlags, 1))
	t.Logf("proof flags: %d true, %d false, precision %.3f; planted differences flagged %d of %d", trueFlags, falseFlags, precision, caught, len(labels.Plants))
	if precision < corpusPrecisionFloor || falseFlags > corpusFalseCeiling {
		t.Errorf("flag accuracy fell: precision %.3f (floor %.3f), %d false flags (ceiling %d)", precision, corpusPrecisionFloor, falseFlags, corpusFalseCeiling)
	}
}
