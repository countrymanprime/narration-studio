package main

import (
	"testing"

	"desktop/internal/tracks"
)

// Takes cut from one recording are many and its file is one: a read of the cached parse asks the disk about each file once, and
// asks again on the next read, since a file can go without the project changing (issue 3807).
func TestEachSourceFileIsAskedAboutOnceACall(t *testing.T) {
	asked := map[string]int{}
	real := sourceAvailable
	t.Cleanup(func() { sourceAvailable = real })
	sourceAvailable = func(file string) bool { asked[file]++; return file == "there.wav" }
	take := func(file string) tracks.Item {
		return tracks.Item{SourceFile: file, Takes: []tracks.Take{{SourceFile: file}, {SourceFile: "gone.wav"}}}
	}
	project := tracks.Project{Tracks: []tracks.Track{{Items: []tracks.Item{take("there.wav"), take("there.wav")}}, {Items: []tracks.Item{take("there.wav")}}}}
	for call := 1; call <= 2; call++ {
		got := withCurrentSources(project)
		item := got.Tracks[1].Items[0]
		if !item.SourceAvailable || !item.Takes[0].SourceAvailable || item.Takes[1].SourceAvailable {
			t.Fatalf("availability = %+v", item)
		}
		if asked["there.wav"] != call || asked["gone.wav"] != call {
			t.Fatalf("after %d calls the disk was asked %v", call, asked)
		}
	}
}
