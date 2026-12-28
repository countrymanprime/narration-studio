package guide

import (
	"errors"
	"slices"
	"unicode/utf8"
)

// CueState is what a correction changes about a quoted line, as it was before one: putting it back is not another correction
// (#4765).
type CueState struct {
	SpeakerEntityID *string `json:"speakerEntityId"`
	SpeakerSource   string  `json:"speakerSource"`
	Corrected       bool    `json:"corrected"`
	// Reason is a local model's sentence for its own suggestion; no other line has one.
	Reason string `json:"reason,omitempty"`
}

var cueSources = []string{"tag", "continuation", "proximity", "unknown", "correction", cueSourceLocalModel, cueSourceNarration}

const (
	// NarrationSpeaker is what CorrectCue takes for a quoted line that is not speech (#4257). No entry's id has a "#".
	NarrationSpeaker = "#narration"
	// cueSourceNarration is the speaker_source of such a line: it has no speaker, and it is not one still to be found.
	cueSourceNarration = "narration"
)

const (
	maxCueSpeakerBytes = 200
	maxCueReasonRunes  = 2000
)

// RestoreCue puts a line back exactly as state says it was.
func (s *Service) RestoreCue(cueID string, state CueState) error {
	switch {
	case !slices.Contains(cueSources, state.SpeakerSource):
		return errors.New("that is not a place a speaker comes from")
	case state.SpeakerEntityID != nil && (*state.SpeakerEntityID == "" || len(*state.SpeakerEntityID) > maxCueSpeakerBytes):
		return errors.New("that is not a speaker")
	case utf8.RuneCountInString(state.Reason) > maxCueReasonRunes:
		return errors.New("that reason is too long")
	}
	return s.mutateInHost(func(document map[string]any) (bool, error) {
		cues, _ := document["dialogue_cues"].([]any)
		for _, raw := range cues {
			cue, ok := raw.(map[string]any)
			if !ok || cue["id"] != cueID {
				continue
			}
			if state.SpeakerEntityID == nil {
				cue["speaker_entity_id"] = nil
			} else {
				cue["speaker_entity_id"] = *state.SpeakerEntityID
			}
			cue["speaker_source"], cue["corrected"] = state.SpeakerSource, state.Corrected
			evidence, ok := cue["evidence"].(map[string]any)
			switch {
			case ok && state.Reason == "":
				delete(evidence, "reason")
			case ok:
				evidence["reason"] = state.Reason
			}
			return true, nil
		}
		return false, errCueNotFound
	})
}
