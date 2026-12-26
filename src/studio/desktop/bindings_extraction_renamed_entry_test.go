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

// renamedCase is one suggestion about Alice (or to her), accepted or not, after which an entry is renamed.
type renamedCase struct {
	payload store.Payload
	// rename is the entry renamed after the scan.
	rename string
	edit   string
	// held says what the Story Bible has of the suggestion, under whatever names its entries have now.
	held func(t *testing.T, bible *apply.FakeBible, text string) bool
}

func renamedCases() map[string]renamedCase {
	has := func(bible *apply.FakeBible, id string, ok func(apply.Entry) bool) bool {
		return slices.ContainsFunc(bible.Entities, func(e apply.Entry) bool { return e.ID == id && ok(e) })
	}
	related := func(from, to string) func(*testing.T, *apply.FakeBible, string) bool {
		return func(_ *testing.T, b *apply.FakeBible, label string) bool {
			return has(b, from, func(e apply.Entry) bool {
				return slices.ContainsFunc(e.Relations, func(r apply.Relation) bool { return r.To == to && r.Label == label })
			})
		}
	}
	meets := store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "White Rabbit", Relation: "meets"}
	return map[string]renamedCase{
		"a relationship, its own entry renamed":   {payload: meets, rename: "e-a", edit: "greets", held: related("e-a", "e-w")},
		"a relationship, the other entry renamed": {payload: meets, rename: "e-w", edit: "greets", held: related("e-a", "e-w")},
		"a name": {payload: store.Payload{Kind: extraction.KindAlias, Entry: "Alice", Alias: "Al"}, rename: "e-a", edit: "Ally",
			held: func(_ *testing.T, b *apply.FakeBible, text string) bool {
				return has(b, "e-a", func(e apply.Entry) bool { return slices.Contains(e.Aliases, text) })
			}},
		"a property": {payload: store.Payload{Kind: extraction.KindProperty, Entry: "Alice", Key: "Age", Value: "Seven"}, rename: "e-a", edit: "Eight",
			held: func(_ *testing.T, b *apply.FakeBible, text string) bool {
				return has(b, "e-a", func(e apply.Entry) bool {
					return slices.Contains(e.Properties, apply.Property{Key: "Age", Value: text})
				})
			}},
		"a claim": {payload: store.Payload{Kind: extraction.KindClaim, Entry: "Alice", Claim: extraction.ClaimTalk, Text: "Politely"}, rename: "e-a", edit: "Curtly",
			held: func(_ *testing.T, b *apply.FakeBible, text string) bool {
				return has(b, "e-a", func(e apply.Entry) bool {
					return slices.Contains(e.Properties, apply.Property{Key: "Says", Value: text})
				})
			}},
	}
}

// scanned adds the case's suggestion at the confidence given, then renames its entry.
func (c renamedCase) scanned(t *testing.T, confidence float64) (*Host, *apply.FakeBible, string) {
	t.Helper()
	host, bible := extractionHost(t)
	// An id that no name matches, as an entry's is once it has been renamed.
	for i := range bible.Entities {
		if id := map[string]string{"alice": "e-a", "white-rabbit": "e-w"}[bible.Entities[i].ID]; id != "" {
			bible.Entities[i].ID = id
		}
	}
	raw := store.Raw{Payload: c.payload, Confidence: extractionConfidence(confidence), Quotes: extractionQuote("p-000002", "Alice thought it rather rude")}
	added, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{raw}, store.Context{Paragraphs: extractionParagraphs})
	if err != nil || len(added.Added) != 1 {
		t.Fatalf("ingest = %+v %v", added, err)
	}
	if _, err := apply.New(host.extractionStore(), bible).Settle(); err != nil {
		t.Fatal(err)
	}
	for i := range bible.Entities {
		if bible.Entities[i].ID == c.rename {
			bible.Entities[i].Name = "Renamed"
		}
	}
	return host, bible, added.Added[0].ID
}

func (c renamedCase) text() string {
	switch c.payload.Kind {
	case extraction.KindRelationship:
		return c.payload.Relation
	case extraction.KindAlias:
		return c.payload.Alias
	case extraction.KindProperty:
		return c.payload.Value
	}
	return c.payload.Text
}

