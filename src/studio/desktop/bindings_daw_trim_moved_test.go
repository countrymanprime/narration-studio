package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"testing"

	"desktop/internal/contractfile"
	"desktop/internal/dawport"
	"desktop/internal/editing"
	"desktop/internal/findings"
	"desktop/internal/tracks"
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

// #5176: after a cut splits the item, the later listed audio is on a new item, moved up; it is found by its file and trimmed there.
func TestAListedStretchIsFollowedToThePieceThatPlaysItNow(t *testing.T) {
	stored := listedGap(t)
	stored.Source.File = "c1.wav"
	stretches := listedStretches([]findings.Finding{stored}, "c-0001")
	// Listed at 14 to 16 (source 7 to 9). A 2 s cut before it left the right piece at 11 s, playing from source 6.
	left := dawport.TrackItem{ItemGUID: splitItem, TakeGUID: splitTake, SourceFile: "c1.wav", Position: 10, Length: 1, SourceOffset: 3, PlayRate: 1}
	right := dawport.TrackItem{ItemGUID: "{NEW}", TakeGUID: "{NEWTAKE}", SourceFile: "c1.wav", Position: 11, Length: 10, SourceOffset: 6, PlayRate: 1}
	asked := DawGap{ItemID: splitItem, Start: 14.5, End: 16}

	got, ok := locateGap([]dawport.TrackItem{left, right}, stretches, nil, asked)
	if want := (DawGap{ItemID: "{NEW}", Start: 12.5, End: 14}); !ok || got != want {
		t.Fatalf("located %+v %v, want %+v", got, ok, want)
	}
	check := gapCheckOf("REAPER", "c-0001", []findings.Finding{stored}, nil)
	if refused := check([]dawport.TrackItem{left, right}, got.ItemID, got.Start, got.End); refused != nil {
		t.Fatalf("the followed place was refused: %+v", refused)
	}
	if check([]dawport.TrackItem{left, right}, got.ItemID, got.Start+1, got.End+1) == nil {
		t.Fatal("other audio of the piece was not refused")
	}

	cut := right
	cut.SourceOffset, cut.Length = 8.5, 5
	if place, ok := locateGap([]dawport.TrackItem{left, cut}, stretches, nil, asked); ok {
		t.Errorf("audio partly cut was placed at %+v", place)
	}
	twice := right
	twice.ItemGUID, twice.Position = "{COPY}", 40
	if place, ok := locateGap([]dawport.TrackItem{left, right, twice}, stretches, nil, asked); ok {
		t.Errorf("audio two items play was placed at %+v", place)
	}
	other := right
	other.SourceFile = "c2.wav"
	if place, ok := locateGap([]dawport.TrackItem{left, other}, stretches, nil, asked); ok {
		t.Errorf("another file's audio was placed at %+v", place)
	}
}

// A read that cannot be made leaves each gap as asked, for DawTrimRange to refuse in its own words.
func TestLocateGapsAnswersTheAskedPlacesWhereThereIsNoTrackToRead(t *testing.T) {
	asked := DawGap{ItemID: splitItem, Start: 14.5, End: 16}
	got := dawLocateGapsIn(t.Context(), nil, nil, nil, "c-0001", []DawGap{asked})
	if len(got.Places) != 1 || got.Places[0] == nil || *got.Places[0] != asked {
		t.Fatalf("%+v", got)
	}
}

func TestLocateGapsPayloadIsTheContract(t *testing.T) {
	stored := listedGap(t)
	stored.Source.File = "c1.wav"
	items := []dawport.TrackItem{{ItemGUID: "{NEW}", TakeGUID: "{NEWTAKE}", SourceFile: "c1.wav", Position: 11, Length: 10, SourceOffset: 6, PlayRate: 1}}
	got := dawLocateGapsIn(t.Context(), splitTrack(&items, nil, nil), []findings.Finding{stored}, nil, "c-0001",
		[]DawGap{{ItemID: splitItem, Start: 14.5, End: 16}, {ItemID: splitItem, Start: 30, End: 31}})
	raw, err := encodeBinding(got, nil)
	if err != nil {
		t.Fatal(err)
	}
	contractfile.Check(t, "daw-gap-places", json.RawMessage(raw))
}

// A read that fails is said, so the page does not take old places for where the audio is now.
func TestLocateGapsSaysWhenTheTrackCouldNotBeRead(t *testing.T) {
	failed := splitTrack(new([]dawport.TrackItem), nil, errors.New("no answer"))
	got := dawLocateGapsIn(t.Context(), failed, nil, nil, "c-0001", []DawGap{{ItemID: splitItem, Start: 14.5, End: 16}})
	if !got.Unread || got.Places[0] == nil {
		t.Fatalf("%+v", got)
	}
}

// A piece split since the save, of a file whose saved takes start their sections apart: where it starts in the file is not
// known, so nothing is placed or cut there.
func TestAPieceWhoseSectionIsNotKnownIsNeitherFollowedNorCut(t *testing.T) {
	stored := listedGap(t)
	stored.Source.File = "c1.wav"
	stretches := listedStretches([]findings.Finding{stored}, "c-0001")
	project := tracks.Project{Tracks: []tracks.Track{{Items: []tracks.Item{{Takes: []tracks.Take{
		{GUID: splitTake, SourceFile: "c1.wav", Section: &tracks.SectionOffsets{StartPos: 100}},
		{GUID: "{WHOLE}", SourceFile: "c1.wav"},
	}}}}}}
	section := knownSections(project.KnownSectionStarts())
	left := dawport.TrackItem{ItemGUID: splitItem, TakeGUID: splitTake, SourceFile: "c1.wav", Position: 10, Length: 1, SourceOffset: 3, PlayRate: 1}
	piece := dawport.TrackItem{ItemGUID: "{NEW}", TakeGUID: "{NEWTAKE}", SourceFile: "c1.wav", Position: 11, Length: 200, SourceOffset: 6, PlayRate: 1}
	items := []dawport.TrackItem{left, piece}
	if place, ok := locateGap(items, stretches, section, DawGap{ItemID: splitItem, Start: 14.5, End: 16}); ok {
		t.Errorf("placed by a guess at %+v", place)
	}
	check := gapCheckOf("REAPER", "c-0001", []findings.Finding{stored}, section)
	if check(items, "{NEW}", 112.5, 114) == nil {
		t.Error("a cut placed by a guess was not refused")
	}
}
