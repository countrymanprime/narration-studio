package main

import "desktop/internal/editlog"

// The narrator's cuts: the host's memory of the words a deleteRange hid in the DAW, so struck words survive a
// restart. A cut's times are in the chapter recording as it was before any cut; the app converts them and the host stores
// the numbers. The DAW owns the audio, so a cut is recorded only after the DAW accepted it and never deletes anything. The
// bindings take a chapter id, word keys, numbers and plain text, never a path.

// EditingCutsList returns a chapter's cuts in the original recording's time order, each checked against the current text.
func (h *Host) EditingCutsList(chapterID string) (string, error) {
	return encodeBinding(h.editLog().CutsList(chapterID))
}

// EditingCutCheck answers the chapter's cuts when the cut could be recorded, and rejects with the sentence EditingCutRecord
// would refuse it with when it could not. It saves nothing: the page asks before it asks the DAW to cut.
func (h *Host) EditingCutCheck(chapterID string, cut editlog.CutRequest) (string, error) {
	return encodeBinding(h.editLog().CutCheck(chapterID, cut))
}

// EditingCutRecord stores a cut after the DAW accepted the deleteRange: it carries the DAW's guid and undo steps, and is
// refused, with nothing saved, when its words are not in the paragraph's current text, its range or options are not ones the
// app sends, or it overlaps a cut already stored on the same take.
func (h *Host) EditingCutRecord(chapterID string, cut editlog.CutRequest) (string, error) {
	svc := h.services()
	if len(cut.Said) > 0 && svc.coverage != nil {
		// The DAW has made the cut already, so an alignment that cannot be read leaves the words unplaced, not the cut unrecorded.
		if view, err := svc.coverage.Alignment(chapterID, coverageSettings(svc.settings).Alignment); err == nil {
			for i := range cut.Said {
				cut.Said[i].At = saidAt(view, cut.Said[i])
			}
		}
	}
	return encodeBinding(h.editLog().CutRecord(chapterID, cut))
}

// EditingCutRemove forgets a chapter's cut: the inverse the journal calls when the DAW change is undone in the session.
func (h *Host) EditingCutRemove(chapterID, id string) (string, error) {
	return encodeBinding(h.editLog().CutRemove(chapterID, id))
}
