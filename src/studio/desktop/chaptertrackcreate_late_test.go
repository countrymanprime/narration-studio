package main

import (
	"context"
	"fmt"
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
	// silent answers no read while it is true of the number of creates sent; extra is listed whether or not the create landed.
	silent func(sent int) bool
	extra  []dawport.LiveTrack
}

func (e slowEngine) ReadTracks(context.Context) (dawport.LiveTracks, error) {
	if e.silent != nil && e.silent(len(e.creator.names)) {
		return dawport.LiveTracks{}, bridge.ErrNoAnswer
	}
	tracks := append([]dawport.LiveTrack(nil), e.extra...)
	if e.creator.landed {
		name := e.creator.names[0]
		if len(e.creator.children) == 0 {
			tracks = append(tracks, dawport.LiveTrack{Index: len(tracks), GUID: lateFolderGUID, Name: name})
		} else {
			tracks = append(tracks, dawport.LiveTrack{Index: len(tracks), GUID: lateFolderGUID, Name: name, FolderDelta: 1},
				dawport.LiveTrack{Index: len(tracks) + 1, GUID: lateChildGUID, Name: e.creator.children[0], FolderDelta: -1})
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
	for _, err := range []error{bridge.ErrAnswerLate, fmt.Errorf("%w: %w", bridge.ErrAnswerLate, context.DeadlineExceeded)} {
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

const oldTrackGUID, chapterTwo = "{00000006-0000-4000-8000-000000000006}", "Chapter II: The Pool of Tears"

// A read that fell back to the saved project says nothing of what the create made: nothing is adopted from it, or against it.
func TestAChapterTrackIsNotAdoptedAcrossASilentRead(t *testing.T) {
	old := []dawport.LiveTrack{{Index: 0, GUID: oldTrackGUID, Name: chapterTwo}}
	for name, c := range map[string]struct {
		silent func(int) bool
		extra  []dawport.LiveTrack
		saved  []string
	}{
		"deleted unsaved, silent after the create": {silent: func(sent int) bool { return sent > 0 }, saved: []string{chapterTwo}},
		"an unsaved track, silent before it":       {silent: func(sent int) bool { return sent == 0 }, extra: old},
	} {
		host, ids := newTestHostForChapterMatch(t)
		if c.saved != nil {
			writeRpp(t, host, c.saved...)
		}
		creator := &slowCreator{fakeCreator: fakeCreator{err: bridge.ErrAnswerLate}}
		lister := slowEngine{rpp: filepath.Join(host.config.projectFolder, "Alice.rpp"), creator: creator, silent: c.silent, extra: c.extra}
		if c.saved != nil {
			// The engine lists nothing before the create: the saved track was deleted and not saved.
			lister.extra = nil
		}
		svc := hostWithLiveTracks(host, lister)
		for press := range 2 {
			answer, err := chapterTrackCreateIn(t.Context(), svc, creator, createAvailable(), ids[1], nil)
			if err != nil {
				t.Fatal(err)
			}
			if _, linked := answer.(chapterTrackCreated); linked {
				t.Errorf("%s, press %d: linked a track this app cannot tell it made: %+v", name, press+1, answer)
			}
		}
		if len(creator.names) != 1 {
			t.Errorf("%s: sent %d times, want once", name, len(creator.names))
		}
	}
}

// A track some chapter is linked to meanwhile is that chapter's.
func TestALateTrackLinkedToAnotherChapterIsNotTaken(t *testing.T) {
	press, creator, host := slowCreate(t, bridge.ErrAnswerLate, false)
	press()
	creator.landed = true
	documentID, store, err := mappingContext(host.services())
	if err != nil {
		t.Fatal(err)
	}
	chapters, err := host.manuscript.Chapters()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := store.SetChapter(documentID, chapters[0]["id"].(string), "Chapter I", lateFolderGUID); err != nil {
		t.Fatal(err)
	}
	if got := press(); got["outcome"] != trackCreateRefused {
		t.Fatalf("got %v, want the other chapter's link kept", got)
	}
}
