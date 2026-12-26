package main

import (
	"math"
	"sync"

	"desktop/internal/dawport"
)

// daw_preview_position is where the DAW's preview of a take is: the take, how far into it the playback is and how long it plays (seconds), and
// whether it is over. The DAW streams its file preview (narration_media_file.lua); the host names the take it asked for and sends nothing for any
// other preview. The wire schema, golden payloads, wireContracts row and mock live in src/studio/ui/src/api.

// takePreview is the take preview the host last asked the DAW for.
type takePreview struct {
	mu sync.Mutex
	// +checklocks:mu
	path string
	// +checklocks:mu
	start float64
	// +checklocks:mu
	takeID string
}

func (p *takePreview) asked(path string, start float64, takeID string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.path, p.start, p.takeID = path, start, takeID
}

// takeOf is the take whose preview a streamed position belongs to, "" when it is none the host asked for. The DAW writes times to the microsecond.
func (p *takePreview) takeOf(position dawport.PreviewPosition) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	if position.Path != p.path || math.Abs(position.Start-p.start) > 1e-5 {
		return ""
	}
	return p.takeID
}

// previewPositionPayload is the daw_preview_position payload.
type previewPositionPayload struct {
	TakeID  string  `json:"takeId"`
	Elapsed float64 `json:"elapsed"`
	Length  float64 `json:"length"`
	Over    bool    `json:"over"`
}

// emitDawPreview relays one streamed preview position. It runs on the bridge loop, so it only reads what is already in memory.
func (h *Host) emitDawPreview(position dawport.PreviewPosition) {
	if takeID := h.takePreview.takeOf(position); takeID != "" {
		emitEvent("daw_preview_position", previewPositionPayload{TakeID: takeID, Elapsed: position.Elapsed, Length: position.Length, Over: position.Over})
	}
}
