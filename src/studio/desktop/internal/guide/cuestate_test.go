package guide

import "testing"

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
