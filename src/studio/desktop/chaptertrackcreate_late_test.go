package main

import (
	"context"
	"path/filepath"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/dawport"
	"desktop/internal/voicetracks"
)

// #3645: a create REAPER answers late is not a failed create: the track it made is read back and linked, and a second press
// makes no second one.

const lateFolderGUID, lateChildGUID = "{00000004-0000-4000-8000-000000000004}", "{00000005-0000-4000-8000-000000000005}"

// slowCreator answers every create with err; the engine lists the track once landed is set.
type slowCreator struct {
	fakeCreator
	landed   bool
	lands    bool // the create lands before the host reads back
	children []string
}

var _ dawport.FolderTrackCreator = (*slowCreator)(nil)

func (f *slowCreator) CreateTrack(_ context.Context, name string) (dawport.CreatedTrack, error) {
	f.names = append(f.names, name)
	f.landed = f.lands
	return dawport.CreatedTrack{}, f.err
}

func (f *slowCreator) CreateFolderTrack(_ context.Context, name string, children ...string) (dawport.CreatedFolder, error) {
	f.names, f.children = append(f.names, name), children
	f.landed = f.lands
	return dawport.CreatedFolder{}, f.err
}

type slowEngine struct {
	rpp     string
	creator *slowCreator
}

func (e slowEngine) ReadTracks(context.Context) (dawport.LiveTracks, error) {
	var tracks []dawport.LiveTrack
	if e.creator.landed {
		name := e.creator.names[0]
		if len(e.creator.children) == 0 {
			tracks = []dawport.LiveTrack{{Index: 0, GUID: lateFolderGUID, Name: name}}
		} else {
			tracks = []dawport.LiveTrack{{Index: 0, GUID: lateFolderGUID, Name: name, FolderDelta: 1},
				{Index: 1, GUID: lateChildGUID, Name: e.creator.children[0], FolderDelta: -1}}
		}
	}
	return dawport.LiveTracks{ProjectPath: e.rpp, Total: len(tracks), Tracks: tracks}, nil
}

func slowCreate(t *testing.T, err error, lands bool) (func() map[string]any, *slowCreator, *Host) {
	t.Helper()
	host, ids := newTestHostForChapterMatch(t)
	creator := &slowCreator{fakeCreator: fakeCreator{err: err}, lands: lands}
	svc := hostWithLiveTracks(host, slowEngine{rpp: filepath.Join(host.config.projectFolder, "Alice.rpp"), creator: creator})
	return func() map[string]any {
		answer, createErr := chapterTrackCreateIn(t.Context(), svc, creator, createAvailable(), ids[1], nil)
		if createErr != nil {
			t.Fatal(createErr)
		}
		raw, createErr := encodeBinding(answer, nil)
		if createErr != nil {
			t.Fatal(createErr)
		}
		return decodeBinding(t, raw)
	}, creator, host
}

func wantLinked(t *testing.T, got map[string]any) {
	t.Helper()
	link, _ := got["link"].(map[string]any)
	if got["outcome"] != "created" || link["trackGuid"] != lateFolderGUID {
		t.Fatalf("got %v, want the track REAPER made, linked", got)
	}
}

func TestAChapterTrackREAPERMadeButDidNotConfirmIsLinked(t *testing.T) {
	for _, err := range []error{bridge.ErrAnswerLate, bridge.ErrNoAnswer, context.DeadlineExceeded} {
		press, creator, _ := slowCreate(t, err, true)
		wantLinked(t, press())
		if len(creator.names) != 1 {
			t.Fatalf("%v: sent %d times", err, len(creator.names))
		}
	}
}

func TestAChapterFolderREAPERMadeButDidNotConfirmIsLinkedWithItsNarrator(t *testing.T) {
	host, ids := newTestHostForChapterMatch(t)
	setLayout(t, host, voicetracks.LayoutFolders)
	creator := &slowCreator{fakeCreator: fakeCreator{err: bridge.ErrAnswerLate}, lands: true}
	svc := hostWithLiveTracks(host, slowEngine{rpp: filepath.Join(host.config.projectFolder, "Alice.rpp"), creator: creator})
	answer, err := chapterTrackCreateIn(t.Context(), svc, creator, createAvailable(), ids[1], nil)
	if err != nil {
		t.Fatal(err)
	}
	got, ok := answer.(chapterTrackCreated)
	if !ok || got.Voice == nil || got.Voice.GUID != lateChildGUID || got.Track.GUID != lateFolderGUID {
		t.Fatalf("got %+v, want the folder linked with its Narrator", answer)
	}
}

func TestAChapterTrackThatLandsAfterTheWaitIsLinkedByTheNextPressWithNoSecondCreate(t *testing.T) {
	press, creator, _ := slowCreate(t, bridge.ErrAnswerLate, false)
	if got := press(); got["outcome"] != trackCreateRefused {
		t.Fatalf("got %v", got)
	}
	// Still not there: nothing is sent again.
	if got := press(); got["outcome"] != trackCreateRefused || len(creator.names) != 1 {
		t.Fatalf("got %v after %d creates", got, len(creator.names))
	}
	creator.landed = true
	wantLinked(t, press())
	if len(creator.names) != 1 {
		t.Fatalf("sent %d times, want once", len(creator.names))
	}
}

// A command REAPER never read was taken back: nothing can land, so the next press sends it again.
func TestAChapterTrackCommandREAPERNeverReadIsSentAgain(t *testing.T) {
	press, creator, _ := slowCreate(t, bridge.ErrNoAnswer, false)
	press()
	press()
	if len(creator.names) != 2 {
		t.Fatalf("sent %d times, want twice", len(creator.names))
	}
}
