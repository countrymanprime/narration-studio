package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/voicetracks"
)

// #4235: a lane switch on a 17-hour project was slow again. The Booth's lane calls (BoothVoiceSet, BoothVoiceGet, ReadAloudReaperState, the
// Booth's arm) read and hashed the whole saved .rpp each (70 ms and 45 MB at 35,000 items, 10 MB of file) to use only track names and folders,
// which REAPER's own list has. While REAPER answers for the selected project they must not read the file, and must ask REAPER for its list at
// most once a call.

func voiceFolderLive(rpp string) dawport.LiveTracks {
	rows := []dawport.LiveTrack{
		{Index: 0, GUID: voiceFolderTrack, Name: "Chapter 1", FolderDelta: 1},
		{Index: 1, GUID: voiceQueenTrack, Name: "Queen"},
		{Index: 2, GUID: voiceNarratorTrack, Name: "narrator", FolderDelta: -1},
		{Index: 3, GUID: "{22222222-2222-4222-8222-222222222222}", Name: "Chapter II"},
		{Index: 4, GUID: voiceEmptyFolder, Name: "Chapter 2", FolderDelta: 1},
	}
	return dawport.LiveTracks{ProjectPath: rpp, Total: len(rows), Tracks: rows}
}

func TestTheBoothLaneCallsDoNotReadTheSavedProjectWhileREAPERAnswers(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	lister := &countedLister{answer: voiceFolderLive(rpp)}
	svc := hostWithLiveTracks(host, lister)
	recorder := &fakeLaneRecorder{}
	for name, call := range map[string]func() error{
		"BoothVoiceSet": func() error {
			got, err := host.boothVoiceSetIn(context.Background(), svc, recorder, ids[0], voiceQueenTrack)
			if err == nil && got.Outcome != "selected" {
				t.Errorf("BoothVoiceSet answered %+v, want selected", got)
			}
			return err
		},
		"Arm": func() error {
			recorder := &fakeLaneRecorder{}
			got, err := host.dawArmBoothVoiceIn(context.Background(), svc, recorder, ids[0])
			if err == nil && (!got.OK || len(recorder.laneArmed) != 1 || (recorder.laneArmed[0] != voiceNarratorTrack && recorder.laneArmed[0] != voiceQueenTrack)) {
				t.Errorf("Arm answered %+v and armed %v, want one voice of the folder armed", got, recorder.laneArmed)
			}
			return err
		},
		"BoothVoiceGet": func() error { _, err := boothVoiceGetIn(svc, ids[0]); return err },
		"ReadAloudReaperState": func() error {
			_, err := readAloudReaperStateIn(context.Background(), svc, trackStateReaderFrom(svc), ids[0])
			return err
		},
	} {
		reads, listed := savedProjects.reads.Load(), lister.calls.Load()
		if err := call(); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if got := savedProjects.reads.Load() - reads; got != 0 {
			t.Errorf("%s read the saved project %d times, want 0: REAPER's list has every track it uses", name, got)
		}
		if got := lister.calls.Load() - listed; got > 1 {
			t.Errorf("%s asked REAPER for its tracks %d times, want at most one", name, got)
		}
	}
}

// A voice added in REAPER and not saved is a voice of the folder: the list REAPER gives is what the lane calls decide from.
func TestTheBoothLaneCallsSeeAVoiceAddedInREAPERBeforeASave(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	const added = "{AAAAAAAA-0000-4000-8000-0000000000FF}"
	live := voiceFolderLive(rpp)
	live.Tracks[2].FolderDelta = 0
	live.Tracks = append(live.Tracks[:3], append([]dawport.LiveTrack{{Index: 3, GUID: added, Name: "Crowd", FolderDelta: -1}}, live.Tracks[3:]...)...)
	for i := range live.Tracks {
		live.Tracks[i].Index = i
	}
	live.Total = len(live.Tracks)
	svc := hostWithLiveTracks(host, &countedLister{answer: live})
	got, err := host.boothVoiceSetIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0], added)
	if err != nil {
		t.Fatal(err)
	}
	if got.Outcome != "selected" || got.TrackGUID != added {
		t.Fatalf("got %+v, want the unsaved voice chosen", got)
	}
}

// With another project open in REAPER the live list is not this project's: the saved file is read, as before.
func TestTheBoothLaneCallsReadTheSavedProjectWhenREAPERHasAnotherOpen(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	other := voiceFolderLive(filepath.Join(t.TempDir(), "Other.rpp"))
	svc := hostWithLiveTracks(host, &countedLister{answer: other})
	reads := savedProjects.reads.Load()
	got, err := host.boothVoiceSetIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0], voiceQueenTrack)
	if err != nil {
		t.Fatal(err)
	}
	if got.Outcome != "selected" {
		t.Fatalf("got %+v, want the voice chosen from the saved project", got)
	}
	if savedProjects.reads.Load() == reads {
		t.Fatal("the saved project was not read although REAPER has another project open")
	}
}

