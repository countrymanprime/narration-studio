package daw

import (
	"math"
	"strconv"
	"sync"

	"desktop/internal/bridge"
)

// Preview is where REAPER's file preview is, as a FILE_PREVIEW_HEAD event reported it (narration_media_file.lua): the file and the start of the
// stretch it was asked to play, how far into it the playback is, how long it is (seconds), and whether it is over.
type Preview struct {
	Path                   string
	Start, Elapsed, Length float64
	Over                   bool
}

// PreviewFeed turns the FILE_PREVIEW_HEAD broadcasts into Previews. As PositionFeed's, its handler runs on the host's bridge loop, so it must not
// block and must not make a bridge request.
type PreviewFeed struct {
	mu sync.Mutex
	// +checklocks:mu
	handler func(Preview)
}

// OnPreview sets the function told each position heard, replacing the last one; nil stops telling.
func (f *PreviewFeed) OnPreview(handler func(Preview)) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.handler = handler
}

// Record is the Subscription.Handle callback for FILE_PREVIEW_HEAD. An event that is short or whose numbers are not numbers is dropped.
func (f *PreviewFeed) Record(event bridge.Event) {
	if len(event.Fields) < 7 {
		return
	}
	var seconds [3]float64
	for i := range seconds {
		value, err := strconv.ParseFloat(event.Fields[3+i], 64)
		if err != nil || math.IsNaN(value) || math.IsInf(value, 0) {
			return
		}
		seconds[i] = value
	}
	f.mu.Lock()
	handler := f.handler
	f.mu.Unlock()
	if handler != nil {
		handler(Preview{Path: event.Fields[2], Start: seconds[0], Elapsed: seconds[1], Length: seconds[2], Over: event.Fields[6] == "1"})
	}
}
