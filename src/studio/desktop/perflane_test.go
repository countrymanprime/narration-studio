package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"desktop/internal/dawport"
	"desktop/internal/persist"
	"desktop/internal/project"
	"desktop/internal/voicetracks"
)

// perfLaneEnv turns TestPrintTheBoothLaneSwitchCost on, over the book NARRATION_PERF_BOOK names (#4235).
const perfLaneEnv = "NARRATION_PERF_LANE"

// rppLister answers REAPER's track list the way tracks_read.lua does: every track's GUID, name and folder depth, and no item.
type rppLister struct {
	rpp   string
	calls atomic.Int64
	rows  []dawport.LiveTrack
}

func (l *rppLister) ReadTracks(context.Context) (dawport.LiveTracks, error) {
	l.calls.Add(1)
	return dawport.LiveTracks{ProjectPath: l.rpp, Total: len(l.rows), Tracks: l.rows}, nil
}

// laneBook is the seeded book with its first chapter's track made a folder of two voices, as a Voice folders project has it.
func laneBook(t *testing.T, book string) (dir string, voices []string) {
	t.Helper()
	dir = t.TempDir()
	if err := os.CopyFS(dir, os.DirFS(book)); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "Book.rpp")
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(raw)
	next := "\n  <TRACK " + perfGUID(2) + "\n"
	cut := strings.Index(text, next)
	if cut < 0 {
		t.Fatalf("%s has no second chapter track", path)
	}
	voices = []string{"{B0000000-0000-4000-8000-000000000001}", "{B0000000-0000-4000-8000-000000000002}"}
	head := strings.Replace(text[:cut+1], "ISBUS 0 0", "ISBUS 1 1", 1)
	for i, guid := range voices {
		depth := "0 0"
		if i == len(voices)-1 {
			depth = "2 -1"
		}
		head += fmt.Sprintf("  <TRACK %s\n    TRACKID %s\n    NAME \"Voice %d\"\n    ISBUS %s\n  >\n", guid, guid, i+1, depth)
	}
	if err := os.WriteFile(path, []byte(head+text[cut+1:]), 0o600); err != nil {
		t.Fatal(err)
	}
	// The book's project link names its own folder's Book.rpp: point it at the copy's.
	manifest, _, err := project.Load(nil, dir)
	if err != nil {
		t.Fatal(err)
	}
	link, err := project.BuildDawLink(dir, path)
	if err != nil {
		t.Fatal(err)
	}
	manifest.DawProjectFile = &link
	if err := manifest.Save(dir); err != nil {
		t.Fatal(err)
	}
	return dir, voices
}

// TestPrintTheBoothLaneSwitchCost times the host half of choosing a Booth voice (BoothVoiceSet while stopped) on a seeded book: the call
// that arms the lane. It prints, for the first switch and the median of the next ones, the time, the saved project's file reads and
// decodes, the REAPER track-list requests and the arm requests, and the project file's size. REAPER's own item reads are the bridge
// script's (tracks_read lists no item), so the host's counts are what a switch can cost in file reads.
func TestPrintTheBoothLaneSwitchCost(t *testing.T) {
	book := os.Getenv(perfBookDirEnv)
	if book == "" || os.Getenv(perfLaneEnv) == "" {
		t.Skipf("set %s to a seeded book and %s=1 to time a lane switch", perfBookDirEnv, perfLaneEnv)
	}
	dir, voices := laneBook(t, book)
	host := freshPerfHost(t, dir)
	host.reachability = liveReachability()
	host.boothVoices = newBoothVoiceChoices()
	rpp := filepath.Join(dir, "Book.rpp")
	linkChapter(t, host, perfChapterID(0), perfGUID(1))
	if _, err := voicetracks.New(voicetracks.Config{Project: dir}).SetLayout(voicetracks.LayoutFolders); err != nil {
		t.Fatal(err)
	}
	saved, err := readProject(rpp)
	if err != nil {
		t.Fatal(err)
	}
	lister := &rppLister{rpp: rpp}
	for i, track := range saved.Tracks {
		delta := -track.Depth
		if i+1 < len(saved.Tracks) {
			delta = saved.Tracks[i+1].Depth - track.Depth
		}
		lister.rows = append(lister.rows, dawport.LiveTrack{Index: i, GUID: track.GUID, Name: track.Name, FolderDelta: delta})
	}
	items := 0
	for _, track := range saved.Tracks {
		items += len(track.Items)
	}
	svc := hostWithLiveTracks(host, lister)
	recorder := &fakeLaneRecorder{}
	type cost struct {
		elapsed            time.Duration
		fileReads, decodes int64
		listerCalls, arms  int
		allocatedMB        float64
		answerOutcome      string
		answerArmed        bool
	}
	switchTo := func(guid string) cost {
		reads, listed, armed := savedProjects.reads.Load(), lister.calls.Load(), len(recorder.laneArmed)
		decodes, _ := persist.Work()
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		started := time.Now()
		got, err := host.boothVoiceSetIn(context.Background(), svc, recorder, perfChapterID(0), guid)
		elapsed := time.Since(started)
		runtime.ReadMemStats(&after)
		if err != nil {
			t.Fatal(err)
		}
		nowDecodes, _ := persist.Work()
		return cost{elapsed, savedProjects.reads.Load() - reads, nowDecodes - decodes, int(lister.calls.Load() - listed), len(recorder.laneArmed) - armed,
			float64(after.TotalAlloc-before.TotalAlloc) / 1e6, got.Outcome + " " + got.Reason + " " + got.Message, got.Armed}
	}
	first := switchTo(voices[0])
	var warm []cost
	for i := range 9 {
		warm = append(warm, switchTo(voices[(i+1)%2]))
	}
	slices.SortFunc(warm, func(a, b cost) int { return int(a.elapsed - b.elapsed) })
	median := warm[len(warm)/2]
	// What the page asks after the answer: the voice the host holds (BoothVoiceGet) and REAPER's arms (ReadAloudReaperState).
	type after struct {
		name string
		call func() error
	}
	var afterRows strings.Builder
	for _, read := range []after{
		{"BoothVoiceGet", func() error { _, err := boothVoiceGetIn(svc, perfChapterID(0)); return err }},
		{"ReadAloudReaperState", func() error {
			_, err := readAloudReaperStateIn(context.Background(), svc, trackStateReaderFrom(svc), perfChapterID(0))
			return err
		}},
	} {
		reads, listed := savedProjects.reads.Load(), lister.calls.Load()
		started := time.Now()
		if err := read.call(); err != nil {
			t.Fatal(err)
		}
		fmt.Fprintf(&afterRows, "| after: %s | %.1f | %d | | %d | | | |\n", read.name, ms(time.Since(started)), savedProjects.reads.Load()-reads, lister.calls.Load()-listed)
	}
	info, _ := os.Stat(rpp)
	fmt.Printf("\nLane switch on %s: %d tracks, %d items, Book.rpp %.1f MB\n\n| Switch | ms | Project file reads | Decodes | Track-list requests | Arm requests | Allocated, MB | Answer |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n", book, len(saved.Tracks), items, float64(info.Size())/1e6)
	for _, row := range []struct {
		name string
		c    cost
	}{{"first", first}, {"warm median of 9", median}} {
		fmt.Printf("| %s | %.1f | %d | %d | %d | %d | %.1f | %s armed=%v |\n", row.name, ms(row.c.elapsed), row.c.fileReads, row.c.decodes, row.c.listerCalls, row.c.arms, row.c.allocatedMB, row.c.answerOutcome, row.c.answerArmed)
	}
	fmt.Print(afterRows.String())
}
