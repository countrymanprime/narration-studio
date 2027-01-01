package passagetakes

import (
	"slices"
	"testing"
)

// A retake after the last audio is listed last: heard and compared, never chosen, even when it is a stretch of the very
// take the line's own read is on (#5114).
func TestARetakeAfterTheLastAudioIsListedLastAndCannotBeChosenYet(t *testing.T) {
	single := func(in *Input) {
		item := &in.Project.Tracks[0].Items[0]
		item.Takes, item.ActiveTake = item.Takes[:1], 0
		in.Retakes = []Retake{
			{ID: "f1", ItemGUID: item.GUID, FirstParagraph: 1, LastParagraph: 1, SourceStart: item.SourceStart + 1, SourceEnd: item.SourceStart + 2},
			{ID: "other paragraph", ItemGUID: item.GUID, FirstParagraph: 2, LastParagraph: 2, SourceStart: item.SourceStart, SourceEnd: item.SourceStart + 1},
			{ID: "trimmed away", ItemGUID: item.GUID, FirstParagraph: 1, LastParagraph: 1, SourceStart: item.SourceStart, SourceEnd: item.SourceStart + 9999},
		}
	}
	resolved := resolve(t, single)

	var sources []string
	for _, c := range resolved.View.Candidates {
		sources = append(sources, c.Source)
	}
	if !slices.Equal(sources, []string{SourceItemTake, SourceAfterAudio}) {
		t.Fatalf("candidates = %+v", resolved.View.Candidates)
	}
	retake := resolved.View.Candidates[1]
	if retake.Label != afterAudioLabel || retake.Action != ActionNone || !retake.Usable || retake.UseReason == "" || retake.Active || retake.SourceLength != 1 {
		t.Fatalf("retake = %+v", retake)
	}
	choice, _ := resolved.Choice(retake.ID)
	if got := Use(t.Context(), Actors{}, choice); got.Outcome != OutcomeRefused || got.Message != retake.UseReason {
		t.Fatalf("Use = %+v", got)
	}
	if got := Hide(t.Context(), (&fakeHider{}).hide, resolved, retake.ID); got.OK {
		t.Fatalf("Hide = %+v", got)
	}
	if got := Evidence(resolved, nil); got.Takes[1].Matched.Reason != reasonRetakeNotMatched {
		t.Fatalf("evidence = %+v", got.Takes[1])
	}
}
