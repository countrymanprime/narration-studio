package main

import (
	"os"
	"slices"
	"strings"
	"testing"

	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
)

// A relationship is taken back from the entry it was added to, whatever that entry is called by then (#4738).
func TestExtractionTakesARelationshipBackFromARenamedEntry(t *testing.T) {
	// The scan adds "Alice meets The Dodo"; the narrator then renames The Dodo.
	renamed := func(t *testing.T, confidence float64) (*Host, *apply.FakeBible, string) {
		host, bible := extractionHost(t)
		offer := store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "The Dodo", Relation: "meets"}, Confidence: extractionConfidence(confidence)}
		if _, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{offer}, store.Context{}); err != nil {
			t.Fatal(err)
		}
		if _, err := apply.New(host.extractionStore(), bible).Settle(); err != nil {
			t.Fatal(err)
		}
		all, _ := host.extractionStore().List()
		i := slices.IndexFunc(all, func(s store.Suggestion) bool { return s.Payload.Relation == "meets" })
		if confidence < 0.75 {
			decodeDecision(t)(host.ExtractionAccept(all[i].ID, nil))
		}
		for j := range bible.Entities {
			if bible.Entities[j].Name == "The Dodo" {
				bible.Entities[j].Name = "Raphus"
			}
		}
		return host, bible, all[i].ID
	}
	meets := func(t *testing.T, bible *apply.FakeBible) int {
		alice, _ := entryOf(t, bible, "Alice")
		return len(alice.Relations)
	}

	t.Run("reject", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		decodeDecision(t)(host.ExtractionReject(id))
		if meets(t, bible) != 0 {
			t.Fatal("the relationship stayed")
		}
	})
	t.Run("undo of an accept", func(t *testing.T) {
		host, bible, id := renamed(t, 0.5)
		decodeDecision(t)(host.ExtractionReopen(id))
		if meets(t, bible) != 0 {
			t.Fatal("the relationship stayed")
		}
	})
	t.Run("undo of an import", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		if _, err := apply.New(host.extractionStore(), bible).Withdraw([]string{id}); err != nil {
			t.Fatal(err)
		}
		if meets(t, bible) != 0 {
			t.Fatal("the relationship stayed")
		}
	})
	t.Run("another entry with the old name is left alone", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		bible.Entities = append(bible.Entities, apply.Entry{ID: "other", Name: "The Dodo", Category: "Character"})
		for j := range bible.Entities {
			if bible.Entities[j].Name == "Alice" {
				bible.Entities[j].Relations = append(bible.Entities[j].Relations, apply.Relation{To: "other", Label: "meets"})
			}
		}
		decodeDecision(t)(host.ExtractionReject(id))
		alice, _ := entryOf(t, bible, "Alice")
		if len(alice.Relations) != 1 || alice.Relations[0].To != "other" {
			t.Fatalf("relations = %+v", alice.Relations)
		}
	})
	t.Run("locked, named as it is now", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		for j := range bible.Entities {
			if bible.Entities[j].Name == "Raphus" {
				bible.Entities[j].Locked = true
			}
		}
		if _, err := host.ExtractionReject(id); err == nil || !strings.Contains(err.Error(), "Raphus") {
			t.Fatalf("reject = %v", err)
		}
		if meets(t, bible) != 1 {
			t.Fatal("a refused reject changed the entry")
		}
	})
	t.Run("a file from before toId goes by the name", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		for j := range bible.Entities {
			if bible.Entities[j].Name == "Raphus" {
				bible.Entities[j].Name = "The Dodo"
			}
		}
		path := store.File(host.services().config.projectFolder)
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(strings.ReplaceAll(string(raw), `"toId":`, `"unknownToThisApp":`)), 0o600); err != nil {
			t.Fatal(err)
		}
		decodeDecision(t)(host.ExtractionReject(id))
		if meets(t, bible) != 0 {
			t.Fatal("the relationship stayed")
		}
	})
	t.Run("an edit is added to the renamed entry, and its undo keeps it there", func(t *testing.T) {
		host, bible, id := renamed(t, 0.95)
		decodeDecision(t)(host.ExtractionAccept(id, ptr("greets")))
		alice, _ := entryOf(t, bible, "Alice")
		raphus, _ := entryOf(t, bible, "Raphus")
		if len(alice.Relations) != 1 || alice.Relations[0] != (apply.Relation{To: raphus.ID, Label: "greets"}) {
			t.Fatalf("after the edit = %+v", alice.Relations)
		}
		decodeDecision(t)(host.ExtractionReopen(id))
		alice, _ = entryOf(t, bible, "Alice")
		if len(alice.Relations) != 1 || alice.Relations[0] != (apply.Relation{To: raphus.ID, Label: "meets"}) {
			t.Fatalf("after the undo = %+v", alice.Relations)
		}
	})
	t.Run("another name of the entry stays as suggested", func(t *testing.T) {
		host, bible := extractionHost(t)
		for j := range bible.Entities {
			if bible.Entities[j].Name == "White Rabbit" {
				bible.Entities[j].Aliases = []string{"Bunny"}
			}
		}
		offer := store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "Bunny", Relation: "knows"}, Confidence: extractionConfidence(0.95)}
		if _, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{offer}, store.Context{}); err != nil {
			t.Fatal(err)
		}
		if _, err := apply.New(host.extractionStore(), bible).Settle(); err != nil {
			t.Fatal(err)
		}
		all, _ := host.extractionStore().List()
		i := slices.IndexFunc(all, func(s store.Suggestion) bool { return s.Payload.To == "Bunny" })
		decodeDecision(t)(host.ExtractionAccept(all[i].ID, ptr("greets")))
		if back := decodeDecision(t)(host.ExtractionReopen(all[i].ID)); back.Suggestion.Payload.To != "Bunny" {
			t.Fatalf("after the undo = %+v", back.Suggestion.Payload)
		}
	})
}
