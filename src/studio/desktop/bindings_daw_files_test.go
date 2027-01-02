package main

import (
	"context"
	"errors"
	"maps"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/daw"
	"desktop/internal/dawport"
)

// The file actions (SN-B98) over a host with a bridge, fake file roles standing in for REAPER: DawStopFilePreview, and the
// shared dawPreviewFileIn and dawRevealFileIn that MasterPlayQuietest, MasterOpenInDaw and WorkspacePreviewTake answer through.
// What REAPER answers is bridge's and the harness's own (media_file_test.go, media_file_test.lua); these cover the host's
// wiring: the resolver first, then a path the narrator picked to measure, then the role.

// previewFile and revealFile reach dawPreviewFileIn and dawRevealFileIn by a path, as the path-taking bindings did before the
// id-taking ones replaced them (#2749, #2750): the resolver's support, then the picked-path check, then the role.
func previewFile(h *Host, path string, start, length float64) (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), fileActionTimeout)
	defer cancel()
	clean, picked := h.pickedFile(path)
	return encodeBinding(dawPreviewFileIn(ctx, svc, resolver.Support(dawport.CapFilePreview), svc.filePreviewer, clean, picked, start, length), nil)
}

func revealFile(h *Host, path string) (string, error) {
	svc := h.services()
	resolver, _ := h.dawResolverFor(svc)
	ctx, cancel := context.WithTimeout(context.Background(), fileActionTimeout)
	defer cancel()
	clean, picked := h.pickedFile(path)
	return encodeBinding(dawRevealFileIn(ctx, svc, resolver.Support(dawport.CapFileReveal), svc.fileRevealer, clean, picked), nil)
}

type fakeFiles struct {
	previews []dawport.FilePreview
	stops    int
	reveals  []string
	err      error
	stopped  bool
}

func (*fakeFiles) OnPreview(func(dawport.PreviewPosition)) {}

func (f *fakeFiles) PreviewFileRange(_ context.Context, preview dawport.FilePreview) (dawport.FilePreviewStarted, error) {
	f.previews = append(f.previews, preview)
	if f.err != nil {
		return dawport.FilePreviewStarted{}, f.err
	}
	return dawport.FilePreviewStarted{Path: preview.Path, Start: preview.Start, Length: min(preview.Length, 8)}, nil
}

func (f *fakeFiles) StopFilePreview(context.Context) (dawport.FilePreviewStopped, error) {
	f.stops++
	return dawport.FilePreviewStopped{Stopped: f.stopped}, f.err
}

func (f *fakeFiles) RevealFile(_ context.Context, path string) (dawport.FileRevealed, error) {
	f.reveals = append(f.reveals, path)
	return dawport.FileRevealed{Path: path}, f.err
}

func (f *fakeFiles) sent() int { return len(f.previews) + f.stops + len(f.reveals) }

// filesHost is a host launched for kind ("" standalone) with a bridge client, the given reachability and file roles, and one
// file the narrator picked to measure, "Chapter 01.wav", whose path it returns.
func filesHost(t *testing.T, kind string, reach *daw.Reachability, role *fakeFiles) (*Host, string) {
	t.Helper()
	t.Setenv("APPDATA", t.TempDir())
	host, _ := newReadAloudReaperHost(t)
	client, err := bridge.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "Chapter 01.wav")
	if err := os.WriteFile(path, []byte("RIFF....WAVE"), 0o600); err != nil {
		t.Fatal(err)
	}
	host.mu.Lock()
	host.config.daw = kind
	if kind != "" {
		host.bridge = client
	}
	host.reachability = reach
	if role != nil {
		host.filePreviewer, host.fileRevealer = role, role
	}
	host.measurePicked = map[string]bool{path: true}
	host.mu.Unlock()
	return host, path
}

func TestPreviewFilePlaysAPickedFileAndAnswersADawResult(t *testing.T) {
	role := &fakeFiles{}
	host, path := filesHost(t, "REAPER", liveReachability(), role)

	got := decodeDawResult(t)(previewFile(host, path, 12.5, 5))

	want := dawport.OK("Playing 5.0 s of Chapter 01.wav from 12.5 s.", false)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("preview = %+v, want %+v", got, want)
	}
	if wantSent := []dawport.FilePreview{{Path: path, Start: 12.5, Length: 5}}; !reflect.DeepEqual(role.previews, wantSent) {
		t.Fatalf("sent %v, want %v", role.previews, wantSent)
	}
}

