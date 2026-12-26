package main

import (
	"testing"

	"desktop/internal/contractfile"
	"desktop/internal/dawport"
)

func TestAStreamedPreviewNamesTheTakeAskedForAndNoOtherPreview(t *testing.T) {
	asked := &takePreview{}
	at := func(path string, start float64) dawport.PreviewPosition {
		return dawport.PreviewPosition{Path: path, Start: start, Elapsed: 1, Length: 4}
	}
	if got := asked.takeOf(at("", 0)); got != "" {
		t.Fatalf("with nothing asked, take %q", got)
	}
	asked.asked("C:/Book/take.wav", 12.3456789, "take-2")
	if got := asked.takeOf(at("C:/Book/take.wav", 12.345679)); got != "take-2" {
		t.Fatalf("the asked take's preview named %q", got)
	}
	for _, other := range []dawport.PreviewPosition{at("C:/Book/take.wav", 20), at("C:/Renders/Chapter 01.wav", 12.345679)} {
		if got := asked.takeOf(other); got != "" {
			t.Fatalf("another preview %+v named %q", other, got)
		}
	}
	contractfile.Check(t, "daw-preview-position-playing", previewPositionPayload{TakeID: "take-2", Elapsed: 1.5, Length: 4})
	contractfile.Check(t, "daw-preview-position-over", previewPositionPayload{TakeID: "take-2", Elapsed: 4, Length: 4, Over: true})
}
