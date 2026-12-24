package main

import (
	"context"
	"desktop/internal/creditsid"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport"
	"desktop/internal/dawport/dawporttest"
)

// fakeTrackStates stands in for bridge.Actions.ChapterTrackState (whose own tests drive a fake REAPER through the file
// protocol, and the Lua harness the command): it records the GUIDs asked about and answers what the test set.
type fakeTrackStates struct {
	asked []string
	state bridge.TrackState
	err   error
}

func (f *fakeTrackStates) ChapterTrackState(_ context.Context, guid string) (bridge.TrackState, error) {
	f.asked = append(f.asked, guid)
	state := f.state
	state.TrackGUID = guid
	return state, f.err
}

const readAloudTrack = "{11111111-1111-4111-8111-111111111111}"

// newReadAloudReaperHost is chaptermatch_test.go's Alice project, connected to REAPER (a live heartbeat), with the first
// chapter linked to its track. It returns the host and the chapters' ids.
func newReadAloudReaperHost(t *testing.T) (*Host, []string) {
	t.Helper()
	host, ids := newTestHostForChapterMatch(t)
	linkChapter(t, host, ids[0], readAloudTrack)
	host.reachability = liveReachability()
	host.navigation = &findingNavigation{navigator: &fakeNavigator{}}
	return host, ids
}

func readState(t *testing.T, host *Host, reader trackStateReader, chapterID string) readAloudReaperState {
	t.Helper()
	state, err := readAloudReaperStateIn(context.Background(), host.services(), reader, chapterID)
	if err != nil {
		t.Fatal(err)
	}
	return state
}

func TestTheChaptersTrackTheOnlyOneArmedIsReady(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	reader := &fakeTrackStates{state: bridge.TrackState{TrackArmed: true, ArmedCount: 1}}

	state := readState(t, host, reader, ids[0])

	if state.Status != readAloudReady || state.TrackGUID != readAloudTrack || state.ArmedCount == nil || *state.ArmedCount != 1 {
		t.Fatalf("state = %+v", state)
	}
	if len(reader.asked) != 1 || reader.asked[0] != readAloudTrack {
		t.Fatalf("asked REAPER about %v, want the linked track", reader.asked)
	}
}

func TestTheArmsDecideTheStatus(t *testing.T) {
	cases := []struct {
		name     string
		state    bridge.TrackState
		want     string
		contains string
	}{
		{"nothing armed", bridge.TrackState{}, readAloudNotArmed, "is not armed"},
		{"another track armed", bridge.TrackState{ArmedCount: 1}, readAloudOtherArmed, "Another track is armed"},
		{"another two armed", bridge.TrackState{ArmedCount: 2}, readAloudSeveralArmed, "2 tracks are armed"},
		{"this and another armed", bridge.TrackState{TrackArmed: true, ArmedCount: 2}, readAloudSeveralArmed, "2 tracks are armed"},
		{"recording on this chapter's lane", bridge.TrackState{TrackArmed: true, ArmedCount: 1, Recording: true, PlayState: 5, Playing: true}, readAloudRecordingHere, "is recording on the track"},
		{"recording on another lane", bridge.TrackState{ArmedCount: 1, Recording: true, PlayState: 5, Playing: true}, readAloudRecordingElsewhere, "already recording"},
		{"recording with several armed", bridge.TrackState{TrackArmed: true, ArmedCount: 2, Recording: true, PlayState: 5, Playing: true}, readAloudRecordingElsewhere, "already recording"},
		{"recording with nothing armed", bridge.TrackState{Recording: true, PlayState: 5, Playing: true}, readAloudRecordingElsewhere, "already recording"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)

			state := readState(t, host, &fakeTrackStates{state: c.state}, ids[0])

			if state.Status != c.want || !strings.Contains(state.Message, c.contains) {
				t.Fatalf("state = %+v, want %s saying %q", state, c.want, c.contains)
			}
		})
	}
}

func TestAChapterWithNoLinkNeverAsksREAPER(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	reader := &fakeTrackStates{}

	unlinked := readState(t, host, reader, ids[1])

	if unlinked.Status != readAloudNoLink || unlinked.Reason != readAloudUnlinked || !strings.Contains(unlinked.Message, "audio engine panel") {
		t.Fatalf("unlinked = %+v", unlinked)
	}
	if len(reader.asked) != 0 {
		t.Fatalf("asked REAPER about %v for a chapter with no link", reader.asked)
	}
}

func TestATrackGoneFromTheProjectIsNoLink(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)

	state := readState(t, host, &fakeTrackStates{err: &bridge.TrackStaleError{GUID: readAloudTrack}}, ids[0])

	if state.Status != readAloudNoLink || state.Reason != readAloudTrackMissing {
		t.Fatalf("state = %+v", state)
	}
}

