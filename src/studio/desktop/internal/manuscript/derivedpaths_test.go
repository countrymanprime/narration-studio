package manuscript

import (
	"path/filepath"
	"testing"
)

// The narrator is told what a replace clears in one sentence (the UI's REPLACE_CLEARS, #4929). A path added to derivedPaths, or taken
// out, fails here until the sentence has been read against it and this list follows.
func TestDerivedPathsAreAllAnnounced(t *testing.T) {
	project := t.TempDir()
	got := map[string]bool{}
	for _, path := range derivedPaths(project) {
		relative, err := filepath.Rel(project, path)
		if err != nil {
			t.Fatal(err)
		}
		got[filepath.ToSlash(relative)] = true
	}
	want := map[string]string{
		"ManuscriptGuide":                            "the Story Bible",
		"TranscriptCompare":                          "comparison results, vocabulary hints, words treated as the same",
		".narration-last-comparison.json":            "comparison results",
		"narration-studio/manuscript-notes.json":     "notes",
		"narration-studio/bookmarks.json":            "bookmarks",
		"narration-studio/marks.json":                "marks",
		"narration-studio/script-prep.json":          "script prep",
		"narration-studio/script-prep.v1.json":       "script prep",
		"narration-studio/pickups/pickup-list.json":  "the pickup list",
		"narration-studio/stage-decisions.json":      "statuses",
		"narration-studio/editing":                   "editing records (source choice)",
		"narration-studio/editing/accepted.json":     "editing records",
		"narration-studio/editing/cuts.json":         "editing records",
		"narration-studio/editing/wordfx.json":       "editing records",
		"narration-studio/editing/stacks.json":       "editing records",
		"narration-studio/editing/replacements.json": "editing records",
		"narration-studio/analysis/coverage":         "recording checks",
		"narration-studio/analysis/ledger":           "recording checks",
		"narration-studio/analysis/cache":            "recording checks",
		"narration-studio/coverage/gap-reviews.json": "recording checks",
		"narration-studio/findings":                  "Proof findings",
		"narration-studio/characters":                "voice references",
		"narration-studio/proofing":                  "which rendered file each chapter uses",
		"narration-studio/chapter-track-map.json":    "the links to chapter tracks",
		"narration-studio/chapter-sync.json":         "the links to chapter tracks: derived from them",
		"narration-studio/preview-pin.json":          "not said: the pinned preview is derived",
		"narration-studio/passagemap.json":           "not said: derived",
	}
	for path, said := range want {
		if !got[path] {
			t.Errorf("%s (%s) is no longer cleared: check the sentence and this list", path, said)
		}
	}
	for path := range got {
		if _, listed := want[path]; !listed {
			t.Errorf("%s is cleared by a replace: say it in REPLACE_CLEARS if the sentence does not cover it, then list it here", path)
		}
	}
}

func TestClearOnlyPathsAreAllAnnounced(t *testing.T) {
	project := t.TempDir()
	want := map[string]string{
		"narration-studio/voice-samples":                 "your voice samples",
		"narration-studio/user-dictionary.json":          "your dictionary",
		"narration-studio/user-dictionary.json.previous": "your dictionary",
		"narration-studio/prep/markup.json":              "marks",
		"narration-studio/manuscript":                    "the manuscript",
	}
	got := map[string]bool{}
	for _, path := range clearOnlyPaths(project) {
		relative, err := filepath.Rel(project, path)
		if err != nil {
			t.Fatal(err)
		}
		got[filepath.ToSlash(relative)] = true
	}
	for path, said := range want {
		if !got[path] {
			t.Errorf("%s (%s) is no longer cleared: check the sentence and this list", path, said)
		}
	}
	for path := range got {
		if _, listed := want[path]; !listed {
			t.Errorf("%s is removed by Clear: say it in CLEAR_DATA_SAYS if the sentence does not cover it, then list it here", path)
		}
	}
}
