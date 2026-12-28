package main

import (
	"testing"

	"desktop/internal/extraction"
)

// The payloads the UI's extraction schemas are checked against: the list with one suggestion of each kind and each
// status, the list of a project with none, and what an accept answers.
func TestExtractionContractGoldens(t *testing.T) {
	payload, err := (&Host{}).ExtractionList()
	if err != nil {
		t.Fatal(err)
	}
	checkBindingContract(t, "extraction-list-empty", payload)

	host, _ := extractionHost(t)
	payload, err = host.ExtractionAccept(suggestionAbout(t, host, "Rabbit").ID, nil)
	checkBindingContract(t, "extraction-accept", payload)
	if decision := decodeDecision(t)(payload, err); decision.Suggestion.Status != extraction.StatusAccepted {
		t.Fatalf("accept = %s", payload)
	}
	decodeDecision(t)(host.ExtractionReject(suggestionAbout(t, host, "The Dodo").ID))

	payload, err = host.ExtractionList()
	checkBindingContract(t, "extraction-list", payload)
	statuses := map[extraction.Status]bool{}
	kinds := map[extraction.Kind]bool{}
	for _, s := range decodeSuggestions(t)(payload, err) {
		statuses[s.Status], kinds[s.Kind] = true, true
	}
	if len(statuses) != 4 || len(kinds) != 6 {
		t.Fatalf("the golden list lacks a kind or a status: %v %v", statuses, kinds)
	}

	// An edited acceptance that made an entry carries the suggested text and the entry's fingerprint.
	edited, _ := extractionHost(t)
	payload, err = edited.ExtractionAccept(suggestionAbout(t, edited, "The Dodo").ID, ptr("Mr Dodo"))
	checkBindingContract(t, "extraction-accept-edited", payload)
	if decision := decodeDecision(t)(payload, err); decision.Suggestion.Suggested == nil || decision.Suggestion.Applied.Made == "" {
		t.Fatalf("edited accept = %s", payload)
	}

	// An acceptance into an entry that was there records the description it wrote.
	existing, _ := extractionHost(t)
	payload, err = existing.ExtractionAccept(suggestionAbout(t, existing, "The Dodo").ID, ptr("White Rabbit"))
	checkBindingContract(t, "extraction-accept-described", payload)
	if decision := decodeDecision(t)(payload, err); decision.Suggestion.Applied.Description == "" {
		t.Fatalf("accept into an entry = %s", payload)
	}
}
