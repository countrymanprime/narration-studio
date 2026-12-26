package main

import (
	"slices"
	"testing"

	"desktop/internal/extraction"
	"desktop/internal/extraction/apply"
	"desktop/internal/extraction/store"
)

// Rejecting a speaker the scan put on a line leaves the line as it was before, so Undo gives the speaker back; a line the
// narrator cleared by hand is still not filled by the rule (#4756).
func TestExtractionUndoOfARejectedSpeaker(t *testing.T) {
	host, bible := extractionHost(t)
	offer := store.Raw{Payload: store.Payload{Kind: extraction.KindSpeaker, Quote: "I shall be late!", Speaker: "Alice"},
		Confidence: extractionConfidence(0.95), Quotes: extractionQuote("p-000001", "I shall be late!")}
	bible.CueList = []apply.Cue{{ID: "cue-9", ParagraphID: "p-000001", Start: 0, End: 200, Source: "unknown"}}
	added, err := host.extractionStore().Ingest(store.SourceRules, []store.Raw{offer}, store.Context{Paragraphs: extractionParagraphs})
	if err != nil {
		t.Fatal(err)
	}
	applier := apply.New(host.extractionStore(), bible)
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	cue := func() apply.Cue {
		return bible.CueList[slices.IndexFunc(bible.CueList, func(c apply.Cue) bool { return c.ID == "cue-9" })]
	}
	if len(added.Added) != 1 || cue().SpeakerID != "alice" {
		t.Fatalf("the scan did not add the speaker: %+v", cue())
	}
	decodeDecision(t)(host.ExtractionReject(added.Added[0].ID))
	if got := cue(); got.SpeakerID != "" || got.Corrected || got.Source != "unknown" {
		t.Fatalf("after the reject = %+v", got)
	}
	decodeDecision(t)(host.ExtractionReopen(added.Added[0].ID))
	if cue().SpeakerID != "alice" {
		t.Fatalf("after the undo = %+v", cue())
	}
	// Cleared by hand: the rule leaves it.
	if err := bible.CorrectCue("cue-9", ""); err != nil {
		t.Fatal(err)
	}
	if _, err := applier.Settle(); err != nil {
		t.Fatal(err)
	}
	if cue().SpeakerID != "" {
		t.Fatalf("the rule filled a line the narrator cleared: %+v", cue())
	}
}