func TestDawStopFilePreviewSaysWhetherAnythingWasPlaying(t *testing.T) {
	role := &fakeFiles{stopped: true}
	host, _ := filesHost(t, "REAPER", liveReachability(), role)
	if got := decodeDawResult(t)(host.DawStopFilePreview()); !reflect.DeepEqual(got, dawport.OK(fileStoppedSentence, false)) {
		t.Fatalf("DawStopFilePreview = %+v", got)
	}
	role.stopped = false
	if got := decodeDawResult(t)(host.DawStopFilePreview()); !reflect.DeepEqual(got, dawport.OK(fileNothingPlayingSentence, false)) {
		t.Fatalf("DawStopFilePreview with nothing playing = %+v", got)
	}
}

func TestRevealFileShowsAPickedFileInTheEngine(t *testing.T) {
	role := &fakeFiles{}
	host, path := filesHost(t, "REAPER", liveReachability(), role)
	got := decodeDawResult(t)(revealFile(host, path))
	if want := dawport.OK("Showing Chapter 01.wav in REAPER.", false); !reflect.DeepEqual(got, want) {
		t.Fatalf("reveal = %+v, want %+v", got, want)
	}
	if !reflect.DeepEqual(role.reveals, []string{path}) {
		t.Fatalf("sent %v", role.reveals)
	}
}

// The resolver's own sentence for each launch it refuses, checked first, and nothing sent for any of them.
func TestTheFileBindingsRefuseWithTheResolversSentenceAndSendNothing(t *testing.T) {
	for name, c := range map[string]struct {
		kind   string
		reach  *daw.Reachability
		reason dawport.Reason
	}{
		"standalone":    {"", liveReachability(), dawport.ReasonStandalone},
		"not answering": {"REAPER", daw.NewReachability(nil), dawport.ReasonNotRunning},
	} {
		t.Run(name, func(t *testing.T) {
			role := &fakeFiles{}
			host, path := filesHost(t, c.kind, c.reach, role)
			resolver, _ := host.dawResolverFor(host.services())
			for capability, call := range map[dawport.Capability]func() (string, error){
				dawport.CapFilePreview: func() (string, error) { return previewFile(host, path, 0, 5) },
				dawport.CapFileReveal:  func() (string, error) { return revealFile(host, path) },
			} {
				support := resolver.Support(capability)
				if support.Available || support.Reason != c.reason {
					t.Fatalf("%s support = %+v, want reason %s", capability, support, c.reason)
				}
				if got := decodeDawResult(t)(call()); !reflect.DeepEqual(got, dawport.RefusedSupport(support)) {
					t.Fatalf("%s = %+v, want Refused(%q)", capability, got, support.Message)
				}
			}
			if got := decodeDawResult(t)(host.DawStopFilePreview()); got.OK {
				t.Fatalf("DawStopFilePreview = %+v, want a refusal", got)
			}
			if role.sent() != 0 {
				t.Fatalf("sent %+v while refused", role)
			}
		})
	}
}

