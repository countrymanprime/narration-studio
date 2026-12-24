package guide

import (
	"context"
	"fmt"
	"slices"
	"testing"

	"desktop/internal/extraction/apply"
)

// A scan used to start one pronunciation process and read the whole manuscript for every entry it added, which on a long book
// was minutes with nothing to see (#3660).
func TestPreparedExtractionBibleAsksInBatchesAndReadsTheManuscriptOnce(t *testing.T) {
	s := book(t, "", "Name000 met Name001 on the quay.")
	var lookups []int
	s.pronunciationLookup = func(words []string) ([]map[string]any, error) {
		lookups = append(lookups, len(words))
		values := make([]map[string]any, len(words))
		for i, word := range words {
			values[i] = map[string]any{"ipa": word, "source": "g2p"}
		}
		return values, nil
	}
	reads, open := 0, s.searchManuscript
	s.searchManuscript = func(path string) (occurrenceSearch, error) {
		reads++
		return open(path)
	}
	writeBible(t, s, []any{}, []any{})

	names := make([]string, 120)
	for i := range names {
		names[i] = fmt.Sprintf("Name%03d", i)
	}
	bible := s.ExtractionBible()
	var progress []int
	if err := bible.(apply.Preparer).Prepare(context.Background(), names, func(done, _ int) { progress = append(progress, done) }); err != nil {
		t.Fatal(err)
	}
	for _, name := range names {
		if _, err := bible.Create(name, "Character", nil, ""); err != nil {
			t.Fatal(err)
		}
	}
	id := entityIDs(t, s)[0]
	if err := bible.SetAliases(id, []string{"Unprepared"}); err != nil {
		t.Fatal(err)
	}
	if want := []int{50, 50, 20, 1}; !slices.Equal(lookups, want) {
		t.Fatalf("lookups of %v names, want %v", lookups, want)
	}
	if want := []int{0, 50, 100}; !slices.Equal(progress, want) {
		t.Fatalf("progress %v", progress)
	}
	if reads != 1 {
		t.Fatalf("the manuscript was read %d times", reads)
	}
	entries, err := s.Entities()
	if err != nil || len(entries) != 120 {
		t.Fatalf("%d entries, %v", len(entries), err)
	}
	for _, entry := range entries {
		name, _ := entry["canonical_name"].(string)
		if said, _ := entry["pronunciation"].(map[string]any); said["ipa"] != name {
			t.Fatalf("%s is said %v", name, said["ipa"])
		}
	}
}

func TestPrepareStopsWithItsContext(t *testing.T) {
	s := book(t, "", "Text.")
	ctx, cancel := context.WithCancel(context.Background())
	calls := 0
	s.pronunciationLookup = func(words []string) ([]map[string]any, error) {
		calls++
		cancel()
		return make([]map[string]any, len(words)), nil
	}
	names := make([]string, 60)
	for i := range names {
		names[i] = fmt.Sprintf("Name%03d", i)
	}
	if err := s.ExtractionBible().(apply.Preparer).Prepare(ctx, names, nil); err == nil || calls != 1 {
		t.Fatalf("err %v after %d lookups", err, calls)
	}
}