// A REAPER that cannot answer for this project is asked once a call, not twice: the fallback reads the saved file and sends no second request
// (a REAPER that never answers would cost two waits).
func TestAFallbackToTheSavedProjectAsksREAPERForItsTracksOnce(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	unsaved := voiceFolderLive(rpp)
	unsaved.Unsaved = true
	for name, lister := range map[string]*countedLister{
		"another project": {answer: voiceFolderLive(filepath.Join(t.TempDir(), "Other.rpp"))},
		"unsaved":         {answer: unsaved},
		"no answer":       {err: bridge.ErrNoAnswer},
	} {
		svc := hostWithLiveTracks(host, lister)
		for call, run := range map[string]func() error{
			"BoothVoiceSet": func() error {
				_, err := host.boothVoiceSetIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0], voiceQueenTrack)
				return err
			},
			"BoothVoiceGet": func() error { _, err := boothVoiceGetIn(svc, ids[0]); return err },
			"Arm": func() error {
				_, err := host.dawArmBoothVoiceIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0])
				return err
			},
			"ReaperState": func() error {
				_, err := readAloudReaperStateIn(context.Background(), svc, trackStateReaderFrom(svc), ids[0])
				return err
			},
		} {
			listed, reads := lister.calls.Load(), savedProjects.reads.Load()
			if err := run(); err != nil {
				t.Fatalf("%s, %s: %v", name, call, err)
			}
			if got := lister.calls.Load() - listed; got != 1 {
				t.Errorf("%s, %s asked REAPER for its tracks %d times, want once", name, call, got)
			}
			if savedProjects.reads.Load() == reads {
				t.Errorf("%s, %s did not read the saved project", name, call)
			}
		}
	}
}

// A project folder with no saved .rpp is still the error it was while REAPER answers: the selected file is found before REAPER is asked.
func TestTheBoothLaneCallsStillNeedTheSavedProjectFileToBeThere(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	svc := hostWithLiveTracks(host, &countedLister{answer: voiceFolderLive(rpp)})
	if err := os.Remove(rpp); err != nil {
		t.Fatal(err)
	}
	if got, err := host.boothVoiceSetIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0], voiceQueenTrack); err == nil {
		t.Fatalf("got %+v, want the error for a project folder with no saved project", got)
	}
}

// REAPER writes a GUID in upper case; a link kept in another spelling still finds its folder in REAPER's list.
func TestAChapterLinkInAnotherSpellingStillFindsItsFolderInTheLiveList(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	linkChapter(t, host, ids[0], strings.ToLower(voiceFolderTrack))
	svc := hostWithLiveTracks(host, &countedLister{answer: voiceFolderLive(filepath.Join(host.config.projectFolder, "Alice.rpp"))})
	got, err := host.boothVoiceSetIn(context.Background(), svc, &fakeLaneRecorder{}, ids[0], voiceQueenTrack)
	if err != nil || got.Outcome != "selected" {
		t.Fatalf("got %+v, %v, want the voice chosen", got, err)
	}
}

// #3287: the edits that move audio (ripple, stack, unstack, replace) ask whether the chapter is a folder, which REAPER's list answers, so
// they do not read and hash the saved .rpp for it while REAPER answers.
func TestTheEditsFolderCheckDoesNotReadTheSavedProjectWhileREAPERAnswers(t *testing.T) {
	host, ids := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	rpp := filepath.Join(host.config.projectFolder, "Alice.rpp")
	lister := &countedLister{answer: voiceFolderLive(rpp)}
	svc := hostWithLiveTracks(host, lister)
	reads, listed := savedProjects.reads.Load(), lister.calls.Load()
	if got := chapterFolderTrack(svc, ids[0]); got != voiceFolderTrack {
		t.Fatalf("folder %q, want %q", got, voiceFolderTrack)
	}
	if got := savedProjects.reads.Load() - reads; got != 0 {
		t.Errorf("the folder check read the saved project %d times, want 0", got)
	}
	if got := lister.calls.Load() - listed; got != 1 {
		t.Errorf("the folder check asked REAPER for its tracks %d times, want once", got)
	}
}

// #3287: the record press asks which voices of the chapter's folder are marked as not a voice, which REAPER's list answers too.
func TestTheRecordPressNotVoiceCheckDoesNotReadTheSavedProjectWhileREAPERAnswers(t *testing.T) {
	host, _ := newVoiceFolderHost(t, voicetracks.LayoutFolders)
	if _, err := voicetracks.New(voicetracks.Config{Project: host.config.projectFolder}).SetNotVoice(voiceQueenTrack, true); err != nil {
		t.Fatal(err)
	}
	svc := hostWithLiveTracks(host, &countedLister{answer: voiceFolderLive(filepath.Join(host.config.projectFolder, "Alice.rpp"))})
	reads := savedProjects.reads.Load()
	if got := notVoiceTracksUnder(svc, voiceFolderTrack); len(got) != 1 || got[0] != voiceQueenTrack {
		t.Fatalf("not-voice tracks %v, want %s", got, voiceQueenTrack)
	}
	if got := savedProjects.reads.Load() - reads; got != 0 {
		t.Errorf("the not-voice check read the saved project %d times, want 0", got)
	}
}