func TestWithoutAnAnsweringREAPERTheStateIsUnavailableAndSaysWhy(t *testing.T) {
	cases := []struct {
		name   string
		setup  func(*Host)
		err    error
		reason string
	}{
		{"standalone", func(h *Host) { h.navigation = &findingNavigation{standalone: true} }, nil, reaperStandalone},
		{"heartbeat gone quiet", func(h *Host) { h.reachability = nil }, nil, reaperNotRunning},
		{"no answer", nil, bridge.ErrNoAnswer, reaperNotRunning},
		{"anything else", nil, errors.New("disk full"), refusedFailed},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			host, ids := newReadAloudReaperHost(t)
			if c.setup != nil {
				c.setup(host)
			}
			reader := &fakeTrackStates{err: c.err}

			state := readState(t, host, reader, ids[0])

			if state.Status != readAloudUnavailable || state.Reason != c.reason || state.Message == "" {
				t.Fatalf("state = %+v, want unavailable/%s", state, c.reason)
			}
			if c.err == nil && len(reader.asked) != 0 {
				t.Fatalf("asked REAPER %v without a heartbeat", reader.asked)
			}
		})
	}
}

func TestANilReaderIsStandalone(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)

	state := readState(t, host, nil, ids[0])

	if state.Status != readAloudUnavailable || state.Reason != reaperStandalone {
		t.Fatalf("state = %+v", state)
	}
}

// The opening and closing credits are read and recorded like a chapter, so a credits row linked to a track reads as one: it is never
// refused as "not part of the current manuscript".
func TestACreditsRowLinkedToATrackIsReadLikeAChapter(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	for _, kind := range []string{"opening", "closing"} {
		id := creditsid.ID(kind)
		linkChapter(t, host, id, readAloudTrack)
		reader := &fakeTrackStates{state: bridge.TrackState{ArmedCount: 1, TrackArmed: true}}

		state, err := readAloudReaperStateIn(context.Background(), host.services(), reader, id)

		if err != nil {
			t.Fatalf("%s credits: %v", kind, err)
		}
		if state.Status == readAloudUnavailable || state.TrackGUID != readAloudTrack || len(reader.asked) != 1 {
			t.Fatalf("%s credits: state = %+v, asked %v", kind, state, reader.asked)
		}
	}
}

func TestAChapterTheManuscriptDoesNotHaveIsAnError(t *testing.T) {
	host, _ := newReadAloudReaperHost(t)
	if _, err := readAloudReaperStateIn(context.Background(), host.services(), &fakeTrackStates{}, "no-such-chapter"); err == nil {
		t.Fatal("answered for a chapter the manuscript does not have")
	}
}

func TestReadAloudReaperStateBindingAnswersJSON(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	raw, err := host.ReadAloudReaperState(ids[0])
	if err != nil {
		t.Fatal(err)
	}
	var state readAloudReaperState
	if err := json.Unmarshal([]byte(raw), &state); err != nil {
		t.Fatal(err)
	}
	if state.Status != readAloudUnavailable || state.Reason != reaperStandalone { // no bridge.Actions on a test host
		t.Fatalf("state = %+v", state)
	}
}

// The armed tracks are named when REAPER named all of them (#3429): the Booth follows a lane armed in REAPER by hand with them, and never from
// a list REAPER cut short, where it would be guessing.
func TestTheArmedTracksAreNamedOnlyWhenAllOfThemAre(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	a, b := "{AAAAAAAA-0000-4000-8000-0000000000B7}", "{AAAAAAAA-0000-4000-8000-0000000000B8}"
	// The most the bridge lists (ARMED_LIST_LIMIT in narration_track_state.lua): with 32 armed, all 32 are named and reach the page.
	full := make([]string, 32)
	for i := range full {
		full[i] = fmt.Sprintf("{AAAAAAAA-0000-4000-8000-%012d}", i)
	}
	for name, row := range map[string]struct {
		state bridge.TrackState
		want  []string
	}{
		"another track armed":   {bridge.TrackState{ArmedCount: 1, ArmedGUIDs: []string{a}}, []string{a}},
		"two armed":             {bridge.TrackState{ArmedCount: 2, TrackArmed: true, ArmedGUIDs: []string{a, b}}, []string{a, b}},
		"a list cut short":      {bridge.TrackState{ArmedCount: 40, ArmedGUIDs: []string{a, b}}, nil},
		"exactly 32, all named": {bridge.TrackState{ArmedCount: 32, ArmedGUIDs: full}, full},
		"none armed":            {bridge.TrackState{}, nil},
		"an older script":       {bridge.TrackState{ArmedCount: 1}, nil},
	} {
		if got := readState(t, host, &fakeTrackStates{state: row.state}, ids[0]).ArmedTrackGUIDs; !slices.Equal(got, row.want) {
			t.Errorf("%s: ArmedTrackGUIDs = %q, want %q", name, got, row.want)
		}
	}
}

