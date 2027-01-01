package main

import (
	"strings"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/coverage"
	"desktop/internal/tracks"
	"desktop/internal/wordtimes"
)

const (
	punchFolder   = "{F0000000-0000-4000-8000-000000000001}"
	punchNarrator = "{A0000000-0000-4000-8000-000000000001}"
	punchHero     = "{B0000000-0000-4000-8000-000000000001}"
)

func punchPtr[T any](v T) *T { return &v }

// Four words of paragraph p1: words 0-1 heard in file n.wav (item 0, the narrator's), word 2 in h.wav (item 1, the hero's), word 3 never heard.
func punchView() coverage.AlignmentView {
	pid := punchPtr("p1")
	return coverage.AlignmentView{
		Items: []coverage.AlignmentItem{{Index: 0, ItemGUID: "n1"}, {Index: 1, ItemGUID: "h1"}},
		Tokens: []coverage.TokenLine{
			{Index: 0, ParagraphID: pid, Word: 0, Item: punchPtr(0), Start: punchPtr(1.0), End: punchPtr(1.5)},
			{Index: 1, ParagraphID: pid, Word: 1, Item: punchPtr(0), Start: punchPtr(1.5), End: punchPtr(2.0)},
			{Index: 2, ParagraphID: pid, Word: 2, Item: punchPtr(1), Start: punchPtr(0.0), End: punchPtr(0.5)},
			{Index: 3, ParagraphID: pid, Word: 3},
		},
	}
}

func punchProject() tracks.Project {
	return tracks.Project{Tracks: []tracks.Track{
		{GUID: punchFolder, Name: "Chapter 1", IsFolder: true},
		{GUID: punchNarrator, Name: "Narrator", Depth: 1, Items: []tracks.Item{{GUID: "n1", SourceFile: "n.wav"}}},
		{GUID: punchHero, Name: "Hero", Depth: 1, Items: []tracks.Item{{GUID: "h1", SourceFile: "h.wav"}}},
	}}
}

func punchState() bridge.TrackState {
	return bridge.TrackState{ChangeCount: 7, Items: []bridge.TrackItem{
		{ItemGUID: "n1", SourceFile: "n.wav", Position: 100, Length: 10, PlayRate: 1, TrackGUID: punchNarrator},
		{ItemGUID: "h1", SourceFile: "h.wav", Position: 300, Length: 5, PlayRate: 1, TrackGUID: punchHero},
	}}
}

func TestBoothPunchFindsTheSpanOnTheTrackThatRecordedIt(t *testing.T) {
	got := boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 0, 1)
	if got.Outcome != wordtimes.PunchFound || got.TrackGUID != punchNarrator || got.TrackName != "Narrator" || *got.Start != 101 || *got.End != 102 {
		t.Fatalf("got %+v, want 101-102 on the narrator", got)
	}
	hero := boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 2, 2)
	if hero.Outcome != wordtimes.PunchFound || hero.TrackGUID != punchHero || *hero.Start != 300 {
		t.Fatalf("got %+v, want the hero's track, where the word was recorded", hero)
	}
}

func TestBoothPunchOnAFlatChapterIsOnThatTrack(t *testing.T) {
	state := punchState()
	for i := range state.Items {
		state.Items[i].TrackGUID = ""
	}
	got := boothPunchFor(punchView(), punchProject(), state, punchNarrator, "p1", 0, 0)
	if got.Outcome != wordtimes.PunchFound || got.TrackGUID != punchNarrator {
		t.Fatalf("got %+v", got)
	}
}

func TestBoothPunchRefusesWithASentenceAndNeverGuesses(t *testing.T) {
	stale := punchView()
	stale.NeedsAlignAgain = true
	for name, tc := range map[string]struct {
		got    BoothPunch
		reason string
	}{
		"two voices":      {boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 1, 2), wordtimes.PunchSeveralVoices},
		"stale alignment": {boothPunchFor(stale, punchProject(), punchState(), punchFolder, "p1", 0, 0), boothPunchStale},
		"no alignment":    {boothPunchFor(coverage.AlignmentView{}, punchProject(), punchState(), punchFolder, "p1", 0, 0), boothPunchNoAlignment},
		"unknown words":   {boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "gone", 0, 1), wordtimes.PunchNoWords},
	} {
		if tc.got.Outcome != wordtimes.PunchRefused || tc.got.Reason != tc.reason || !strings.HasSuffix(tc.got.Message, ".") || tc.got.Start != nil {
			t.Errorf("%s: got %+v, want a refusal %q with a sentence", name, tc.got, tc.reason)
		}
	}
}

