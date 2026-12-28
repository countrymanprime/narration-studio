package main

import (
	"maps"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/daw"
	"desktop/internal/dawport"
	"desktop/internal/passagetakes"
)

// WorkspacePreviewTake: a take the Takes panel offers, heard through the DAW's preview so a linked DAW's output is the only one
// (#2251 item 32). The file and range come from the saved project, never from the page.

// previewTakeHost is useTakeHost with role standing in for the DAW's file role.
func previewTakeHost(t *testing.T, role *fakeFiles) *Host {
	t.Helper()
	host := useTakeHost(t, &fakeTakeSelector{})
	host.mu.Lock()
	host.filePreviewer = role
	host.mu.Unlock()
	return host
}

func TestWorkspacePreviewTakePlaysTheOfferedTakesOwnRangeThroughTheDaw(t *testing.T) {
	role := &fakeFiles{}
	host := previewTakeHost(t, role)

	got := decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, hideKeepA))

	if !got.OK || got.Changed {
		t.Fatalf("WorkspacePreviewTake = %+v", got)
	}
	if len(role.previews) != 1 {
		t.Fatalf("sent %v", role.previews)
	}
	sent := role.previews[0]
	if !filepath.IsAbs(sent.Path) || filepath.Base(sent.Path) != "a.wav" || sent.Start != 0 || sent.Length != 4 {
		t.Fatalf("sent %+v, want take A's own file from 0 for 4 s", sent)
	}
}

// #4083: the preview asked for is the one whose streamed positions name the take.
func TestWorkspacePreviewTakeNamesTheTakeForItsStreamedPositions(t *testing.T) {
	role := &fakeFiles{}
	host := previewTakeHost(t, role)
	decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, hideKeepA))
	sent := role.previews[0]
	if got := host.takePreview.takeOf(dawport.PreviewPosition{Path: sent.Path, Start: sent.Start}); got != hideKeepA {
		t.Fatalf("a position of the preview just asked names %q", got)
	}
}

// #4117: a DAW that is recording refuses a preview with the recording code, so a page treats it as final and does not play the take in the app.
func TestWorkspacePreviewTakeWhileTheDawRecordsRefusesWithTheRecordingCode(t *testing.T) {
	role := &fakeFiles{err: bridge.ErrRecording}
	host := previewTakeHost(t, role)

	got := decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, hideKeepA))

	if got.OK || got.Code != dawport.CodeRecording || got.Refused == "" || got.Refused != got.Message || !strings.Contains(got.Message, "recording") {
		t.Fatalf("WorkspacePreviewTake while recording = %+v, want a refusal with code %q", got, dawport.CodeRecording)
	}
}

func TestWorkspacePreviewTakeRefusesATakeItDidNotOfferAndSendsNothing(t *testing.T) {
	role := &fakeFiles{}
	host := previewTakeHost(t, role)

	got := decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, "take:{NOT-OFFERED}:{TAKE}"))

	if want := dawport.RefusedStale(takePreviewNotOfferedSentence); !reflect.DeepEqual(got, want) || role.sent() != 0 {
		t.Fatalf("WorkspacePreviewTake = %+v, sent %d", got, role.sent())
	}
}

func TestWorkspacePreviewTakeWithREAPERQuietRefusesWithTheResolversSentence(t *testing.T) {
	role := &fakeFiles{}
	host := previewTakeHost(t, role)
	host.mu.Lock()
	host.reachability = daw.NewReachability(nil)
	host.mu.Unlock()

	got := decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, hideKeepA))

	resolver, _ := host.dawResolverFor(host.services())
	support := resolver.Support(dawport.CapFilePreview)
	if support.Available || !reflect.DeepEqual(got, dawport.Refused(support.Message)) || role.sent() != 0 {
		t.Fatalf("WorkspacePreviewTake = %+v, sent %d", got, role.sent())
	}
}

func TestWorkspacePreviewTakeWithNoProjectIsAnError(t *testing.T) {
	if _, err := NewHost().WorkspacePreviewTake("c-0001", 0, 0, hideKeepA); err == nil {
		t.Fatal("no error")
	}
}

func TestTakePreviewStretchPlaysAnUnusableTakeNeverAndALongTakesFirstMinute(t *testing.T) {
	long := passagetakes.Candidate{Usable: true, SourceFile: "/m/a.wav", SourceStart: 3, SourceLength: 95}
	if path, start, length, why := takePreviewStretch(long); path != filepath.Clean("/m/a.wav") || start != 3 || length != bridge.MaxPreviewSeconds || why != "" {
		t.Fatalf("long take: %q %v %v %q", path, start, length, why)
	}
	unusable := passagetakes.Candidate{Usable: false, Reason: "The take's file is gone.", SourceFile: "/m/a.wav", SourceLength: 2}
	if _, _, _, why := takePreviewStretch(unusable); why != "The take's file is gone." {
		t.Fatalf("unusable take: %q", why)
	}
	empty := passagetakes.Candidate{Usable: true, SourceFile: "/m/a.wav", SourceLength: 0}
	if _, _, _, why := takePreviewStretch(empty); why != takePreviewEmptySentence {
		t.Fatalf("empty take: %q", why)
	}
}

func TestWorkspacePreviewTakeContractGoldenIsCurrent(t *testing.T) {
	cases := map[string]string{"workspace-preview-take-playing": hideKeepA, "workspace-preview-take-refused-not-offered": "take:{NOT-OFFERED}:{TAKE}"}
	for _, name := range slices.Sorted(maps.Keys(cases)) {
		t.Run(name, func(t *testing.T) {
			host := previewTakeHost(t, &fakeFiles{})
			contractfile.Check(t, name, decodeDawResult(t)(host.WorkspacePreviewTake("c-0001", 0, 0, cases[name])))
		})
	}
}
