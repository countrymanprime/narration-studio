package manuscript

import (
	"path/filepath"
	"slices"
	"testing"

	"desktop/internal/brand"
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
	folder := brand.ProjectFolder + "/"
	want := map[string]string{
		"ManuscriptGuide":                    "the Story Bible",
		"TranscriptCompare":                  "comparison results, vocabulary hints, words treated as the same",
		".narration-last-comparison.json":    "comparison results",
		folder + "manuscript-notes.json":     "notes",
		folder + "bookmarks.json":            "bookmarks",
		folder + "marks.json":                "marks",
		folder + "script-prep.json":          "script prep",
		folder + "script-prep.v1.json":       "script prep",
		folder + "pickups/pickup-list.json":  "the pickup list",
		folder + "stage-decisions.json":      "statuses",
		folder + "editing":                   "editing records (source choice)",
		folder + "editing/accepted.json":     "editing records",
		folder + "editing/cuts.json":         "editing records",
		folder + "editing/wordfx.json":       "editing records",
		folder + "editing/stacks.json":       "editing records",
		folder + "editing/replacements.json": "editing records",
		folder + "analysis/coverage":         "recording checks",
		folder + "analysis/ledger":           "recording checks",
		folder + "analysis/cache":            "recording checks",
		folder + "coverage/gap-reviews.json": "recording checks",
		folder + "findings":                  "Proof findings",
		folder + "characters":                "voice references",
		folder + "proofing":                  "which rendered file each chapter uses",
		folder + "chapter-track-map.json":    "the links to chapter tracks",
		folder + "chapter-sync.json":         "the links to chapter tracks: derived from them",
		folder + "preview-pin.json":          "not said: the pinned preview is derived",
		folder + "passagemap.json":           "not said: derived",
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
	folder := brand.ProjectFolder + "/"
	want := map[string]string{
		folder + "voice-samples":                 "your voice samples",
		folder + "user-dictionary.json":          "your dictionary",
		folder + "user-dictionary.json.previous": "your dictionary",
		folder + "prep/markup.json":              "marks",
		folder + "manuscript":                    "the manuscript",
	}
	got := map[string]bool{}
	for _, path := range slices.Concat(clearOnlyGroups(project)...) {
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