// Undo of a reject puts back what the reject took, on the same entries, whatever they are called now (#4752).
func TestExtractionUndoOfARejectAfterARename(t *testing.T) {
	for name, c := range renamedCases() {
		t.Run(name, func(t *testing.T) {
			host, bible, id := c.scanned(t, 0.95)
			decodeDecision(t)(host.ExtractionReject(id))
			if c.held(t, bible, c.text()) {
				t.Fatal("the reject left it")
			}
			decodeDecision(t)(host.ExtractionReopen(id))
			if !c.held(t, bible, c.text()) {
				t.Fatalf("the undo did not put it back: %+v", bible.Entities)
			}
		})
	}
}

// Save and accept after a rename writes the edit to the same entry (#4753).
func TestExtractionEditAfterARename(t *testing.T) {
	for name, c := range renamedCases() {
		for state, confidence := range map[string]float64{"added": 0.95, "undecided": 0.5} {
			t.Run(name+", "+state, func(t *testing.T) {
				host, bible, id := c.scanned(t, confidence)
				// Another entry takes the old name, and must not get the edit.
				bible.Entities = append(bible.Entities, apply.Entry{ID: "other", Name: map[string]string{"e-a": "Alice", "e-w": "White Rabbit"}[c.rename], Category: "Character"})
				decodeDecision(t)(host.ExtractionAccept(id, ptr(c.edit)))
				if !c.held(t, bible, c.edit) || c.held(t, bible, c.text()) {
					t.Fatalf("after the edit: %+v", bible.Entities)
				}
				other := bible.Entities[len(bible.Entities)-1]
				if len(other.Aliases)+len(other.Properties)+len(other.Relations) != 0 {
					t.Fatalf("the entry that took the old name got it: %+v", other)
				}
			})
		}
	}
}

// An edit the Story Bible refuses changes nothing in it.
func TestExtractionARefusedEditChangesNothing(t *testing.T) {
	cases := renamedCases()
	for name, refusal := range map[string]struct {
		c    renamedCase
		edit string
		also func(*apply.FakeBible)
	}{
		"a name another entry has": {c: cases["a name"], edit: "White Rabbit"},
		"a name with a semicolon":  {c: cases["a name"], edit: "Ally; Allie"},
		"a locked entry": {c: cases["a relationship, the other entry renamed"], edit: "greets", also: func(b *apply.FakeBible) {
			for i := range b.Entities {
				if b.Entities[i].ID == "e-w" {
					b.Entities[i].Locked = true
				}
			}
		}},
	} {
		t.Run(name, func(t *testing.T) {
			host, bible, id := refusal.c.scanned(t, 0.95)
			if refusal.also != nil {
				refusal.also(bible)
			}
			before, _ := bible.Entries()
			if _, err := host.ExtractionAccept(id, ptr(refusal.edit)); err == nil {
				t.Fatal("the edit was not refused")
			}
			after, _ := bible.Entries()
			if !jsonEqual(t, after, before) {
				t.Fatalf("changed:\n %+v\nwas %+v", after, before)
			}
		})
	}
}

// A speaker edit undone leaves the suggestion naming who it named, and a refused or repeated edit keeps the line's speaker.
func TestExtractionSpeakerEditAndUndo(t *testing.T) {
	host, bible := extractionHost(t)
	speaker := func() store.Suggestion {
		all, _ := host.extractionStore().List()
		return all[slices.IndexFunc(all, func(s store.Suggestion) bool { return s.Kind == extraction.KindSpeaker })]
	}
	who := func() string {
		return bible.CueList[slices.IndexFunc(bible.CueList, func(c apply.Cue) bool { return c.ID == speaker().Applied.PhraseKey })].SpeakerID
	}
	id := speaker().ID
	decodeDecision(t)(host.ExtractionAccept(id, ptr("The Dodo")))
	decodeDecision(t)(host.ExtractionReopen(id))
	decodeDecision(t)(host.ExtractionAccept(id, nil))
	if who() != "white-rabbit" {
		t.Fatalf("speaker = %q", who())
	}
	// Changing an added speaker writes the new one over the old.
	decodeDecision(t)(host.ExtractionAccept(id, ptr("The Dodo")))
	if who() == "white-rabbit" || who() == "" {
		t.Fatalf("after the edit = %q", who())
	}
}