// The binding's answers, pinned for the UI's schema: one of each status and reason.
func TestContractReadAloudReaperStates(t *testing.T) {
	host, ids := newReadAloudReaperHost(t)
	answers := map[string]readAloudReaperState{}
	for name, reader := range map[string]*fakeTrackStates{
		"ready":               {state: bridge.TrackState{TrackArmed: true, ArmedCount: 1}},
		"not_armed":           {state: bridge.TrackState{}},
		"other_armed":         {state: bridge.TrackState{ArmedCount: 1}},
		"other_armed_named":   {state: bridge.TrackState{ArmedCount: 1, ArmedGUIDs: []string{"{AAAAAAAA-0000-4000-8000-0000000000B7}"}}},
		"several_armed_named": {state: bridge.TrackState{TrackArmed: true, ArmedCount: 2, ArmedGUIDs: []string{"{AAAAAAAA-0000-4000-8000-0000000000B7}", "{AAAAAAAA-0000-4000-8000-0000000000B8}"}}},
		"several_armed":       {state: bridge.TrackState{TrackArmed: true, ArmedCount: 3}},
		"recording_elsewhere": {state: bridge.TrackState{ArmedCount: 1, Recording: true, Playing: true, PlayState: 5}},
		"recording_here":      {state: bridge.TrackState{TrackArmed: true, ArmedCount: 1, Recording: true, Playing: true, PlayState: 5}},
		"track_missing":       {err: &bridge.TrackStaleError{GUID: readAloudTrack}},
	} {
		answers[name] = readState(t, host, reader, ids[0])
	}
	answers["no_link"] = readState(t, host, &fakeTrackStates{}, ids[1])
	contractfile.Check(t, "read-aloud-reaper-states", answers)
}

// TestTrackStateReaderFromComesFromTheResolver checks that the Track state role comes from the resolver:
// ReadAloudReaperState and TeleprompterReaperInput both source their reader
// through trackStateReaderFrom, which asks svc.dawPortResolver for the Track state role instead of holding
// svc.actions directly.
func TestTrackStateReaderFromComesFromTheResolver(t *testing.T) {
	fake := dawporttest.NewFake(dawport.KindREAPER, dawporttest.Levels(dawport.Supported))
	resolver := dawport.NewResolver(dawport.ResolverConfig{
		Adapter: fake,
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})

	reader := trackStateReaderFrom(hostServices{dawPortResolver: resolver})
	if reader == nil {
		t.Fatal("no reader from a resolver with a live adapter")
	}
	if _, err := reader.ChapterTrackState(context.Background(), "guid"); err != nil {
		t.Fatalf("ChapterTrackState: %v", err)
	}
	if calls := fake.Calls(); len(calls) != 1 || calls[0] != "track_state.ChapterTrackState" {
		t.Fatalf("the reader did not come from the resolver: calls = %v", calls)
	}
}

func TestTrackStateReaderFromIsNilWithoutAResolver(t *testing.T) {
	if reader := trackStateReaderFrom(hostServices{}); reader != nil {
		t.Fatalf("reader = %v, want nil with no resolver", reader)
	}
}

// #3647: the Booth's state read waits for a REAPER on a slow link, so it is not reported as not answering.
func TestTheBoothsStateReadIsWaitedForOnASlowLink(t *testing.T) {
	session := t.TempDir()
	host, ids := newReadAloudReaperHost(t)
	client, err := bridge.New(session)
	if err != nil {
		t.Fatal(err)
	}
	actions := bridge.NewActions(client, func(string) error { return nil })
	actions.SetTimeout(50 * time.Millisecond)
	actions.SetLateWait(10 * time.Second)
	client.SetSlowLink(bridge.SlowLink{Delay: 300 * time.Millisecond})
	host.dawPortResolver = dawport.NewResolver(dawport.ResolverConfig{
		Adapter: p5aAdapter{navigator: bridge.NewNavigator(client), actions: actions},
		Runtime: func() dawport.Runtime { return dawport.Runtime{Bridge: true, Reachable: true} },
	})
	answerTrackStates(t, client, session)

	raw, err := host.ReadAloudReaperState(ids[0])

	if err != nil || !strings.Contains(raw, `"status":"ready"`) {
		t.Fatalf("state %s, err %v; want REAPER's late answer", raw, err)
	}
}

// answerTrackStates stands in for REAPER until the test ends: each chapter_track_state is answered as the one armed track.
func answerTrackStates(t *testing.T, client *bridge.Client, session string) {
	t.Helper()
	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-done:
				return
			case <-time.After(5 * time.Millisecond):
			}
			names, _ := filepath.Glob(filepath.Join(session, "commands", "*.cmd"))
			for _, name := range names {
				content, err := os.ReadFile(name)
				if err != nil {
					continue
				}
				_ = os.Remove(name)
				command, err := bridge.DecodeFields(strings.TrimRight(string(content), "\r\n"))
				if err != nil || len(command) < 4 || command[1] != "chapter_track_state" {
					continue
				}
				lines := bridge.EncodeFields([]string{"TRACK_STATE", command[2], command[3], "0", "0.000000", "0.000000", "C:/Projects/Alice/Alice.rpp", "0", "1", "1", "1"}) + "\n" +
					bridge.EncodeFields([]string{"TRACK_STATE_END", command[2], "0", "0"}) + "\n"
				_ = os.WriteFile(filepath.Join(session, "events.log"), []byte(lines), 0o600)
				_ = client.Dispatch()
			}
		}
	}()
	t.Cleanup(func() {
		close(done)
		wg.Wait()
	})
}
