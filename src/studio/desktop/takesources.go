package main

import (
	"context"
	"time"

	"desktop/internal/dawport"
	"desktop/internal/teleprompter"
)

// takeSources is what a chapter's track held when a take of the app's began in the DAW: the files of its items. The
// passage map's stamp names the item whose file is not among them, the one the take recorded (#5051).
type takeSources struct {
	project, chapterID string
	// read is closed once the DAW answered; held stays nil when it could not say.
	read chan struct{}
	held map[string]bool
	// stamped is set once the passage map used the read (sourcesBeforeTake); naming the take still needs it after that.
	stamped bool
}

// noteTakeSources reads the chapter's files as a take begins. REAPER makes the take's item only when it stops, so the
// read goes after the record command and the press never waits for it (#3360).
func (h *Host) noteTakeSources(svc hostServices, reader trackStateReader, chapterID string) {
	before := &takeSources{project: svc.config.projectFolder, chapterID: chapterID, read: make(chan struct{})}
	h.mu.Lock()
	h.takeSources = before
	h.mu.Unlock()
	go func() {
		defer close(before.read)
		ctx, cancel := context.WithTimeout(context.Background(), passageMapStampTimeout)
		defer cancel()
		if held, ok := h.chapterFiles(ctx, svc, reader, chapterID); ok {
			before.held = held
		}
	}()
}

// chapterFiles is the files of the items on chapterID's one linked track, or the voices of its folder: ok is false when the
// DAW cannot be asked, does not answer, or lists only part of them.
func (h *Host) chapterFiles(ctx context.Context, svc hostServices, reader trackStateReader, chapterID string) (map[string]bool, bool) {
	_, links, err := chapterLinksFor(svc, chapterID)
	if err != nil || len(links) != 1 || reader == nil {
		return nil, false
	}
	state, err := dawport.ChapterAudioState(ctx, reader, links[0])
	// A list cut short cannot say what the track held: an old item left out of it would pass for the take's.
	if err != nil || state.ItemsTotal > len(state.Items) {
		return nil, false
	}
	// Only the tracks are read, so a long project is not parsed again for this.
	project, _ := liveSelectedTracks(svc)
	files := map[string]bool{}
	for _, item := range withoutSkippedTracks(state, chapterAudioSkip(h.persist, svc.config.projectFolder, project, links[0])).Items {
		if item.SourceFile != "" {
			files[item.SourceFile] = true
		}
	}
	return files, true
}

// nameTake reads which files the take that just ended made, the ones not there as it began, so the listening service can
// tell when the take is gone from the DAW (#5102). before is the read made as it began.
func (h *Host) nameTake(svc hostServices, reader trackStateReader, before *takeSources, ended *teleprompter.Take) {
	named := make(chan struct{})
	h.mu.Lock()
	h.takeNamed = named
	h.mu.Unlock()
	go func() {
		defer close(named)
		<-before.read
		ctx, cancel := context.WithTimeout(context.Background(), passageMapStampTimeout)
		defer cancel()
		after, ok := h.chapterFiles(ctx, svc, reader, before.chapterID)
		if !ok || before.held == nil {
			return
		}
		made := map[string]bool{}
		for file := range after {
			if !before.held[file] {
				made[file] = true
			}
		}
		if len(made) > 0 {
			svc.teleprompter.NameTake(ended, teleprompter.TakeAudio{ChapterID: before.chapterID, Before: before.held, Files: made})
		}
	}()
}

// awaitTakeNamed waits, at most passageMapStampTimeout, for the read of the last ended take's files: an Undo sent before
// it would leave the take with no files to know it by, and its words counting.
func (h *Host) awaitTakeNamed() {
	h.mu.RLock()
	named := h.takeNamed
	h.mu.RUnlock()
	if named == nil {
		return
	}
	select {
	case <-named:
	case <-time.After(passageMapStampTimeout):
	}
}

// checkTakes takes back the words of the takes the DAW no longer holds, whether the app or the DAW undid them (#5102),
// and gives back those of one that is there again; true when a reading changed. It asks the DAW only for the chapters with a
// take remembered: passageMapStampTimeout at most for each, and no longer than ctx for all of them.
func (h *Host) checkTakes(ctx context.Context, svc hostServices, reader trackStateReader) bool {
	if svc.teleprompter == nil {
		return false
	}
	changed := false
	for _, chapterID := range svc.teleprompter.TakeChapters() {
		one, cancel := context.WithTimeout(ctx, passageMapStampTimeout)
		if held, ok := h.chapterFiles(one, svc, reader, chapterID); ok {
			changed = svc.teleprompter.CheckTakes(chapterID, held) || changed
		}
		cancel()
	}
	return changed
}

// checkTakesBehind is checkTakes behind a read that must not wait for the DAW, one at a time. A change is told as a
// chaptersync:state, which has every page read the chapter list again.
func (h *Host) checkTakesBehind(svc hostServices) {
	if svc.teleprompter == nil || len(svc.teleprompter.TakeChapters()) == 0 || !h.takeChecking.CompareAndSwap(false, true) {
		return
	}
	h.chapterSyncEmits.Add(1)
	go func() {
		defer h.chapterSyncEmits.Done()
		defer h.takeChecking.Store(false)
		// Nothing waits for this, so a slow chapter never keeps a later one from being asked.
		if h.checkTakes(context.Background(), svc, trackStateReaderFrom(svc)) {
			h.emitChapterSyncState()
		}
	}()
}

// sourcesBeforeTake hands over, once, what chapterID's track held when its last take began: ok is false when no take of
// the app's began it, or the DAW did not say.
func (h *Host) sourcesBeforeTake(ctx context.Context, project, chapterID string) (map[string]bool, bool) {
	h.mu.Lock()
	before := h.takeSources
	if before == nil || before.stamped || before.project != project || before.chapterID != chapterID {
		h.mu.Unlock()
		return nil, false
	}
	before.stamped = true
	h.mu.Unlock()
	select {
	case <-before.read:
		return before.held, before.held != nil
	case <-ctx.Done():
		return nil, false
	}
}
