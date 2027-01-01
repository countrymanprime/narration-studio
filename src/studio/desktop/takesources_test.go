package main

import (
	"context"
	"testing"

	"desktop/internal/bridge"
)

// A take the app starts in the DAW reads what the chapter's track holds, for the passage map's stamp (#5051), and hands it
// over once, for its own project and chapter only.
func TestATakesStartReadsTheChaptersFilesOnce(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	svc := host.services()
	project := svc.config.projectFolder
	reader := &fakeTrackStates{state: bridge.TrackState{Items: []bridge.TrackItem{{SourceFile: "one.wav"}}}}
	host.noteTakeSources(svc, reader, ids[0])
	<-host.takeSources.read
	if _, ok := host.sourcesBeforeTake(context.Background(), project, ids[1]); ok {
		t.Fatal("another chapter was handed the read")
	}
	if held, ok := host.sourcesBeforeTake(context.Background(), project, ids[0]); !ok || !held["one.wav"] {
		t.Fatalf("held = %v, %v", held, ok)
	}
	if _, ok := host.sourcesBeforeTake(context.Background(), project, ids[0]); ok {
		t.Fatal("the read was handed over twice")
	}
	// An unlinked chapter, or no DAW to ask, leaves nothing to tell the take by.
	host.noteTakeSources(svc, reader, ids[1])
	if _, ok := host.sourcesBeforeTake(context.Background(), project, ids[1]); ok {
		t.Fatal("an unlinked chapter answered")
	}
	host.noteTakeSources(svc, nil, ids[0])
	if _, ok := host.sourcesBeforeTake(context.Background(), project, ids[0]); ok {
		t.Fatal("no reader answered")
	}
}