func TestBoothPunchOnAWordNobodyRecordedIsAContinue(t *testing.T) {
	got := boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 3, 3)
	if got.Outcome != wordtimes.PunchNeverRecorded || got.TrackGUID != "" {
		t.Fatalf("got %+v", got)
	}
}

func TestContractBoothPunch(t *testing.T) {
	stale := punchView()
	stale.NeedsAlignAgain = true
	contractfile.Check(t, "booth-punch", map[string]any{
		"found":          boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 0, 1),
		"never_recorded": boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 3, 3),
		"several_voices": boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 1, 2),
		"stale":          boothPunchFor(stale, punchProject(), punchState(), punchFolder, "p1", 0, 0),
		"no_alignment":   boothPunchFor(coverage.AlignmentView{}, punchProject(), punchState(), punchFolder, "p1", 0, 0),
		"no_words":       boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "gone", 0, 1),
		"no_daw":         boothPunchRefused(boothPunchNoDAW),
		"not_in_project": boothPunchRefused(wordtimes.PunchNotInProject),
		"chapter_start":  boothPunchTop(punchProject(), punchState(), punchNarrator, nil, nil),
		"not_kept":       boothPunchKept(boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 0, 1), punchNotKept()),
	})
}

// punchNotKept is punchState with REAPER keeping no old audio on any track of the folder.
func punchNotKept() bridge.TrackState {
	state := punchState()
	state.NotKeptGUIDs = []string{punchNarrator, punchHero, punchFolder}
	return state
}

// #5078: a found place says when REAPER would not keep the audio there; another track's setting is not this place's.
func TestBoothPunchSaysWhereTheOldAudioWouldNotBeKept(t *testing.T) {
	found := boothPunchFor(punchView(), punchProject(), punchState(), punchFolder, "p1", 0, 1)
	state := punchState()
	state.NotKeptGUIDs = []string{strings.ToLower(found.TrackGUID)}
	if got := boothPunchKept(found, state); !got.NotKept {
		t.Fatalf("on its track: %+v", got)
	}
	state.NotKeptGUIDs = []string{"{SOME-OTHER-TRACK}"}
	if got := boothPunchKept(found, state); got.NotKept {
		t.Fatalf("another track: %+v", got)
	}
	if got := boothPunchKept(boothPunchRefused(boothPunchNoDAW), punchNotKept()); got.NotKept {
		t.Fatalf("no place: %+v", got)
	}
}

// #5039: the chapter's first word of a chapter with no usable check is the start of its first audio, muted items left out.
func TestBoothPunchTopIsTheStartOfTheTracksFirstAudio(t *testing.T) {
	state := bridge.TrackState{Items: []bridge.TrackItem{
		{ItemGUID: "late", Position: 400, Length: 5},
		{ItemGUID: "muted", Position: 10, Length: 5, Muted: punchPtr(true)},
		{ItemGUID: "first", Position: 100, Length: 10, TrackGUID: punchNarrator},
		{ItemGUID: "other", Position: 50, Length: 5, TrackGUID: punchHero},
	}}
	got := boothPunchTop(punchProject(), state, punchNarrator, nil, nil)
	if got.Outcome != wordtimes.PunchFound || got.Reason != boothPunchChapterStart || got.Start == nil || *got.Start != 100 || *got.End != 110 || got.TrackName != "Narrator" {
		t.Fatalf("got %+v", got)
	}
	if none := boothPunchTop(punchProject(), bridge.TrackState{}, punchNarrator, nil, nil); none.Outcome != wordtimes.PunchNeverRecorded {
		t.Fatalf("no audio: %+v", none)
	}
}

