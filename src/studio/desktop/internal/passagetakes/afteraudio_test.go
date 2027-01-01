package passagetakes

import (
	"slices"
	"testing"

	"desktop/internal/passagemap"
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

// A retake the Booth recorded is in the passage map while the old read, recorded elsewhere, is not: the old read is still
// the line's own take, and the retake stands after it.
func TestARetakeTheBoothRecordedIsNotListedAsItsOwnOldRead(t *testing.T) {
	resolved := resolve(t, func(in *Input) {
		in.Marks = []passagemap.Resolved{
			mark("ch-1.1", passagemap.KindStart, "p-1", 0, 0, nil, guidB, take3),
			mark("ch-1.1", passagemap.KindStop, "p-1", 4, 6, place("p-1", 4), guidB, take3),
		}
		retake := in.Project.Tracks[1].Items[0]
		in.Retakes = []Retake{{ID: "f1", ItemGUID: guidB, TakeGUID: take3, FirstParagraph: 1, LastParagraph: 1,
			SourceStart: retake.SourceStart, SourceEnd: retake.SourceStart + 1}}
	})
	if resolved.View.ItemGUID != guidA {
		t.Fatalf("the old read is on the item the check heard: %+v", resolved.View)
	}
	last := resolved.View.Candidates[len(resolved.View.Candidates)-1]
	if last.Source != SourceAfterAudio || last.ItemGUID != guidB || last.At == nil {
		t.Fatalf("candidates = %+v", resolved.View.Candidates)
	}
}

// Numbered in the order given (the host gives the order in the project), and left out once its item plays another take.
func TestRetakesAreNumberedInOrderAndDroppedWhenTheTakeChanged(t *testing.T) {
	resolved := resolve(t, func(in *Input) {
		item := in.Project.Tracks[0].Items[0]
		one := func(id, take string) Retake {
			return Retake{ID: id, ItemGUID: item.GUID, TakeGUID: take, FirstParagraph: 1, LastParagraph: 1, SourceStart: item.SourceStart, SourceEnd: item.SourceStart + 1}
		}
		in.Retakes = []Retake{one("first", take1), one("gone", take2), one("second", "")}
	})
	var labels []string
	for _, c := range bySource(resolved.View.Candidates, SourceAfterAudio) {
		labels = append(labels, c.ID+" "+c.Label)
	}
	want := []string{"after:first " + afterAudioLabel, "after:second " + afterAudioLabel + " 2"}
	if !slices.Equal(labels, want) {
		t.Fatalf("labels = %v", labels)
	}
}
