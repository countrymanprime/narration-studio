package main

import (
	"slices"
	"testing"

	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
)

func relatedTo(t *testing.T, bible *apply.FakeBible, from, to string) bool {
	t.Helper()
	a, _ := entryOf(t, bible, from)
	b, present := entryOf(t, bible, to)
	return present && slices.ContainsFunc(a.Relations, func(r apply.Relation) bool { return r.To == b.ID })
}

// Rejecting an entry takes the relationships to and from it; undoing that brings them back, reviewed ones included, and
// another relationship with the same label does not hide the loss (#4733).
func TestExtractionUndoOfARejectedEntryBringsItsRelationshipsBack(t *testing.T) {
	for name, reviewed := range map[string]bool{"added by the scan": false, "reviewed": true} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			meet := func(from, to string) store.Raw {
				return store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: from, To: to, Relation: "meets"}, Confidence: extractionConfidence(0.95)}
			}
			offers := []store.Raw{meet("Alice", "The Dodo"), meet("Alice", "White Rabbit"), meet("The Dodo", "Alice")}
			if _, err := host.extractionStore().Ingest(store.SourceImported, offers, store.Context{}); err != nil {
				t.Fatal(err)
			}
			if _, err := apply.New(host.extractionStore(), bible).Settle(); err != nil {
				t.Fatal(err)
			}
			if !relatedTo(t, bible, "Alice", "The Dodo") || !relatedTo(t, bible, "The Dodo", "Alice") {
				t.Fatal("the scan did not add the relationships")
			}
			if reviewed {
				all, _ := host.extractionStore().List()
				for _, s := range all {
					if s.Payload.Relation == "meets" {
						decodeDecision(t)(host.ExtractionReview(s.ID))
					}
				}
			}
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionReject(dodo.ID))
			decodeDecision(t)(host.ExtractionReopen(dodo.ID))
			if !relatedTo(t, bible, "Alice", "The Dodo") || !relatedTo(t, bible, "The Dodo", "Alice") {
				t.Fatalf("a relationship did not come back: %+v", bible.Entities)
			}
		})
	}
}

// A description a suggestion wrote into an entry that was already there goes when the suggestion is taken back (#4733).
func TestExtractionTakesBackTheDescriptionItWrote(t *testing.T) {
	for name, back := range map[string]func(*Host, string) (string, error){
		"reject": (*Host).ExtractionReject,
		"undo":   (*Host).ExtractionReopen,
	} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionAccept(dodo.ID, ptr("White Rabbit")))
			if e, _ := entryOf(t, bible, "White Rabbit"); e.Description == "" {
				t.Fatalf("the description was not written: %+v", e)
			}
			decodeDecision(t)(back(host, dodo.ID))
			if e, _ := entryOf(t, bible, "White Rabbit"); e.Description != "" {
				t.Fatalf("the description is still there: %+v", e)
			}
		})
	}
}