// A merge followed by an unmerge leaves a waiting relationship on the entry it named.
func TestExtractionMergeAndUnmergeKeepsTheEnds(t *testing.T) {
	host, bible := extractionHost(t)
	offer := store.Raw{Payload: store.Payload{Kind: extraction.KindRelationship, Entry: "Alice", To: "The Dodo", Relation: "meets"}, Confidence: extractionConfidence(0.5)}
	added, err := host.extractionStore().Ingest(store.SourceImported, []store.Raw{offer}, store.Context{})
	if err != nil {
		t.Fatal(err)
	}
	applier := apply.New(host.extractionStore(), bible)
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	original := slices.Clone(bible.Entities)
	dodo, _ := entryOf(t, bible, "The Dodo")
	bible.Entities = slices.DeleteFunc(slices.Clone(bible.Entities), func(e apply.Entry) bool { return e.ID == dodo.ID })
	bible.Entities = append(bible.Entities, apply.Entry{ID: "survivor", Name: "Survivor", Category: "Character", Aliases: []string{"The Dodo"}})
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	bible.Entities = original
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	decodeDecision(t)(host.ExtractionAccept(added.Added[0].ID, nil))
	alice, _ := entryOf(t, bible, "Alice")
	if len(alice.Relations) != 1 || alice.Relations[0].To != dodo.ID {
		t.Fatalf("relations = %+v", alice.Relations)
	}
}

// A relationship lost with its target comes back to the entries it was on, though its own entry was renamed since and another
// took the old name; and a record from before the suggestion kept ids of its own is as good.
func TestExtractionALostRelationshipReturnsAfterARename(t *testing.T) {
	for name, strip := range map[string]bool{"kept ids": false, "ids only on what was applied": true} {
		t.Run(name, func(t *testing.T) {
			c := renamedCases()["a relationship, its own entry renamed"]
			c.payload.To = "The Dodo"
			host, bible, id := c.scanned(t, 0.95)
			host.extractionBible = namedIDs{bible}
			if strip {
				path := store.File(host.services().config.projectFolder)
				raw, err := os.ReadFile(path)
				if err != nil {
					t.Fatal(err)
				}
				raw = []byte(strings.NewReplacer(`"fromId":`, `"unknownFrom":`, "\n      \"toId\":", "\n      \"unknownTo\":").Replace(string(raw)))
				if err := os.WriteFile(path, raw, 0o600); err != nil {
					t.Fatal(err)
				}
			}
			bible.Entities = append(bible.Entities, apply.Entry{ID: "other", Name: "Alice", Category: "Character"})
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionReject(dodo.ID))
			decodeDecision(t)(host.ExtractionReopen(dodo.ID))
			to, _ := entryOf(t, bible, "The Dodo")
			from, _ := entryOf(t, bible, "Renamed")
			other, _ := entryOf(t, bible, "Alice")
			if len(other.Relations) != 0 || !slices.ContainsFunc(from.Relations, func(r apply.Relation) bool { return r.To == to.ID }) {
				t.Fatalf("%s: from %+v, other %+v", id, from.Relations, other.Relations)
			}
		})
	}
}

// strictNames takes two names for one as the real Story Bible does: punctuation and spaces aside.
type strictNames struct{ *apply.FakeBible }

func (strictNames) SameName(a, b string) bool {
	plain := strings.NewReplacer(" ", "", ".", "")
	return strings.EqualFold(plain.Replace(a), plain.Replace(b))
}

// An entry renamed to a name another one holds, give or take a full stop, is refused before the old one is deleted (#4753).
func TestExtractionARefusedEntryNameKeepsTheEntry(t *testing.T) {
	host, bible := extractionHost(t)
	strict := strictNames{bible}
	bible.Same = strict.SameName
	host.extractionBible = strict
	offer := store.Raw{Payload: store.Payload{Kind: extraction.KindEntry, Name: "Al", Type: "Character"}, Confidence: extractionConfidence(0.95)}
	added, err := host.extractionStore().Ingest(store.SourceRules, []store.Raw{offer}, store.Context{})
	if err != nil || len(added.Added) != 1 {
		t.Fatalf("ingest = %+v, %v", added, err)
	}
	if _, err := apply.New(host.extractionStore(), strict).Settle(); err != nil {
		t.Fatal(err)
	}
	before, _ := bible.Entries()
	if _, err := host.ExtractionAccept(added.Added[0].ID, ptr("White  Rabbit.")); err == nil {
		t.Fatal("the edit was not refused")
	}
	if after, _ := bible.Entries(); !jsonEqual(t, after, before) {
		t.Fatalf("changed:\n %+v\nwas %+v", after, before)
	}
}
