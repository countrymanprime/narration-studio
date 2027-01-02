package main

import (
	"context"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport"
	"desktop/internal/tracks"
)

func TestChapterNewerTakeGolden(t *testing.T) {
	contractfile.Check(t, "chapter-newer-take", chapterNewerTake{Newer: true})
}

// A take recorded since the last save plays a file the saved project has no take of (#3307); an edit of saved audio does not.
func TestAFileTheSavedProjectLacksIsANewerTake(t *testing.T) {
	saved := tracks.Project{Tracks: []tracks.Track{{Items: []tracks.Item{{SourceFile: "Media/one.wav", Takes: []tracks.Take{{SourceFile: "Media/two.wav"}}}}}}}
	for name, c := range map[string]struct {
		live []string
		want bool
	}{
		"nothing on the track":            {nil, false},
		"the saved file, by another path": {[]string{`C:\Book\Media\ONE.wav`}, false},
		"another take of a saved item":    {[]string{"/book/media/two.wav"}, false},
		"a file saved nowhere":            {[]string{"/book/media/one.wav", "/book/media/three.wav"}, true},
	} {
		live := map[string]bool{}
		for _, file := range c.live {
			live[file] = true
		}
		if got := holdsUnsavedFile(live, saved); got != c.want {
			t.Errorf("%s: %v, want %v", name, got, c.want)
		}
	}
}

// Nothing is claimed where the DAW cannot be asked: no support, no reader, no link, a list cut short.
func TestChapterNewerTakeClaimsNothingItDidNotSee(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	svc := host.services()
	newTake := &fakeTrackStates{state: bridge.TrackState{Items: []bridge.TrackItem{{SourceFile: "not-saved-anywhere.wav"}}}}
	cut := &fakeTrackStates{state: bridge.TrackState{ItemsTotal: 2, Items: newTake.state.Items}}
	on := dawport.Support{Available: true}
	ctx := context.Background()
	if !host.chapterNewerTakeIn(ctx, svc, on, newTake, ids[0]).Newer {
		t.Fatal("a file saved nowhere was not told")
	}
	for name, got := range map[string]chapterNewerTake{
		"no support":       host.chapterNewerTakeIn(ctx, svc, dawport.Support{}, newTake, ids[0]),
		"no reader":        host.chapterNewerTakeIn(ctx, svc, on, nil, ids[0]),
		"an unlinked one":  host.chapterNewerTakeIn(ctx, svc, on, newTake, ids[1]),
		"a list cut short": host.chapterNewerTakeIn(ctx, svc, on, cut, ids[0]),
	} {
		if got.Newer {
			t.Errorf("%s: claimed a newer take", name)
		}
	}
}
