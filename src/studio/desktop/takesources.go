package main

import (
	"context"

	"desktop/internal/dawport"
)

// takeSources is what a chapter's track held when a take of the app's began in the DAW: the files of its items. The
// passage map's stamp names the item whose file is not among them, the one the take recorded (#5051).
type takeSources struct {
	project, chapterID string
	// read is closed once the DAW answered; held stays nil when it could not say.
	read chan struct{}
	held map[string]bool
}

// noteTakeSources reads the chapter's files as a take begins. REAPER makes the take's item only when it stops, so the
// read goes after the record command and the press never waits for it (#3360).
func (h *Host) noteTakeSources(svc hostServices, reader trackStateReader, chapterID string) {
	before := &takeSources{project: svc.config.projectFolder, chapterID: chapterID, read: make(chan struct{})}
	h.mu.Lock()
	h.takeSources = before
	h.mu.Unlock()
	_, links, err := chapterLinksFor(svc, chapterID)
	if err != nil || len(links) != 1 || reader == nil {
		close(before.read)
		return
	}
	go func() {
		defer close(before.read)
		ctx, cancel := context.WithTimeout(context.Background(), passageMapStampTimeout)
		defer cancel()
		state, err := dawport.ChapterAudioState(ctx, reader, links[0])
		// A list cut short cannot say what the track held: an old item left out of it would pass for the take's.
		if err != nil || state.ItemsTotal > len(state.Items) {
			return
		}
		project, _ := liveSelectedProject(svc)
		held := map[string]bool{}
		for _, item := range withoutSkippedTracks(state, chapterAudioSkip(h.persist, before.project, project, links[0])).Items {
			held[item.SourceFile] = true
		}
		before.held = held
	}()
}

// sourcesBeforeTake hands over, once, what chapterID's track held when its last take began: ok is false when no take of
// the app's began it, or the DAW did not say.
func (h *Host) sourcesBeforeTake(ctx context.Context, project, chapterID string) (map[string]bool, bool) {
	h.mu.Lock()
	before := h.takeSources
	if before == nil || before.project != project || before.chapterID != chapterID {
		h.mu.Unlock()
		return nil, false
	}
	h.takeSources = nil
	h.mu.Unlock()
	select {
	case <-before.read:
		return before.held, before.held != nil
	case <-ctx.Done():
		return nil, false
	}
}