// #5039, host review: a track can hold several chapters told apart by regions, and the top of one is never another's audio.
func TestBoothPunchTopOnATrackOfSeveralChaptersStaysInTheChaptersOwnSpan(t *testing.T) {
	state := bridge.TrackState{Items: []bridge.TrackItem{{ItemGUID: "one", Position: 0, Length: 600}, {ItemGUID: "two", Position: 700, Length: 300}}}
	one, two := tracks.Span{Start: 0, End: 650}, tracks.Span{Start: 690, End: 1010}
	for name, at := range map[string]struct {
		own    *tracks.Span
		others []tracks.Span
		start  float64
	}{
		"its own region":             {&two, []tracks.Span{one}, 700},
		"audio running into it":      {&tracks.Span{Start: 500, End: 1010}, nil, 500},
		"no region, another has one": {nil, []tracks.Span{one}, 700},
	} {
		got := boothPunchTop(punchProject(), state, punchNarrator, at.own, at.others)
		if got.Outcome != wordtimes.PunchFound || *got.Start != at.start {
			t.Fatalf("%s: %+v", name, got)
		}
	}
	if got := boothPunchTop(punchProject(), state, punchNarrator, &tracks.Span{Start: 1200, End: 1800}, []tracks.Span{one, two}); got.Outcome != wordtimes.PunchNeverRecorded {
		t.Fatalf("nothing recorded in its region: %+v", got)
	}
}

// #5039: with no recording check, only the chapter's first word has a place: the start of the chapter's first audio.
func TestBoothPunchTargetWithNoCheckFindsOnlyTheChaptersFirstWord(t *testing.T) {
	f := newTestHostForLocate(t, false)
	chapter := f.chapters[0]
	if _, err := f.host.ChapterTrackSet(chapter, chapterOneTrack); err != nil {
		t.Fatal(err)
	}
	svc := f.host.services()
	paragraphs, err := svc.manuscript.Paragraphs(chapter)
	if err != nil || len(paragraphs) == 0 {
		t.Fatalf("paragraphs: %v %v", paragraphs, err)
	}
	first := paragraphs[0]["id"].(string)
	live := func() (bridge.TrackState, bool) {
		return bridge.TrackState{Items: []bridge.TrackItem{{ItemGUID: "i", Position: 12, Length: 5}}}, true
	}

	got, err := boothPunchIn(svc, live, chapter, first, 0, 3)
	if err != nil || got.Outcome != wordtimes.PunchFound || got.Reason != boothPunchChapterStart || *got.Start != 12 {
		t.Fatalf("first word: %+v %v", got, err)
	}
	for name, at := range map[string]struct {
		paragraph string
		word      int
	}{"a later word": {first, 2}, "another paragraph": {"gone", 0}} {
		if got, err := boothPunchIn(svc, live, chapter, at.paragraph, at.word, at.word); err != nil || got.Reason != boothPunchNoAlignment {
			t.Fatalf("%s: %+v %v", name, got, err)
		}
	}
	// The heading the Booth draws above the first paragraph is the top of the chapter too.
	if got, err := boothPunchIn(svc, live, chapter, boothHeadingTitleID, 0, 1); err != nil || got.Reason != boothPunchChapterStart {
		t.Fatalf("the heading: %+v %v", got, err)
	}
	silent := func() (bridge.TrackState, bool) { return bridge.TrackState{}, false }
	if got, err := boothPunchIn(svc, silent, chapter, first, 0, 3); err != nil || got.Reason != boothPunchNoDAW {
		t.Fatalf("no DAW: %+v %v", got, err)
	}
}

// #5039, design review: on a chapter with several voices the heading is looked up as the first paragraph's first word, and a refusal is its own.
func TestBoothPunchInAFolderLooksTheHeadingUpAsTheFirstWord(t *testing.T) {
	got := boothPunchInFolder(punchView(), false, punchProject(), punchState(), punchFolder, "p1")
	if got.Outcome != wordtimes.PunchFound || got.TrackName != "Narrator" || got.Start == nil || *got.Start != 101 {
		t.Fatalf("checked: %+v", got)
	}
	if got := boothPunchInFolder(punchView(), false, punchProject(), punchState(), punchFolder, "gone"); got.Reason != wordtimes.PunchNoWords {
		t.Fatalf("a first paragraph the check does not hold: %+v", got)
	}
	if got := boothPunchInFolder(coverage.AlignmentView{}, true, punchProject(), punchState(), punchFolder, "p1"); got.Reason != boothPunchNoAlignment {
		t.Fatalf("unchecked: %+v", got)
	}
}
