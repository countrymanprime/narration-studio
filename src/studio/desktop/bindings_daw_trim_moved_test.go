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

// #4585: the gap is trimmed where the page listed it, or not at all: the page records the cut at those times.
func TestAListedGapIsTrimmedOnlyWhereItsAudioStillIs(t *testing.T) {
	stored := []findings.Finding{listedGap(t)}
	trim := func(item dawport.TrackItem) (dawport.Result, []dawport.DeleteRangeRequest) {
		items := []dawport.TrackItem{item}
		role := &fakeRangeCutter{answer: trimInREAPER()}
		got, err := dawTrimRangeInFolder(t.Context(), "REAPER", available(), role, splitTrack(&items, nil, nil),
			gapCheckOf("REAPER", "c-0001", stored, nil), "", "c-0001", splitItem, 14.5, 16, 12)
		if err != nil {
			t.Fatal(err)
		}
		return got, role.cut
	}
	now := dawport.TrackItem{ItemGUID: splitItem, TakeGUID: splitTake, Position: 10, Length: 20, SourceOffset: 3, PlayRate: 1}
	for name, edit := range map[string]func(*dawport.TrackItem){
		"nothing changed":               func(*dawport.TrackItem) {},
		"its start trimmed in place":    func(i *dawport.TrackItem) { i.Position, i.SourceOffset, i.Length = 11, 4, 19 },
		"the left piece of a later cut": func(i *dawport.TrackItem) { i.Length = 7 },
	} {
		item := now
		edit(&item)
		if got, cut := trim(item); !got.OK || len(cut) != 1 || cut[0].Start != 14.5 || cut[0].End != 16 {
			t.Errorf("%s: %+v, sent %+v", name, got, cut)
		}
	}
	stale := fmt.Sprintf(trimMovedSentence, "REAPER")
	refused := func(name string, item dawport.TrackItem) {
		if got, cut := trim(item); got.Refused != stale || got.Code != dawport.CodeStale || len(cut) != 0 {
			t.Errorf("%s: %+v, sent %+v; want the stale refusal and nothing sent", name, got, cut)
		}
	}
	for name, edit := range map[string]func(*dawport.TrackItem){
		"an earlier cut moved it up": func(i *dawport.TrackItem) { i.Position = 9.2 },
		// Words holding the gap were deleted: the left piece now ends inside it, or before it.
		"the gap was cut":     func(i *dawport.TrackItem) { i.Length = 5 },
		"another take active": func(i *dawport.TrackItem) { i.TakeGUID = "{OTHER}" },
	} {
		item := now
		edit(&item)
		refused(name, item)
	}
	// Parts that overlap (a crossfade) have no place of their own, so the finding says nothing.
	overlapping := listedGap(t)
	overlapping.Evidence["parts"] = append(overlapping.Evidence["parts"].([]any), overlapping.Evidence["parts"].([]any)[0])
	stored = []findings.Finding{overlapping}
	refused("overlapping parts", now)
	stored = nil
	refused("no finding says where the gap is", now)
}

// #5168: a breath finding has no parts; its place in the source file is on its time range.
func TestAListedBreathIsTrimmedOnlyWhereItsAudioStillIs(t *testing.T) {
	sourceStart, sourceEnd := 7.5, 7.9
	breath := findings.Finding{
		Source:     findings.Source{ItemGUID: splitItem, TakeGUID: splitTake},
		Manuscript: &findings.Manuscript{ChapterID: "c-0001"},
		TimeRange:  &findings.TimeRange{Start: 14.5, End: 14.9, SourceStart: &sourceStart, SourceEnd: &sourceEnd},
		Evidence:   map[string]any{"class": "breath"},
	}
	check := gapCheckOf("REAPER", "c-0001", []findings.Finding{breath}, nil)
	item := dawport.TrackItem{ItemGUID: splitItem, TakeGUID: splitTake, Position: 10, Length: 20, SourceOffset: 3, PlayRate: 1}
	if got := check([]dawport.TrackItem{item}, splitItem, 14.5, 14.9); got != nil {
		t.Fatalf("an unmoved breath was refused: %+v", got)
	}
	moved := item
	moved.Position = 9.2
	if got := check([]dawport.TrackItem{moved}, splitItem, 14.5, 14.9); got == nil {
		t.Fatal("a breath whose audio moved was not refused")
	}
}
