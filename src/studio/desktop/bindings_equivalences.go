package main

// The words a project's checks treat as the same (#2808): Proof's equals button, the Words treated as the same dialog and
// their Undo.

import (
	"fmt"

	"desktop/internal/transcript"
)

func (h *Host) equivalences() (*transcript.Service, error) {
	if service := h.services().transcript; service != nil {
		return service, nil
	}
	return nil, fmt.Errorf("the Transcript Compare service is unavailable")
}

// TranscriptAddEquivalence makes later comparisons count a one-word misread as a match, by adding its script word and heard word as
// one group to TranscriptCompare/equivalences.csv. id is the note's finding id (Proof's note inspector) or a row id of this
// session's run. A pair the file already holds is not written again; anything but a one-word misread is refused.
func (h *Host) TranscriptAddEquivalence(id string) (string, error) {
	service, err := h.equivalences()
	if err != nil {
		return "", err
	}
	added, err := service.AddEquivalence(id)
	return encodeBinding(added, err)
}

// TranscriptEquivalences lists the file's groups for the Words treated as the same dialog.
func (h *Host) TranscriptEquivalences() (string, error) {
	service, err := h.equivalences()
	if err != nil {
		return "", err
	}
	pairs, err := service.Equivalences()
	return encodeBinding(map[string]any{"pairs": pairs}, err)
}

// TranscriptAddEquivalenceWords adds a pair the narrator typed: one script word, and one or two heard words.
func (h *Host) TranscriptAddEquivalenceWords(written, heard string) (string, error) {
	service, err := h.equivalences()
	if err != nil {
		return "", err
	}
	added, err := service.AddEquivalenceWords(written, heard)
	return encodeBinding(added, err)
}

// TranscriptRemoveEquivalence takes one group out of the file.
func (h *Host) TranscriptRemoveEquivalence(written string, heard []string) (string, error) {
	service, err := h.equivalences()
	if err != nil {
		return "", err
	}
	removed, err := service.RemoveEquivalence(written, heard)
	return encodeBinding(removed, err)
}

// TranscriptUndoEquivalence takes back one add or removal of this start of the app, by the change id that answered it.
func (h *Host) TranscriptUndoEquivalence(change string) (string, error) {
	service, err := h.equivalences()
	if err != nil {
		return "", err
	}
	return encodeBinding(nil, service.UndoEquivalence(change))
}
