package guide

import (
	"desktop/internal/persist"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"desktop/internal/process"
	"desktop/internal/settings"
)

const (
	fakeSidecarEnv = "GUIDE_FAKE_SIDECAR"
	fakeLogEnv     = "GUIDE_FAKE_SIDECAR_LOG"
	// fakeRecordLogEnv names the file the "record" mode appends one line per command to, the command's arguments joined by a unit separator.
	fakeRecordLogEnv = "GUIDE_FAKE_SIDECAR_RECORD_LOG"
)

// TestMain lets this test binary stand in for the Python Story Bible sidecar's
// render-audio command. It runs before Go parses flags, so it can accept the
// host's --guide/--audio-dir/... arguments.
func TestMain(m *testing.M) {
	if mode := os.Getenv(fakeSidecarEnv); mode != "" {
		os.Exit(runFakeSidecar(mode))
	}
	_ = os.Setenv("GORACE", "atexit_sleep_ms=0 "+os.Getenv("GORACE")) // a fake program run from here skips the race runtime's second of sleep at exit
	os.Exit(m.Run())
}

func flagValue(args []string, name string) string {
	for index, arg := range args {
		if arg == name && index+1 < len(args) {
			return args[index+1]
		}
	}
	return ""
}

func runFakeSidecar(mode string) int {
	if mode == "record" {
		return fakeRecordingSidecar(os.Args[1:])
	}
	if logPath := os.Getenv(fakeLogEnv); logPath != "" {
		if file, err := os.OpenFile(logPath, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			_, _ = fmt.Fprintln(file, strings.Join(os.Args[1:], " "))
			_ = file.Close()
		}
	}
	if strings.HasPrefix(mode, "build") {
		return fakeBuildSidecar(mode, os.Args[1:])
	}
	if mode == "candidate" {
		fmt.Println(`{"ok":true,"say":"wɹɛn"}`)
		return 0
	}
	target := filepath.Join(flagValue(os.Args[1:], "--audio-dir"), flagValue(os.Args[1:], "--output-name"))
	_ = os.MkdirAll(filepath.Dir(target), 0o755)
	switch mode {
	case "wav":
		_ = os.WriteFile(target, append([]byte("RIFF-fake-wav-"), make([]byte, 64)...), 0o600)
	case "slow-wav":
		time.Sleep(400 * time.Millisecond)
		_ = os.WriteFile(target, append([]byte("RIFF-fake-wav-"), make([]byte, 64)...), 0o600)
	case "zero-byte":
		_ = os.WriteFile(target, nil, 0o600)
	case "no-file":
	case "fail":
		fmt.Fprintln(os.Stderr, "loading the voice")
		fmt.Fprintln(os.Stderr, `ERROR: "..." could not be spoken: the voice produced no audio for it.`)
		return 1
	case "hang":
		_ = os.WriteFile(target+".123.part", []byte("partial"), 0o600)
		time.Sleep(time.Minute)
	}
	return 0
}

type previewRig struct {
	service *Service
	project string
	log     string
}

func newPreviewRig(t *testing.T, mode string) previewRig {
	t.Helper()
	// The brackets are pattern characters to filepath.Glob: cleanup must not depend on it.
	project := filepath.Join(t.TempDir(), "[Draft] book")
	logPath := filepath.Join(t.TempDir(), "sidecar.log")
	t.Setenv(fakeSidecarEnv, mode)
	t.Setenv(fakeLogEnv, logPath)
	sidecars := process.NewSupervisor()
	t.Cleanup(func() { _ = sidecars.Close() })
	service := New(project, os.Args[0], "", settings.New(project, project), sidecars)
	if err := os.MkdirAll(filepath.Dir(service.guidePath()), 0o755); err != nil {
		t.Fatal(err)
	}
	guideJSON := `{"entities":[{"id":"e1","canonical_name":"Dawnspire","aliases":[{"text":"the Spire"}]}]}`
	if err := os.WriteFile(service.guidePath(), []byte(guideJSON), 0o600); err != nil {
		t.Fatal(err)
	}
	return previewRig{service: service, project: project, log: logPath}
}

func (r previewRig) invocations(t *testing.T) int {
	t.Helper()
	raw, err := os.ReadFile(r.log)
	if os.IsNotExist(err) {
		return 0
	}
	if err != nil {
		t.Fatal(err)
	}
	return len(strings.Split(strings.TrimSpace(string(raw)), "\n"))
}

func (r previewRig) audioDir() string {
	return filepath.Join(r.project, "ManuscriptGuide", "audio", "tts")
}

