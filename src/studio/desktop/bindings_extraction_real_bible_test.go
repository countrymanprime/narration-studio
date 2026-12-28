package main

import (
	"encoding/json"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
	"desktop/internal/guide"
)

// Save and accept after a rename, on the real Story Bible and through the app's own edit (#4753).
func TestExtractionEditAfterARenameOnTheRealStoryBible(t *testing.T) {
	property := store.Payload{Kind: extraction.KindProperty, Entry: "Alice", Key: "Age", Value: "Seven"}
	relationship := store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "White Rabbit", Relation: "meets"}
	for name, c := range map[string]struct {
		payload    store.Payload
		confidence float64
		old, edit  string
	}{
		"a property, added":         {property, 0.95, "Seven", "Eight"},
		"a property, undecided":     {property, 0.5, "Seven", "Eight"},
		"a relationship, added":     {relationship, 0.95, "meets", "greets"},
		"a relationship, undecided": {relationship, 0.5, "meets", "greets"},
	} {
		t.Run(name, func(t *testing.T) {
			project := t.TempDir()
			path := filepath.Join(project, "ManuscriptGuide", "manuscript_guide.json")
			document := `{"entities":[{"id":"e-a","canonical_name":"Alice","category":"Character","aliases":[]},` +
				`{"id":"e-w","canonical_name":"White Rabbit","category":"Character","aliases":[]}],` +
				`"types":[{"name":"Character","colour":"green","speaks":true}]}`
			if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(path, []byte(document), 0o600); err != nil {
				t.Fatal(err)
			}
			host := &Host{guide: guide.New(project, "", "", nil, nil)}
			host.config.projectFolder = project
			offer := store.Raw{Payload: c.payload,
				Confidence: extractionConfidence(c.confidence), Quotes: extractionQuote("p-000002", "Alice thought it rather rude")}
			added, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{offer}, store.Context{Paragraphs: extractionParagraphs})
			if err != nil || len(added.Added) != 1 {
				t.Fatalf("ingest = %+v, %v", added, err)
			}
			if _, err := apply.New(host.extractionStore(), host.extractionBibleOf()).Settle(); err != nil {
				t.Fatal(err)
			}
			// An added one is on the entry before the rename; an undecided one is not.
			if entries := readEntries(t, path); holds(entries["e-a"], c.old) != (c.confidence > 0.9) {
				t.Fatalf("before the rename = %v", entries["e-a"])
			}
			if _, err := host.GuideEdit("e-a", map[string]string{"canonical_name": "Renamed"}); err != nil {
				t.Fatal(err)
			}
			decodeDecision(t)(host.ExtractionAccept(added.Added[0].ID, ptr(c.edit)))
			entries := readEntries(t, path)
			alice := entries["e-a"]
			if len(entries) != 2 || alice["canonical_name"] != "Renamed" || holds(alice, c.old) || !holds(alice, c.edit) {
				t.Fatalf("the renamed entry = %v", alice)
			}
			if rabbit := entries["e-w"]; holds(rabbit, c.edit) || holds(rabbit, c.old) {
				t.Fatalf("the other entry got it: %v", rabbit)
			}
		})
	}
}

func readEntries(t *testing.T, path string) map[string]map[string]any {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var written struct {
		Entities []map[string]any `json:"entities"`
	}
	if err := json.Unmarshal(raw, &written); err != nil {
		t.Fatal(err)
	}
	entries := map[string]map[string]any{}
	for _, e := range written.Entities {
		entries[e["id"].(string)] = e
	}
	return entries
}

// holds reports whether the entry has the property "Age" with this value, or a relationship to the White Rabbit with this label.
func holds(entry map[string]any, text string) bool {
	for field, want := range map[string]map[string]string{"properties": {"key": "Age", "value": text}, "relationships": {"id": "e-w", "label": text}} {
		list, _ := entry[field].([]any)
		for _, raw := range list {
			item, _ := raw.(map[string]any)
			if !slices.ContainsFunc(slices.Collect(maps.Keys(want)), func(k string) bool { return item[k] != want[k] }) {
				return true
			}
		}
	}
	return false
}
