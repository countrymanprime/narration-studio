package main

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"desktop/internal/brand"
	editingpkg "desktop/internal/editing"
)

// perfEditingEnv turns TestPrintTheEditingCost on, over the book NARRATION_PERF_BOOK names; perfEditingScanEnv is how many of
// its chapters, from the first, are moved to the editing stage and checked (all of them when unset).
const (
	perfEditingEnv     = "NARRATION_PERF_EDITING"
	perfEditingScanEnv = "NARRATION_PERF_EDITING_SCAN"
)

// TestPrintTheEditingCost times what the Editing scans cost on a copy of a seeded book: each chapter's first Editing check,
// the check of the first chapter again (every item answered from the evidence cache), and StageRecommendations, whose
// editing signals run for the chapters in the editing stage. Seed the book with audio=N, so each take has audio to check.
// scripts/dev/host-read-bench.mjs editing runs it.
func TestPrintTheEditingCost(t *testing.T) {
	book := os.Getenv(perfBookDirEnv)
	if book == "" || os.Getenv(perfEditingEnv) == "" {
		t.Skipf("set %s to a seeded book and %s=1 to time its Editing checks", perfBookDirEnv, perfEditingEnv)
	}
	dir := copyPerfBook(t, book)
	host := freshPerfHost(t, dir)
	chapters, err := host.services().manuscript.ChaptersUnmeasured()
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, chapter := range chapters {
		if credits, _ := chapter["isCredits"].(bool); !credits {
			id, _ := chapter["id"].(string)
			ids = append(ids, id)
		}
	}
	if asked := os.Getenv(perfEditingScanEnv); asked != "" {
		count, err := strconv.Atoi(asked)
		if err != nil || count < 1 || count > len(ids) {
			t.Fatalf("%s is a number of chapters from 1 to %d", perfEditingScanEnv, len(ids))
		}
		ids = ids[:count]
	}

	check := func(chapterID string) (time.Duration, editingpkg.State) {
		started := time.Now()
		answer, err := host.EditingStart("perf-book", chapterID, chapterID)
		if err != nil || !strings.Contains(answer, `"status":"started"`) {
			t.Fatalf("the check of %s did not start: %s %v", chapterID, answer, err)
		}
		host.services().editing.Wait()
		return time.Since(started), host.services().editing.State()
	}
	var all, first, last time.Duration
	items := 0
	for i, id := range ids {
		if _, err := host.ManuscriptSetChapterStatus(id, "editing"); err != nil {
			t.Fatal(err)
		}
		elapsed, state := check(id)
		if state.Failed > 0 || state.Decoded != state.ItemsTotal {
			t.Fatalf("the first check of %s: %+v (seed the book with audio=N)", id, state)
		}
		all, items = all+elapsed, state.ItemsTotal
		if i == 0 {
			first = elapsed
		}
		last = elapsed
	}

	median := func(times []time.Duration) time.Duration { slices.Sort(times); return times[len(times)/2] }
	var again []time.Duration
	for range 3 {
		elapsed, state := check(ids[0])
		if state.CacheHits != state.ItemsTotal {
			t.Fatalf("a repeat check decoded: %+v", state)
		}
		again = append(again, elapsed)
	}
	reader := freshPerfHost(t, dir)
	read := perfRead{"StageRecommendations", (*Host).StageRecommendations}
	cold := costOf(t, reader, read)
	var warm []time.Duration
	for range 3 {
		warm = append(warm, costOf(t, reader, read).elapsed)
	}
	records, _ := filepath.Glob(filepath.Join(dir, brand.ProjectFolder, "analysis", "ledger", "*.json"))

	fmt.Printf("\nEditing checks on %s: %d chapters checked, %d takes each, %d ledger records\n\n", book, len(ids), items, len(records))
	fmt.Println("| What | ms |")
	fmt.Println("| --- | --- |")
	fmt.Printf("| First check of the first chapter | %.0f |\n", ms(first))
	fmt.Printf("| First check of the last chapter | %.0f |\n", ms(last))
	fmt.Printf("| First checks of all of them | %.0f |\n", ms(all))
	fmt.Printf("| Check of the first chapter again, median of 3 | %.0f |\n", ms(median(again)))
	fmt.Printf("| `StageRecommendations`, first call | %.1f |\n", ms(cold.elapsed))
	fmt.Printf("| `StageRecommendations`, warm median of 3 | %.1f |\n\n", ms(median(warm)))
}

// copyPerfBook copies a seeded book into a folder of the test's own, so a measurement that writes leaves the book as it was.
// Media is linked, not copied: its recordings are sparse files a copy would write out in full, and nothing here writes to it.
func copyPerfBook(t *testing.T, book string) string {
	t.Helper()
	dir := t.TempDir()
	entries, err := os.ReadDir(book)
	if err != nil {
		t.Fatal(err)
	}
	source, err := filepath.Abs(book)
	if err != nil {
		t.Fatal(err)
	}
	for _, entry := range entries {
		from, to := filepath.Join(source, entry.Name()), filepath.Join(dir, entry.Name())
		switch {
		case entry.Name() == "Media":
			err = os.Symlink(from, to)
		case entry.IsDir():
			err = os.CopyFS(to, os.DirFS(from))
		default:
			var content []byte
			if content, err = os.ReadFile(from); err == nil {
				err = os.WriteFile(to, content, 0o600)
			}
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	return dir
}
