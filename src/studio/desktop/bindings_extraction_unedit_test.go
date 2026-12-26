package main

import (
	"os"
	"slices"
	"strings"
	"testing"

	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
)

// Undo of "Save and accept" puts back what was suggested, in the file and in the Story Bible (#4725). Each call reads the
// project's files again, so the reopen is also one after a reload.
func TestExtractionReopenPutsTheSuggestedTextBack(t *testing.T) {
	for _, name := range []string{"Rabbit", "The Dodo", "Finds things rude"} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			before := suggestionAbout(t, host, name)
			decodeDecision(t)(host.ExtractionAccept(before.ID, ptr("Zedname")))
			decision := decodeDecision(t)(host.ExtractionReopen(before.ID))
			if !jsonEqual(t, decision.Suggestion.Payload, before.Payload) || decision.Suggestion.Suggested != nil || decision.Suggestion.Status != before.Status {
				t.Fatalf("reopen = %+v, was %+v", decision.Suggestion, before)
			}
			entries, err := bible.Entries()
			if err != nil {
				t.Fatal(err)
			}
			for _, e := range entries {
				if e.Name == "Zedname" || slices.Contains(e.Aliases, "Zedname") {
					t.Fatalf("the edited text is still in the Story Bible: %+v", e)
				}
				for _, p := range e.Properties {
					if p.Value == "Zedname" {
						t.Fatalf("the edited text is still in the Story Bible: %+v", e)
					}
				}
			}
		})
	}
}

func TestExtractionReopenOfAFileWithoutTheSuggestedTextKeepsTheEdit(t *testing.T) {
	host, _ := extractionHost(t)
	rabbit := suggestionAbout(t, host, "Rabbit")
	decodeDecision(t)(host.ExtractionAccept(rabbit.ID, ptr("Zedname")))
	// The file as an app from before the field wrote it: the same, under a key that app never wrote and this one ignores.
	path := store.File(host.services().config.projectFolder)
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(strings.ReplaceAll(string(raw), `"suggested":`, `"unknownToThisApp":`)), 0o600); err != nil {
		t.Fatal(err)
	}
	if decision := decodeDecision(t)(host.ExtractionReopen(rabbit.ID)); decision.Suggestion.Payload.Alias != "Zedname" {
		t.Fatalf("reopen = %+v", decision.Suggestion)
	}
}

func TestExtractionAcceptWithoutAnEditKeepsNoSuggestedText(t *testing.T) {
	host, _ := extractionHost(t)
	rabbit := suggestionAbout(t, host, "Rabbit")
	if decision := decodeDecision(t)(host.ExtractionAccept(rabbit.ID, nil)); decision.Suggestion.Suggested != nil {
		t.Fatalf("accept = %+v", decision.Suggestion)
	}
}

// The entry an edited acceptance made is deleted only while it is still as that left it.
func TestExtractionReopenLeavesAChangedEntry(t *testing.T) {
	for name, change := range map[string]func(*apply.FakeBible, int){
		"its category": func(b *apply.FakeBible, i int) { b.Entities[i].Category = "Place" },
		"a relationship to it": func(b *apply.FakeBible, i int) {
			b.Entities[0].Relations = append(b.Entities[0].Relations, apply.Relation{To: b.Entities[i].ID, Label: "knows"})
		},
		"a line given to it": func(b *apply.FakeBible, i int) {
			b.CueList = append(b.CueList, apply.Cue{ID: "cue-x", SpeakerID: b.Entities[i].ID, Corrected: true})
		},
		"a field not read by name": func(b *apply.FakeBible, i int) { b.Entities[i].Rest = "changed" },
	} {
		t.Run(name, func(t *testing.T) {
			host, bible := extractionHost(t)
			dodo := suggestionAbout(t, host, "The Dodo")
			decodeDecision(t)(host.ExtractionAccept(dodo.ID, ptr("Mr Dodo")))
			i := slices.IndexFunc(bible.Entities, func(e apply.Entry) bool { return e.Name == "Mr Dodo" })
			change(bible, i)
			accepted, _ := findSuggestion(host.extractionStore(), dodo.ID)
			if _, err := host.ExtractionReopen(dodo.ID); err == nil || !strings.Contains(err.Error(), "has been changed") {
				t.Fatalf("reopen = %v", err)
			}
			after, _ := findSuggestion(host.extractionStore(), dodo.ID)
			if !jsonEqual(t, after, accepted) || !slices.ContainsFunc(bible.Entities, func(e apply.Entry) bool { return e.Name == "Mr Dodo" }) {
				t.Fatalf("a refused reopen changed something: %+v", after)
			}
		})
	}
}
