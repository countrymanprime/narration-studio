package main

import (
	"slices"
	"strings"
	"testing"

	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
)

// namedIDs gives an entry the id its name makes, as the real Story Bible does, so one deleted and made again has the same id.
type namedIDs struct{ *apply.FakeBible }

func (b namedIDs) Create(name, category string, aliases []string, description string) (string, error) {
	id, err := b.FakeBible.Create(name, category, aliases, description)
	if err != nil {
		return "", err
	}
	named := strings.ReplaceAll(strings.ToLower(name), " ", "-")
	b.Entities[slices.IndexFunc(b.Entities, func(e apply.Entry) bool { return e.ID == id })].ID = named
	return named, nil
}

func relatedTo(t *testing.T, bible *apply.FakeBible, from, to string) bool {
	t.Helper()
	a, _ := entryOf(t, bible, from)
	b, present := entryOf(t, bible, to)
	return present && slices.ContainsFunc(a.Relations, func(r apply.Relation) bool { return r.To == b.ID })
}

// Rejecting an entry takes the relationships to and from it; undoing that brings them back, reviewed ones included, and
// another relationship with the same label does not hide the loss (#4733).
func TestExtractionUndoOfARejectedEntryBringsItsRelationshipsBack(t *testing.T) {
	for name, how := range map[string]struct {
		confidence       float64
		reviewed, byHand bool
	}{"added by the scan": {confidence: 0.95}, "reviewed": {confidence: 0.95, reviewed: true}, "accepted below the threshold": {confidence: 0.5, byHand: true}} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			host.extractionBible = namedIDs{bible}
			meet := func(from, to string) store.Raw {
				return store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: from, To: to, Relation: "meets"}, Confidence: extractionConfidence(how.confidence)}
			}
			offers := []store.Raw{meet("Alice", "The Dodo"), meet("Alice", "White Rabbit"), meet("The Dodo", "Alice")}
			if _, err := host.extractionStore().Ingest(store.SourceImported, offers, store.Context{}); err != nil {
				t.Fatal(err)
			}
			if _, err := apply.New(host.extractionStore(), namedIDs{bible}).Settle(); err != nil {
				t.Fatal(err)
			}
			all, _ := host.extractionStore().List()
			for _, s := range all {
				switch {
				case s.Payload.Relation != "meets":
				case how.reviewed:
					decodeDecision(t)(host.ExtractionReview(s.ID))
				case how.byHand:
					decodeDecision(t)(host.ExtractionAccept(s.ID, nil))
				}
			}
			if !relatedTo(t, bible, "Alice", "The Dodo") || !relatedTo(t, bible, "The Dodo", "Alice") {
				t.Fatal("the relationships were not added")
			}
			statuses := func() []extraction.Status {
				all, _ := host.extractionStore().List()
				var out []extraction.Status
				for _, s := range all {
					if s.Payload.Relation == "meets" {
						out = append(out, s.Status)
					}
				}
				return out
			}
			before := statuses()
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionReject(dodo.ID))
			decodeDecision(t)(host.ExtractionReopen(dodo.ID))
			if !relatedTo(t, bible, "Alice", "The Dodo") || !relatedTo(t, bible, "The Dodo", "Alice") {
				t.Fatalf("a relationship did not come back: %+v", bible.Entities)
			}
			if after := statuses(); !slices.Equal(after, before) {
				t.Fatalf("statuses = %v, were %v", after, before)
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

// Merging the entry a relationship points at moves the relationship; the suggestion follows it and stays as it was.
func TestExtractionMergeKeepsARelationshipSuggestionApplied(t *testing.T) {
	host, bible := extractionHost(t)
	offer := store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "The Dodo", Relation: "meets"}, Confidence: extractionConfidence(0.95)}
	if _, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{offer}, store.Context{}); err != nil {
		t.Fatal(err)
	}
	applier := apply.New(host.extractionStore(), bible)
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	// As a merge of The Dodo into the White Rabbit leaves the Story Bible.
	dodo, _ := entryOf(t, bible, "The Dodo")
	for i := range bible.Entities {
		switch e := &bible.Entities[i]; e.Name {
		case "Alice":
			e.Relations = []apply.Relation{{To: "white-rabbit", Label: "meets"}}
		case "White Rabbit":
			e.Aliases = append(e.Aliases, "The Dodo")
		}
	}
	bible.Entities = slices.DeleteFunc(bible.Entities, func(e apply.Entry) bool { return e.ID == dodo.ID })
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	all, _ := host.extractionStore().List()
	i := slices.IndexFunc(all, func(s store.Suggestion) bool { return s.Payload.Relation == "meets" })
	if got := all[i]; got.Status != extraction.StatusAcceptedAuto || got.Applied == nil || got.Applied.ToID != "white-rabbit" {
		t.Fatalf("after the merge = %+v %+v", got, got.Applied)
	}
}

// Save and accept deletes the scan's entry and makes it again, under the same id: its relationships survive, and one the
// narrator removed by hand stays removed.
func TestExtractionAcceptWithAnEditKeepsTheEntrysRelationships(t *testing.T) {
	for name, edit := range map[string]string{"the same text": "The Dodo", "another case": "the Dodo"} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			host.extractionBible = namedIDs{bible}
			meet := func(from, to, label string) store.Raw {
				return store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: from, To: to, Relation: label}, Confidence: extractionConfidence(0.95)}
			}
			if _, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{meet("Alice", "The Dodo", "meets"), meet("Alice", "The Dodo", "likes")}, store.Context{}); err != nil {
				t.Fatal(err)
			}
			if _, err := apply.New(host.extractionStore(), namedIDs{bible}).Settle(); err != nil {
				t.Fatal(err)
			}
			labels := func() []string {
				alice, _ := entryOf(t, bible, "Alice")
				var out []string
				for _, r := range alice.Relations {
					out = append(out, r.Label)
				}
				return out
			}
			if got := labels(); len(got) != 2 {
				t.Fatalf("added = %v", got)
			}
			// Once round, so that the entry's id is the one its name makes, as it is from the start in the real Story Bible.
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionAccept(dodo.ID, ptr(edit)))
			decodeDecision(t)(host.ExtractionReopen(dodo.ID))
			if got := labels(); len(got) != 2 {
				t.Fatalf("after once round = %v", got)
			}
			// The narrator removes one by hand.
			for i := range bible.Entities {
				if bible.Entities[i].Name == "Alice" {
					bible.Entities[i].Relations = slices.DeleteFunc(bible.Entities[i].Relations, func(r apply.Relation) bool { return r.Label == "likes" })
				}
			}
			decodeDecision(t)(host.ExtractionAccept(dodo.ID, ptr(edit)))
			if got := labels(); !slices.Equal(got, []string{"meets"}) {
				t.Fatalf("after the accept = %v", got)
			}
			decodeDecision(t)(host.ExtractionReopen(dodo.ID))
			if got := labels(); !slices.Equal(got, []string{"meets"}) {
				t.Fatalf("after the undo = %v", got)
			}
		})
	}
}
