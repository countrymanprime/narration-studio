package main

import (
	"context"
	"path/filepath"
	"strings"

	"desktop/internal/dawport"
	"desktop/internal/tracks"
)

// chapterNewerTake is ChapterNewerTake's answer. The wire schema, golden payloads, wireContracts row and mock live in
// src/studio/ui/src/api (docs/architecture/wire-contracts.md).
type chapterNewerTake struct {
	Newer bool `json:"newer"`
}

// ChapterNewerTake says whether the DAW plays audio on chapterID's track that the saved project does not have: a take
// recorded since the last save, which the pages that read the saved file do not show (#3307). Any other unsaved edit (a cut,
// an effect, a move) uses files already saved and is not counted. It is false when the DAW or the saved project cannot be
// asked: nothing is claimed that was not seen.
func (h *Host) ChapterNewerTake(chapterID string) (string, error) {
	svc := h.services()
	if h.recordsInApp(svc) {
		return encodeBinding(chapterNewerTake{}, nil)
	}
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), wordTimesTimeout)
	defer cancel()
	return encodeBinding(h.chapterNewerTakeIn(ctx, svc, resolver.Support(dawport.CapTrackState), trackStateReaderFrom(svc), chapterID), nil)
}

func (h *Host) chapterNewerTakeIn(ctx context.Context, svc hostServices, support dawport.Support, reader trackStateReader, chapterID string) chapterNewerTake {
	if !support.Available || reader == nil {
		return chapterNewerTake{}
	}
	live, ok := h.chapterFiles(ctx, svc, reader, chapterID)
	if !ok {
		return chapterNewerTake{}
	}
	saved, err := selectedProject(svc)
	if err != nil {
		return chapterNewerTake{}
	}
	return chapterNewerTake{Newer: holdsUnsavedFile(live, saved)}
}

// holdsUnsavedFile reports whether live names a file no take in saved does. Files are matched by name, ignoring case: the DAW
// answers full paths and the project file may hold them relative to itself, and a recording's name is its own.
func holdsUnsavedFile(live map[string]bool, saved tracks.Project) bool {
	name := func(file string) string { return strings.ToLower(filepath.Base(strings.ReplaceAll(file, `\`, "/"))) }
	known := map[string]bool{}
	for _, track := range saved.Tracks {
		for _, item := range track.Items {
			known[name(item.SourceFile)] = true
			for _, take := range item.Takes {
				known[name(take.SourceFile)] = true
			}
		}
	}
	for file := range live {
		if !known[name(file)] {
			return true
		}
	}
	return false
}
