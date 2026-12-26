package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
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
			if _, err := host.GuideEdit("e-a", map[string]string{"canonical_name": "Renamed"}); err != nil {
				t.Fatal(err)
			}
			decodeDecision(t)(host.ExtractionAccept(added.Added[0].ID, ptr(c.edit)))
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
			entry, _ := json.Marshal(written.Entities)
			if len(written.Entities) != 2 || written.Entities[0]["canonical_name"] != "Renamed" ||
				!strings.Contains(string(entry), c.edit) || strings.Contains(string(entry), c.old) {
				t.Fatalf("entries = %s", entry)
			}
		})
	}
}
