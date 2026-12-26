package guide

import (
	"context"
	"testing"
)

func TestRestoreCueRefusesWhatNoCueCouldHold(t *testing.T) {
	empty := ""
	s := &Service{}
	for name, state := range map[string]CueState{
		"an unknown source": {SpeakerSource: "guessed"},
		"an empty speaker":  {SpeakerSource: "tag", SpeakerEntityID: &empty},
	} {
		if err := s.RestoreCue("cue-1", state); err == nil {
			t.Errorf("%s was restored", name)
		}
	}
}

// An Undo is not a confirmation: the next rebuild works an unconfirmed line out again and leaves a confirmed one alone (#4765).
func TestARebuildAfterAnUndoWorksTheLineOutAgain(t *testing.T) {
	speaker := func(id string) *string { return &id }
	for name, tc := range map[string]struct {
		before CueState
		want   string
	}{
		"a guessed line":   {CueState{SpeakerEntityID: speaker("entity-bo"), SpeakerSource: "proximity"}, "entity-ada"},
		"a line of nobody": {CueState{SpeakerSource: "unknown"}, "entity-ada"},
		"a confirmed line": {CueState{SpeakerEntityID: speaker("entity-bo"), SpeakerSource: "correction", Corrected: true}, "entity-bo"},
	} {
		t.Run(name, func(t *testing.T) {
			s := attributeProject(t)
			attributed(t, s)
			id := cuesByQuote(t, s)["Hello,"].ID
			if err := s.RestoreCue(id, tc.before); err != nil {
				t.Fatal(err)
			}
			if _, err := s.RefreshCues(context.Background()); err != nil {
				t.Fatal(err)
			}
			cue := cuesByQuote(t, s)["Hello,"]
			if cue.SpeakerEntityID == nil || *cue.SpeakerEntityID != tc.want || cue.Corrected != tc.before.Corrected {
				t.Fatalf("after a rebuild: %+v", cue)
			}
		})
	}
}

// A local model's suggestion comes back with its reason, and a rebuild keeps it (#4765).
func TestUndoOfAChangeToALocalModelLineRestoresItsReason(t *testing.T) {
	s := attributeProject(t)
	attributed(t, s)
	id := cuesByQuote(t, s)["Hello,"].ID
	bo := "entity-bo"
	if err := s.RestoreCue(id, CueState{SpeakerEntityID: &bo, SpeakerSource: cueSourceLocalModel, Reason: "Bo answers."}); err != nil {
		t.Fatal(err)
	}
	if err := s.CorrectCue(id, "entity-ada"); err != nil {
		t.Fatal(err)
	}
	if err := s.RestoreCue(id, CueState{SpeakerEntityID: &bo, SpeakerSource: cueSourceLocalModel, Reason: "Bo answers."}); err != nil {
		t.Fatal(err)
	}
	cue := cuesByQuote(t, s)["Hello,"]
	if cue.SpeakerEntityID == nil || *cue.SpeakerEntityID != bo || cue.SpeakerSource != cueSourceLocalModel || cue.Corrected || cue.Evidence.Reason != "Bo answers." {
		t.Fatalf("after the undo: %+v", cue)
	}
}