// Only a path the narrator picked to measure in this session is played or shown, and only an audio file that is there; the
// stretch is checked before anything is sent.
func TestTheFileBindingsCheckThePathAndStretchOnTheHostAndSendNothing(t *testing.T) {
	role := &fakeFiles{}
	host, path := filesHost(t, "REAPER", liveReachability(), role)
	other := filepath.Join(filepath.Dir(path), "Other.wav")
	if err := os.WriteFile(other, []byte("RIFF"), 0o600); err != nil {
		t.Fatal(err)
	}
	text := filepath.Join(filepath.Dir(path), "notes.txt")
	if err := os.WriteFile(text, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	gone := filepath.Join(filepath.Dir(path), "Gone.wav")
	host.mu.Lock()
	host.measurePicked[text], host.measurePicked[gone] = true, true
	host.mu.Unlock()
	paths := map[string]string{
		other:                  fileNotPickedSentence,
		"":                     fileNotPickedSentence,
		"Chapter 01.wav":       fileNotPickedSentence,
		`\\server\share\a.wav`: fileNotPickedSentence,
		text:                   fileNotAudioSentence,
		gone:                   fileGoneSentence,
	}
	for p, sentence := range paths {
		if got := decodeDawResult(t)(previewFile(host, p, 0, 5)); !reflect.DeepEqual(got, dawport.Refused(sentence)) {
			t.Errorf("preview %q = %+v, want Refused(%q)", p, got, sentence)
		}
		if got := decodeDawResult(t)(revealFile(host, p)); !reflect.DeepEqual(got, dawport.Refused(sentence)) {
			t.Errorf("reveal %q = %+v, want Refused(%q)", p, got, sentence)
		}
	}
	for _, stretch := range [][2]float64{{-1, 5}, {math.NaN(), 5}, {math.Inf(1), 5}, {0, 0}, {0, -1}, {0, 61}, {0, math.Inf(1)}} {
		if got := decodeDawResult(t)(previewFile(host, path, stretch[0], stretch[1])); !reflect.DeepEqual(got, dawport.Refused(fileBadStretchSentence)) {
			t.Errorf("stretch %v = %+v", stretch, got)
		}
	}
	if role.sent() != 0 {
		t.Fatalf("sent %+v for refused requests", role)
	}
}

// What the engine refuses is worded by the host, naming the engine the resolver drives.
func TestTheFileBindingsWordWhatTheEngineRefused(t *testing.T) {
	cases := map[error]string{
		bridge.ErrPreviewPastEnd:      filePastEndSentence,
		bridge.ErrMediaFileGone:       fileGoneSentence,
		bridge.ErrRecording:           "REAPER is recording. Stop recording first.",
		bridge.ErrPreviewUnsupported:  "Playing part of a file needs the SWS extension in REAPER.",
		bridge.ErrMediaFileUnreadable: "REAPER could not open the file to play it.",
		bridge.ErrNoAnswer:            "REAPER is not answering. Check that REAPER is open, then try again; the app reconnects by itself.",
		bridge.ErrScriptOutdated:      "The app's script in REAPER is older than this app. Restart REAPER so it loads the bridge this app installed.",
		errors.New("something else"):  "REAPER could not do that: something else.",
	}
	for err, sentence := range cases {
		role := &fakeFiles{err: err}
		host, path := filesHost(t, "REAPER", liveReachability(), role)
		want := dawport.Refused(sentence)
		if errors.Is(err, bridge.ErrNoAnswer) {
			want = dawport.RefusedOff(sentence)
		}
		if errors.Is(err, bridge.ErrRecording) {
			// A recording DAW refuses with its code, so a page treats the play as final (#4117).
			want = dawport.RefusedRecording(sentence)
		}
		if got := decodeDawResult(t)(previewFile(host, path, 0, 5)); !reflect.DeepEqual(got, want) {
			t.Errorf("%v: preview = %+v, want %+v", err, got, want)
		}
	}
	role := &fakeFiles{err: bridge.ErrRevealUnsupported}
	host, path := filesHost(t, "REAPER", liveReachability(), role)
	if got := decodeDawResult(t)(revealFile(host, path)); got.Refused != "This version of REAPER cannot show a file in its own file browser." {
		t.Fatalf("reveal = %+v", got)
	}
}

// A launch whose resolver allows the capabilities but that has no file role (no live adapter) refuses rather than failing.
func TestTheFileBindingsWithNoRoleAreRefused(t *testing.T) {
	host, path := filesHost(t, "REAPER", liveReachability(), nil)
	for name, raw := range map[string]func() (string, error){
		"preview": func() (string, error) { return previewFile(host, path, 0, 5) },
		"stop":    host.DawStopFilePreview,
		"reveal":  func() (string, error) { return revealFile(host, path) },
	} {
		if got := decodeDawResult(t)(raw()); got.OK || got.Refused == "" {
			t.Errorf("%s = %+v, want a refusal", name, got)
		}
	}
}

// TestDawFileContractGoldenIsCurrent pins the file bindings' answers. UPDATE_CONTRACTS=1 rewrites
// tests/fixtures/contracts/daw-file-*.json.
func TestDawFileContractGoldenIsCurrent(t *testing.T) {
	cases := map[string]func(host *Host, path string) (string, error){
		"daw-file-preview-playing":     func(h *Host, p string) (string, error) { return previewFile(h, p, 12.5, 5) },
		"daw-file-preview-stopped":     func(h *Host, _ string) (string, error) { return h.DawStopFilePreview() },
		"daw-file-revealed":            func(h *Host, p string) (string, error) { return revealFile(h, p) },
		"daw-file-refused-not-picked":  func(h *Host, p string) (string, error) { return revealFile(h, p+".other.wav") },
		"daw-file-refused-bad-stretch": func(h *Host, p string) (string, error) { return previewFile(h, p, 0, 90) },
	}
	for _, name := range slices.Sorted(maps.Keys(cases)) {
		t.Run(name, func(t *testing.T) {
			host, path := filesHost(t, "REAPER", liveReachability(), &fakeFiles{stopped: true})
			contractfile.Check(t, name, decodeDawResult(t)(cases[name](host, path)))
		})
	}
}