func (r previewRig) writeGuide(t *testing.T, guideJSON string) {
	t.Helper()
	if err := os.WriteFile(r.service.guidePath(), []byte(guideJSON), 0o600); err != nil {
		t.Fatal(err)
	}
}

var testVoice = PreviewVoice{ID: "en_US-ljspeech-high", Model: "voice.onnx", Provider: "piper", Version: "1.0.0"}

func TestPreviewRendersOnceAndReusesTheCachedFile(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	first, err := rig.service.Preview("e1", nil, testVoice)
	if err != nil || len(first) == 0 {
		t.Fatalf("first preview = %d bytes, %v", len(first), err)
	}
	second, err := rig.service.Preview("e1", nil, testVoice)
	if err != nil || string(second) != string(first) {
		t.Fatalf("second preview = %d bytes, %v", len(second), err)
	}
	if got := rig.invocations(t); got != 1 {
		t.Fatalf("sidecar started %d times, want 1 (the cache must serve the second click)", got)
	}
}

// A failed render used to leave a zero-byte WAV at the hashed path, and Preview
// trusted any existing file, so every later attempt returned empty audio.
func TestPreviewIgnoresAZeroByteCachedFileAndReplacesIt(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	poisoned := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	if err := os.MkdirAll(rig.audioDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(poisoned, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	audio, err := rig.service.Preview("e1", nil, testVoice)
	if err != nil {
		t.Fatal(err)
	}
	if len(audio) <= wavHeaderBytes {
		t.Fatalf("preview returned %d bytes; the zero-byte cache file was trusted", len(audio))
	}
	if got := rig.invocations(t); got != 1 {
		t.Fatalf("sidecar started %d times, want 1 (a zero-byte file is a cache miss)", got)
	}
}

func TestPreviewTrustsANonEmptyCachedFileWithoutStartingTheSidecar(t *testing.T) {
	rig := newPreviewRig(t, "fail")
	cached := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	if err := os.MkdirAll(rig.audioDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	want := append([]byte("RIFF"), make([]byte, 100)...)
	if err := os.WriteFile(cached, want, 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := rig.service.Preview("e1", nil, testVoice)
	if err != nil || string(got) != string(want) {
		t.Fatalf("preview = %d bytes, %v", len(got), err)
	}
	if rig.invocations(t) != 0 {
		t.Fatal("a valid cached preview must not start the sidecar")
	}
}

// The cache key ignored the voice id, so a stale WAV survived a voice change.
func TestPreviewCacheIsKeyedOnTheVoice(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	other := testVoice
	other.ID = "en_GB-alba-medium"
	if previewFileName(testVoice, "Dawnspire", "") == previewFileName(other, "Dawnspire", "") {
		t.Fatal("changing the voice must change the cache file name")
	}
	if previewFileName(testVoice, "Dawnspire", "") == previewFileName(testVoice, "the Spire", "") {
		t.Fatal("changing the spoken text must change the cache file name")
	}
	for _, voice := range []PreviewVoice{testVoice, other, testVoice, other} {
		if _, err := rig.service.Preview("e1", nil, voice); err != nil {
			t.Fatal(err)
		}
	}
	if got := rig.invocations(t); got != 2 {
		t.Fatalf("sidecar started %d times, want 2 (once per voice)", got)
	}
}

// A chosen pronunciation changes what render-audio actually speaks, so it must be part of the cache
// key too, the same as the voice and the spoken text.
func TestPreviewCacheIsKeyedOnTheChosenPronunciation(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	rig.writeGuide(t, `{"entities":[{"id":"e1","canonical_name":"Dawnspire","aliases":[],
		"pronunciation":{"ipa":"dawn","source":"manual","confidence":"narrator","chosen":true}}]}`)
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", "dawn"))); err != nil {
		t.Fatalf("a chosen pronunciation must be part of the cache file name: %v", err)
	}
}

// Choosing a pronunciation for a name that already has a cached plain-name preview must not reuse that stale
// file: it renders a different cache entry (previewFileName's pronunciation key differs), not the same one.
func TestPreviewInvalidatesTheCacheWhenAPronunciationIsChosen(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	rig.writeGuide(t, `{"entities":[{"id":"e1","canonical_name":"Dawnspire","aliases":[],
		"pronunciation":{"ipa":"dawn","source":"manual","confidence":"narrator","chosen":true}}]}`)
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	if got := rig.invocations(t); got != 2 {
		t.Fatalf("sidecar started %d times, want 2 (choosing a pronunciation must invalidate the old cache entry)", got)
	}
}

// An auto-generated pronunciation the narrator never picked must not affect the cache key: the preview still
// speaks (and caches) the plain name until one is chosen.
func TestPreviewCacheIgnoresAnUnchosenPronunciation(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	cached := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	if err := os.MkdirAll(rig.audioDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	want := append([]byte("RIFF"), make([]byte, 100)...)
	if err := os.WriteFile(cached, want, 0o600); err != nil {
		t.Fatal(err)
	}
	rig.writeGuide(t, `{"entities":[{"id":"e1","canonical_name":"Dawnspire","aliases":[],
		"pronunciation":{"ipa":"guess","source":"eSpeak NG","confidence":"low"}}]}`)
	got, err := rig.service.Preview("e1", nil, testVoice)
	if err != nil || string(got) != string(want) {
		t.Fatalf("preview = %d bytes, %v; an unchosen pronunciation must not change the cache key", len(got), err)
	}
	if rig.invocations(t) != 0 {
		t.Fatal("an unchosen pronunciation must still serve the cached plain-name preview")
	}
}

// Two clicks (or an alias and a voice switch back) can ask for the same file
// while the first render runs. They must share one render, not race each other's
// rename and cleanup.
func TestPreviewSharesOneRenderBetweenOverlappingRequests(t *testing.T) {
	rig := newPreviewRig(t, "slow-wav")
	results := make(chan error, 3)
	for range 3 {
		go func() {
			audio, err := rig.service.Preview("e1", nil, testVoice)
			if err == nil && len(audio) <= wavHeaderBytes {
				err = fmt.Errorf("got %d bytes", len(audio))
			}
			results <- err
		}()
	}
	for range 3 {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	if got := rig.invocations(t); got != 1 {
		t.Fatalf("sidecar started %d times for three overlapping requests, want 1", got)
	}
}

func TestPreviewDoesNotDeleteAValidCachedFileWhenACleanupRuns(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	cached := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	if err := os.MkdirAll(rig.audioDir(), 0o755); err != nil {
		t.Fatal(err)
	}
	valid := append([]byte("RIFF"), make([]byte, 100)...)
	if err := os.WriteFile(cached, valid, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(cached+".4242.part", []byte("partial"), 0o600); err != nil {
		t.Fatal(err)
	}
	discardPreview(cached)
	if _, err := os.Stat(cached); err != nil {
		t.Fatalf("a valid cached preview was deleted: %v", err)
	}
	if _, err := os.Stat(cached + ".4242.part"); !os.IsNotExist(err) {
		t.Fatalf("the partial file was not removed: %v", err)
	}
}

func TestPreviewSpeaksTheAliasWhenOneIsRequested(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	alias := 0
	if _, err := rig.service.Preview("e1", &alias, testVoice); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(rig.audioDir(), previewFileName(testVoice, "the Spire", ""))); err != nil {
		t.Fatalf("the alias preview must be cached under the alias text: %v", err)
	}
}

func TestPreviewReportsTheSidecarsReasonWithoutItsLogPrefix(t *testing.T) {
	rig := newPreviewRig(t, "fail")
	_, err := rig.service.Preview("e1", nil, testVoice)
	if err == nil {
		t.Fatal("expected an error")
	}
	if !strings.Contains(err.Error(), "could not be spoken") {
		t.Fatalf("error = %q, want the sidecar's reason", err)
	}
	if strings.Contains(err.Error(), "ERROR:") || strings.Contains(err.Error(), "loading the voice") {
		t.Fatalf("error = %q, want only the reason, not the log prefix or earlier log lines", err)
	}
}

func TestPreviewRejectsAnEmptyResultAndDoesNotKeepIt(t *testing.T) {
	for _, mode := range []string{"zero-byte", "no-file"} {
		t.Run(mode, func(t *testing.T) {
			rig := newPreviewRig(t, mode)
			_, err := rig.service.Preview("e1", nil, testVoice)
			if err == nil || !strings.Contains(err.Error(), "no audio") {
				t.Fatalf("error = %v, want a no-audio message", err)
			}
			if _, statErr := os.Stat(filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))); !os.IsNotExist(statErr) {
				t.Fatalf("an empty preview must be removed, stat error = %v", statErr)
			}
		})
	}
}

func TestPreviewStopsAHungSidecarAndLeavesNoPartialFile(t *testing.T) {
	rig := newPreviewRig(t, "hang")
	rig.service.previewTimeout = 300 * time.Millisecond
	started := time.Now()
	_, err := rig.service.Preview("e1", nil, testVoice)
	if err == nil || !strings.Contains(err.Error(), "took longer than") {
		t.Fatalf("error = %v, want a timeout message", err)
	}
	if elapsed := time.Since(started); elapsed > 20*time.Second {
		t.Fatalf("Preview returned after %s; the timeout did not bound the hung sidecar", elapsed)
	}
	entries, _ := os.ReadDir(rig.audioDir())
	for _, entry := range entries {
		t.Fatalf("a timed-out preview left %q behind", entry.Name())
	}
}

func TestPreviewRejectsAMissingName(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("no-such-entity", nil, testVoice); err == nil || !strings.Contains(err.Error(), "no longer exists") {
		t.Fatalf("error = %v", err)
	}
	if rig.invocations(t) != 0 {
		t.Fatal("no sidecar should start for a name that does not exist")
	}
}

func TestPreviewNamesTheHelperWhenItCannotStart(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	rig.service.python = filepath.Join(rig.project, "does-not-exist.exe")
	_, err := rig.service.Preview("e1", nil, testVoice)
	if err == nil || !strings.Contains(err.Error(), "Manuscript Guide executable") {
		t.Fatalf("error = %v, want the configure-the-executable message", err)
	}
}

// fakeBuildSidecar answers the two commands a build asks for. build: no language model ({"available": false}, after the warning the
// sidecar logs); build-spacy: every "Ada" in the manuscript as a PERSON; build-fail: the model run fails, as a spaCy error does. Each
// word of a --words-file is pronounced "ipa:<word>".
func fakeBuildSidecar(mode string, args []string) int {
	logLine := func(message string) {
		if path := flagValue(args, "--log"); path != "" {
			if file, err := os.OpenFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
				_, _ = fmt.Fprintf(file, "{\"level\": \"info\", \"msg\": %q, \"ts\": \"2026-10-25T12:00:00.000Z\"}\n", message)
				_ = file.Close()
			}
		}
	}
	switch args[0] {
	case "entities":
		switch mode {
		case "build-fail":
			logLine("ERROR: [E088] Text of length 1000001 exceeds maximum of 1000000.")
			fmt.Fprintln(os.Stderr, `{"level": "info", "msg": "ERROR: [E088] Text of length 1000001 exceeds maximum of 1000000.", "ts": "2026-10-25T12:00:00.000Z"}`)
			return 1
		case "build-spacy":
			raw, err := os.ReadFile(flagValue(args, "--manuscript"))
			var manuscript struct {
				Paragraphs []struct{ ID, Text string } `json:"paragraphs"`
			}
			if err == nil {
				err = json.Unmarshal(raw, &manuscript)
			}
			if err != nil {
				fmt.Fprintln(os.Stderr, "fake sidecar: could not read the manuscript:", err)
				return 1
			}
			fmt.Println(`{"available": true}`)
			for _, paragraph := range manuscript.Paragraphs {
				text := []rune(paragraph.Text)
				spans := []string{}
				for at := 0; at+3 <= len(text); at++ {
					if string(text[at:at+3]) == "Ada" {
						spans = append(spans, fmt.Sprintf("[%d, %d, \"PERSON\"]", at, at+3))
					}
				}
				fmt.Printf("{\"paragraphId\": %q, \"entities\": [%s]}\n", paragraph.ID, strings.Join(spans, ", "))
			}
		default:
			logLine("WARNING: spaCy model unavailable (no model); using lower-quality rules-only extraction.")
			fmt.Println(`{"available": false}`)
		}
		// Then, as the sidecar does, wait for the host's words and answer them from the same process.
		for deadline := time.Now().Add(20 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
			if _, err := os.Stat(flagValue(args, "--words-file")); err == nil {
				break
			}
		}
		fallthrough
	case "pronunciation":
		words, err := readWordsFile(flagValue(args, "--words-file"))
		if err != nil {
			fmt.Fprintln(os.Stderr, "fake sidecar:", err)
			return 1
		}
		for _, word := range words {
			encoded, _ := json.Marshal(map[string]string{"ipa": "ipa:" + word})
			fmt.Printf("{\"ipa\": %s, \"source\": \"cmu\", \"confidence\": \"medium\"}\n", encoded[7:len(encoded)-1])
		}
	}
	return 0
}

// readWordsFile reads the host's list of words once, as the sidecar does (Python's read_text raises on a file it cannot read), and
// returns the error. It reads with persist.ReadFile, which shares delete access: the host's rename into place still holds the file for a
// moment on Windows, where the sidecar tries the read again (#4638). A failed read used to leave an empty list, so the fake answered nothing and the host reported an answer it could not
// read, which hid the real cause.
func readWordsFile(path string) ([]string, error) {
	raw, err := persist.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("could not read the words file %s: %w", path, err)
	}
	var words []string
	if err := json.Unmarshal(raw, &words); err != nil {
		return nil, fmt.Errorf("the words file %s is not a list of words: %w", path, err)
	}
	return words, nil
}

// fakeRecordingSidecar is the "record" mode: it appends its arguments, joined by a unit separator, as one line of the record log, and
// answers a create the way the real sidecar does. It stands in for the Story Bible sidecar's commands on any OS (the extraction tests
// read the log to see what the host asked for).
func fakeRecordingSidecar(args []string) int {
	file, err := os.OpenFile(os.Getenv(fakeRecordLogEnv), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		return 1
	}
	_, _ = fmt.Fprintln(file, strings.Join(args, "\x1f"))
	_ = file.Close()
	if len(args) > 0 && args[0] == "create" {
		fmt.Println("CREATED|new-id")
	}
	return 0
}

// A preview served from the cache moves its file's time forward: the file's time is its last use for the prune pass.
func TestAPreviewServedFromTheCacheMovesItsFileTimeForward(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	old := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(path, old, old); err != nil {
		t.Fatal(err)
	}
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(path); err != nil || time.Since(info.ModTime()) > time.Minute {
		t.Fatalf("file time after a cache hit = %v (%v); want now", info.ModTime(), err)
	}
	if got := rig.invocations(t); got != 1 {
		t.Fatalf("sidecar started %d times, want 1", got)
	}
}

// What the prune pass takes for a preview is exactly what previewFileName makes, and nothing a render leaves beside it.
func TestIsPreviewFileAcceptsTheNamesPreviewFileNameMakesAndNothingElse(t *testing.T) {
	made := previewFileName(testVoice, "Dawnspire", "")
	if !IsPreviewFile(made) {
		t.Fatalf("IsPreviewFile(%q) = false for a name previewFileName made", made)
	}
	for _, name := range []string{made + ".4242.part", strings.ToUpper(made), made[:60] + ".wav", "dawnspire.wav", ".wav", "", strings.Replace(made, ".wav", ".wav.tmp", 1), "x" + made} {
		if IsPreviewFile(name) {
			t.Errorf("IsPreviewFile(%q) = true", name)
		}
	}
}

func TestPreviewFolderIsWhereTheServiceRenders(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	entries, err := os.ReadDir(filepath.Join(rig.project, PreviewFolder()))
	if err != nil || len(entries) != 1 || !IsPreviewFile(entries[0].Name()) {
		t.Fatalf("the preview folder holds %v (%v); want one preview file", entries, err)
	}
}

// A preview last used eleven minutes ago, played now, is inside the prune pass's ten-minute guard again: a hit moves its time after a minute, not an hour.
func TestAPreviewPlayedAfterElevenMinutesIsWithinTheGuardAgain(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	eleven := time.Now().Add(-11 * time.Minute)
	if err := os.Chtimes(path, eleven, eleven); err != nil {
		t.Fatal(err)
	}
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(path); err != nil || time.Since(info.ModTime()) > time.Minute {
		t.Fatalf("file time after a hit eleven minutes on = %v (%v); want now", info.ModTime(), err)
	}
}

// End to end with the prune pass: a preview last written fifty minutes ago and played a moment ago is not removed to meet the cap.
func TestAPreviewPlayedWithinTenMinutesIsNotRemovedToMeetTheCap(t *testing.T) {
	rig := newPreviewRig(t, "wav")
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(rig.audioDir(), previewFileName(testVoice, "Dawnspire", ""))
	fifty := time.Now().Add(-50 * time.Minute)
	if err := os.Chtimes(path, fifty, fifty); err != nil {
		t.Fatal(err)
	}
	if _, err := rig.service.Preview("e1", nil, testVoice); err != nil { // played again
		t.Fatal(err)
	}
	rule := persist.PruneRule{Group: func(name string) (string, bool) { return name, IsPreviewFile(name) }, MaxBytes: 1, Guard: 10 * time.Minute}
	if _, err := persist.PruneFolder(rig.project, PreviewFolder(), rule, time.Now(), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("a preview played a moment ago was removed to meet the cap: %v", err)
	}
}
