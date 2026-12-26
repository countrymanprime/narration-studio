package main

import (
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/bridge"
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

// The wiring end to end: the line REAPER's script appends, through the project's own adapter, to the event the page hears.
func TestAPreviewPositionReapersScriptAppendsReachesThePage(t *testing.T) {
	heard := []previewPositionPayload{}
	emitEventSink = func(name string, data any) {
		if name == "daw_preview_position" {
			heard = append(heard, data.(previewPositionPayload))
		}
	}
	t.Cleanup(func() { emitEventSink = nil })
	session := t.TempDir()
	host := newTestHost(t)
	next := host.config
	next.projectFolder, next.sessionDir, next.daw = t.TempDir(), session, "REAPER"
	host.mu.Lock()
	attached, reason := host.attachProjectLocked(next)
	host.mu.Unlock()
	if !attached {
		t.Fatalf("attach failed: %s", reason)
	}
	host.mu.RLock()
	client := host.bridge
	host.mu.RUnlock()
	if client == nil {
		t.Fatal("no bridge session attached")
	}
	host.takePreview.asked("C:/Book/take.wav", 2, "take-1")
	line := bridge.EncodeFields([]string{"FILE_PREVIEW_HEAD", "", "C:/Book/take.wav", "2.000000", "1.500000", "4.000000", "0"}) + "\n"
	if err := os.WriteFile(filepath.Join(session, "events.log"), []byte(line), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := client.Dispatch(); err != nil {
		t.Fatal(err)
	}
	want := previewPositionPayload{TakeID: "take-1", Elapsed: 1.5, Length: 4}
	if len(heard) != 1 || heard[0] != want {
		t.Fatalf("the page heard %+v, want %+v", heard, want)
	}
}
