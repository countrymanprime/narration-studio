package guide

import "testing"

// A quoted line that is not speech is confirmed as narration: no speaker, its own source, and an Undo can put that back (#4257).
func TestCorrectCueSaysALineIsNarration(t *testing.T) {
	s := hostEditService(t)
	writeStart(t, s, `{"schema_version": 2, "entities": [], "dialogue_cues": [{"id": "cue-1", "chapterId": "c1", "paragraphId": "p1", "speaker_entity_id": "mad-hatter", "speaker_source": "local-model", "corrected": false, "evidence": {"reason": "Said so."}}]}`)
	if err := s.CorrectCue("cue-1", NarrationSpeaker); err != nil {
		t.Fatal(err)
	}
	cue := storedCue(t, s)
	if cue["speaker_entity_id"] != nil || cue["speaker_source"] != "narration" || cue["corrected"] != true {
		t.Fatalf("cue = %v", cue)
	}
	if _, has := cue["evidence"].(map[string]any)["reason"]; has {
		t.Error("the model's reason stayed on the narrator's choice")
	}
	if err := s.RestoreCue("cue-1", CueState{SpeakerSource: "narration", Corrected: true}); err != nil {
		t.Fatal(err)
	}
}

func storedCue(t *testing.T, s *Service) map[string]any {
	t.Helper()
	s.editMu.Lock()
	defer s.editMu.Unlock()
	document, err := s.documentForEdit()
	if err != nil {
		t.Fatal(err)
	}
	return document["dialogue_cues"].([]any)[0].(map[string]any)
}
