package main

import (
	"encoding/json"
	"fmt"
	"testing"

	"desktop/internal/dawport"
	"desktop/internal/editing"
	"desktop/internal/findings"
)

// A gap of 2 s at 14 to 16 s of an item then at 10 s (4 s into what the item plays, from 3 s of its file: source 7 to 9 s).
func listedGap(t *testing.T) findings.Finding {
	t.Helper()
	candidate := editing.EmptySpaceCandidate{
		Range: editing.TimelineInterval{Start: 14, End: 16}, ItemGUIDs: []string{splitItem},
		Parts: []editing.CandidatePart{{Kind: editing.PartItemSilence, ItemGUID: splitItem, TakeGUID: splitTake, Length: 2, SourceStart: 7, SourceEnd: 9}},
	}
	// As the store reads it back: the evidence's parts are JSON values.
	raw, err := json.Marshal(editing.EmptySpaceFinding("doc", "c-0001", "Chapter 1", candidate, editing.Policy{}))
	if err != nil {
		t.Fatal(err)
	}
	var stored findings.Finding
	if err := json.Unmarshal(raw, &stored); err != nil {
		t.Fatal(err)
	}
	return stored
}

// #4585: the gap is trimmed where its audio is now, or not at all.
func TestAListedGapIsTrimmedWhereItsAudioIsNow(t *testing.T) {
	stored := []findings.Finding{listedGap(t)}
	trim := func(item dawport.TrackItem) (dawport.Result, []dawport.DeleteRangeRequest) {
		items := []dawport.TrackItem{item}
		role := &fakeRangeCutter{answer: trimInREAPER()}
		got, err := dawTrimRangeInFolder(t.Context(), "REAPER", available(), role, splitTrack(&items, nil, nil),
			gapMoverOf("REAPER", "c-0001", stored, nil), "", "c-0001", splitItem, 14.5, 16, 12)
		if err != nil {
			t.Fatal(err)
		}
		return got, role.cut
	}
	now := dawport.TrackItem{ItemGUID: splitItem, TakeGUID: splitTake, Position: 10, Length: 20, SourceOffset: 3, PlayRate: 1}
	for name, c := range map[string]struct {
		edit       func(*dawport.TrackItem)
		start, end float64
	}{
		"nothing changed":               {func(*dawport.TrackItem) {}, 14.5, 16},
		"an earlier cut moved it up":    {func(i *dawport.TrackItem) { i.Position = 9.2 }, 13.7, 15.2},
		"its start trimmed":             {func(i *dawport.TrackItem) { i.Position, i.SourceOffset, i.Length = 11, 4, 19 }, 14.5, 16},
		"the left piece of a later cut": {func(i *dawport.TrackItem) { i.Length = 7 }, 14.5, 16},
	} {
		item := now
		c.edit(&item)
		got, cut := trim(item)
		if !got.OK || len(cut) != 1 || cut[0].Start != c.start || cut[0].End != c.end {
			t.Errorf("%s: %+v, sent %+v; want %v to %v", name, got, cut, c.start, c.end)
		}
	}
	stale := fmt.Sprintf(trimMovedSentence, "REAPER")
	for name, edit := range map[string]func(*dawport.TrackItem){
		// Words holding the gap were deleted: the left piece now ends inside it, or before it.
		"the gap was cut":     func(i *dawport.TrackItem) { i.Length = 5 },
		"another take active": func(i *dawport.TrackItem) { i.TakeGUID = "{OTHER}" },
	} {
		item := now
		edit(&item)
		if got, cut := trim(item); got.Refused != stale || got.Code != dawport.CodeStale || len(cut) != 0 {
			t.Errorf("%s: %+v, sent %+v; want the stale refusal and nothing sent", name, got, cut)
		}
	}
	stored = nil
	if got, cut := trim(now); got.Refused != stale || len(cut) != 0 {
		t.Errorf("no finding says where the gap is: %+v, sent %+v", got, cut)
	}
}
