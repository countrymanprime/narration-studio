package main

import (
	"context"
	"fmt"
	"testing"

	"desktop/internal/coverage"
	"desktop/internal/dawport"
)

// The fixture's one word is at 1 to 1.5 s of {ITEM-1} as the saved project places it.
func TestARangeFollowsItsAudioWhereTheDAWHasItNow(t *testing.T) {
	for name, c := range map[string]struct {
		edit       func(*dawport.TrackItem) bool
		start, end float64
	}{
		"moved earlier by an unsaved close cut": {func(i *dawport.TrackItem) bool { i.Position -= 0.5; return true }, 0.5, 1},
		"moved later by hand":                   {func(i *dawport.TrackItem) bool { i.Position += 2; return true }, 3, 3.5},
		"its start trimmed, the word kept": {func(i *dawport.TrackItem) bool {
			i.Position, i.SourceOffset, i.Length = i.Position+0.5, i.SourceOffset+0.5, i.Length-0.5
			return true
		}, 1, 1.5},
		"the left piece of a later cut": {func(i *dawport.TrackItem) bool { i.Length = 2; return true }, 1, 1.5},
	} {
		role := &fakeRangeCutter{answer: cutInREAPER()}
		host := deleteRangeHost(t, "REAPER", liveReachability(), role)
		readAsSaved(t, host, "c-0001", c.edit)

		got := decodeDawResult(t)(host.DawDeleteRange("c-0001", 0, 0, "close", 0, 0, false, nil))

		if !got.OK || len(role.cut) != 1 || role.cut[0].Start != c.start || role.cut[0].End != c.end {
			t.Errorf("%s: %+v, sent %+v; want %v to %v s", name, got, role.cut, c.start, c.end)
		}
	}
}

func TestARangeWhoseAudioIsNoLongerInItsItemIsStaleAndNothingIsSent(t *testing.T) {
	stale := dawport.RefusedStale(fmt.Sprintf(rangeMovedSentence, "REAPER"))
	for name, edit := range map[string]func(*dawport.TrackItem) bool{
		"the item is gone":    func(*dawport.TrackItem) bool { return false },
		"another take active": func(i *dawport.TrackItem) bool { i.TakeGUID = "{OTHER}"; return true },
		"the word trimmed off": func(i *dawport.TrackItem) bool {
			i.Position, i.SourceOffset, i.Length = i.Position+2, i.SourceOffset+2, i.Length-2
			return true
		},
	} {
		role := &fakeRangeCutter{answer: cutInREAPER()}
		host := deleteRangeHost(t, "REAPER", liveReachability(), role)
		readAsSaved(t, host, "c-0001", edit)

		got := decodeDawResult(t)(host.DawDeleteRange("c-0001", 0, 0, "close", 0, 0, false, nil))

		if got.OK || got.Refused != stale.Refused || got.Code != dawport.CodeStale || len(role.cut) != 0 {
			t.Errorf("%s: %+v, sent %+v; want the stale refusal and nothing sent", name, got, role.cut)
		}
	}
}

func TestApplyFxFollowsAMovedItem(t *testing.T) {
	role := &fakeRangeFX{answer: chainOnInREAPER()}
	host := fxRangeHost(t, "REAPER", liveReachability(), role)
	readAsSaved(t, host, "c-0001", func(i *dawport.TrackItem) bool { i.Position += 2; return true })

	got := applyFx(t, host, role, listing(fxRangeChain), 0, 0, fxRangeChain, 10)

	if !got.OK || len(role.applied) != 1 || role.applied[0].Start != 3 || role.applied[0].End != 3.5 {
		t.Fatalf("%+v, sent %+v; want 3 to 3.5 s", got, role.applied)
	}
}

func TestReplaceFollowsAMovedItem(t *testing.T) {
	f := newReplaceFixture(t)
	view := replaceView()
	f.deps.items = func(context.Context, string) ([]dawport.TrackItem, *dawport.Result, error) {
		var items []dawport.TrackItem
		for _, saved := range view.Items {
			items = append(items, dawport.TrackItem{ItemGUID: saved.ItemGUID, TakeGUID: saved.TakeGUID, Position: saved.Position - 1,
				Length: saved.Length, SourceOffset: saved.SourceStart, PlayRate: saved.PlayRate})
		}
		return items, nil, nil
	}

	answer, err := dawReplaceRangeIn(t.Context(), f.deps, replaceChapter, 4, 6, f.fileID(), 50, 53, 10, 6)

	if err != nil || !answer.Result.OK || len(f.replacer.replaced) != 1 || f.replacer.replaced[0].Start != 11 || f.replacer.replaced[0].End != 13 {
		t.Fatalf("%+v, %v, sent %+v; want 11 to 13 s", answer, err, f.replacer.replaced)
	}
}

// A take that plays a section of its file: the saved source start counts the section's start, REAPER's start offset does not.
func TestASectionTakeIsFollowedByItsOwnOffset(t *testing.T) {
	view := coverage.AlignmentView{Items: []coverage.AlignmentItem{{
		ItemGUID: "{A}", TakeGUID: "{T}", Position: 100, Length: 60, SourceStart: 5, SectionStart: 5, PlayRate: 1,
	}}}
	live := func(context.Context, string) ([]dawport.TrackItem, *dawport.Result, error) {
		return []dawport.TrackItem{{ItemGUID: "{A}", TakeGUID: "{T}", Position: 90, Length: 60, SourceOffset: 0, PlayRate: 1}}, nil, nil
	}
	for _, at := range []float64{110, 157} {
		got, refused, err := followItem(t.Context(), "REAPER", live, view, dawport.RangeRequest{ItemGUID: "{A}", Start: at, End: at + 1})
		if err != nil || refused != nil || got.Start != at-10 || got.End != at-9 {
			t.Errorf("words at %v s: %v to %v, %+v, %v; want %v to %v", at, got.Start, got.End, refused, err, at-10, at-9)
		}
	}
}

// Audacity's items are not the saved project's, so its ranges are not looked for in a live read.
func TestARangeIsNotFollowedForAudacity(t *testing.T) {
	host := deleteRangeHost(t, "Audacity", liveReachability(), nil)
	host.rangeRead = nil
	resolver, _ := host.dawResolverFor(host.services())
	if host.rangeItems(host.services(), resolver) != nil {
		t.Fatal("Audacity must send the range as the saved project places it")
	}
}
