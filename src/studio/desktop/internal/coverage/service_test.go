package coverage

import (
	"desktop/internal/brand"
	"desktop/internal/tracks"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"desktop/internal/evidence"
)

func latestRecord(t *testing.T, p *testProject) evidence.LedgerRecord {
	t.Helper()
	record, ok := evidence.NewLedgerStore(p.dir).Latest(AnalyzerID, testChapter)
	if !ok {
		t.Fatal("no ledger record was written")
	}
	return record
}

func recordCount(t *testing.T, p *testProject) int {
	t.Helper()
	records, err := evidence.NewLedgerStore(p.dir).List(AnalyzerID, "")
	if err != nil {
		t.Fatal(err)
	}
	return len(records)
}

func currentResult(t *testing.T, service *Service, alignment AlignmentParams) ChapterResult {
	t.Helper()
	result, err := service.Result(testChapter, alignment)
	if err != nil {
		t.Fatalf("Result: %v", err)
	}
	return result
}

func TestAFreshRunTranscribesEveryItemAndWritesACompleteRecordAndResult(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{present: 8}
	service := p.service(sidecar)

	state := run(t, service, testRequest())

	if state.Phase != PhaseComplete || state.Percent != 100 || state.Message != "Checked Chapter One · text present 8 of 10 words." {
		t.Fatalf("state = %+v", state)
	}
	if got := sidecar.transcriptions(); !slices.Equal(got, []string{"{ITEM-A}", "{ITEM-B}"}) {
		t.Fatalf("transcribed %v, want both items", got)
	}
	record := latestRecord(t, p)
	if record.Outcome != evidence.LedgerComplete || record.ID != state.RecordID {
		t.Fatalf("record = %+v", record)
	}
	if scope := record.Scope; scope.DocumentID != testDocument || scope.ChapterID != testChapter || scope.TrackGUID != testTrack ||
		!slices.Equal(record.Scope.ItemGUIDs, []string{"{ITEM-A}", "{ITEM-B}"}) {
		t.Fatalf("scope = %+v", record.Scope)
	}
	if record.Counts["presentTokens"] != 8 || record.Counts["bodyTokens"] != 10 || record.Counts["itemsListed"] != 2 || record.Counts["wordsStored"] != 2 || record.Counts["itemsSeeded"] != 0 {
		t.Fatalf("counts = %v", record.Counts)
	}
	if len(record.Fingerprint.ItemFingerprints) != 2 || record.Fingerprint.TrackFingerprint == "" {
		t.Fatalf("fingerprint = %+v", record.Fingerprint)
	}
	if record.ProjectFile.Path != p.rpp || record.ProjectFile.ModTime.IsZero() {
		t.Fatalf("project file = %+v", record.ProjectFile)
	}
	if _, err := os.Stat(runsDir(p.dir)); err == nil {
		entries, _ := os.ReadDir(runsDir(p.dir))
		if len(entries) != 0 {
			t.Fatalf("the run folder was left behind: %v", entries)
		}
	}

	result := currentResult(t, service, DefaultAlignmentParams)
	if !result.Current() || result.Result.Report.PresentFraction() != 0.8 || result.Result.Model != "small" || result.Result.ManuscriptHash == "" {
		t.Fatalf("result = %+v", result)
	}
	if !strings.HasPrefix(result.Basis.Label, "saved project, file modified ") {
		t.Fatalf("basis = %+v", result.Basis)
	}
	if len(result.Result.Report.Regions) != 1 || result.Result.Report.TextComplete(Thresholds{MinParagraphPresent: DefaultThresholds.MinParagraphPresent, MaxMissingRun: 1}) {
		t.Fatalf("a two-word tail must be reported and fail a one-word missing-run limit: %+v", result.Result.Report)
	}
}

// The linked REAPER file can be anywhere the narrator keeps it, in the project folder at any depth or in a separate DAW folder: the check
// reads the file it is pointed at, so where it lives never refuses a run.
func TestAFileOutsideTheProjectFolderIsChecked(t *testing.T) {
	p := newTestProject(t)
	data, err := os.ReadFile(p.rpp)
	if err != nil {
		t.Fatal(err)
	}
	for name, dir := range map[string]string{
		"a separate folder":          t.TempDir(),
		"a subfolder of the project": filepath.Join(p.dir, "REAPER", "Book"),
	} {
		t.Run(name, func(t *testing.T) {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			moved := filepath.Join(dir, "Book.rpp")
			if err := os.WriteFile(moved, data, 0o600); err != nil {
				t.Fatal(err)
			}
			// The project names its audio relative to itself, as REAPER writes it, so the audio sits beside the moved file.
			if err := os.CopyFS(filepath.Join(dir, "media"), os.DirFS(filepath.Join(p.dir, "media"))); err != nil {
				t.Fatal(err)
			}
			config := Config{Project: p.dir, Python: "python", ProjectFile: func() (string, error) { return moved, nil }, LoadManuscript: p.loadManuscript}
			service := New(config, (&fakeSidecar{present: 8}).launcher(), nil)

			state := run(t, service, testRequest())

			if state.Phase != PhaseComplete {
				t.Fatalf("state = %+v, want a complete run", state)
			}
			if got := latestRecord(t, p).ProjectFile.Path; got != moved {
				t.Fatalf("record names %q, want the file it read, %q", got, moved)
			}
		})
	}
}

func TestTheSidecarIsGivenOnlyPathsBuiltFromTheSavedProject(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	request := testRequest()
	request.Transcription = Transcription{Model: "medium", ModelDir: `C:\models\medium`, Language: "en"}
	request.Alignment = AlignmentParams{MaxMisreadRun: 5, MinAnchorRun: 2}

	run(t, service, request)

	sidecar.mu.Lock()
	launch := sidecar.launches[0]
	sidecar.mu.Unlock()
	if launch[0] != "python-sidecar" || launch[1] != "compare.py" || launch[2] != "--coverage" {
		t.Fatalf("launch = %v", launch)
	}
	args := flags(launch)
	for _, name := range []string{"--manifest", "--words-dir", "--out", "--progress"} {
		if !strings.HasPrefix(args[name], runsDir(p.dir)+string(filepath.Separator)) {
			t.Fatalf("%s = %q is not under the run folder", name, args[name])
		}
	}
	if args["--manuscript"] != filepath.Join(p.dir, brand.ProjectFolder, "manuscript", "manuscript.json") || args["--chapter-id"] != testChapter {
		t.Fatalf("args = %v", args)
	}
	if args["--model"] != "medium" || args["--model-dir"] != `C:\models\medium` || args["--language"] != "en" {
		t.Fatalf("args = %v", args)
	}
	// The host aligns, so the alignment parameters go to its aligner, never to the sidecar.
	if _, given := args["--max-misread-run"]; given {
		t.Fatalf("the sidecar must not be given the alignment parameters: %v", args)
	}
	aligns := sidecar.alignments()
	if len(aligns) != 1 || aligns[0].Params.MaxMisreadRun != 5 || aligns[0].Params.MinAnchorRun != 2 || aligns[0].Model != "medium" ||
		aligns[0].Language == nil || *aligns[0].Language != "en" || aligns[0].WordsReport != args["--out"] || aligns[0].ChapterID != testChapter {
		t.Fatalf("the alignment = %+v", aligns)
	}
}

func TestTheManifestListsActiveTakesInPlayOrderWithPlayedRangesAndMutedItems(t *testing.T) {
	p := newTestProject(t)
	p.items = []testItem{
		{guid: "{ITEM-B}", source: "media/b.wav", position: 20, length: 4, soffs: 1, playrate: 1.5},
		{guid: "{ITEM-A}", source: "media/a.wav", position: 0, length: 10, soffs: 5, playrate: 1},
		{guid: "{MUTED}", source: "media/a.wav", position: 12, length: 2, soffs: 30, playrate: 1, muted: true},
		{guid: "{MUTED-MIDI}", position: 15, length: 2, playrate: 1, muted: true, kind: "MIDI"},
	}
	p.writeRPP()
	service := p.service(&fakeSidecar{})
	project, _, err := service.savedProject()
	if err != nil {
		t.Fatal(err)
	}

	planned, err := buildPlan(project, testTrack, evidence.OncePerPass(p.dir, evidence.Identify))
	if err != nil {
		t.Fatal(err)
	}

	manifest := planned.manifest()
	want := []ManifestItem{
		{Index: 0, ItemGUID: "{ITEM-A}", SourceFile: filepath.Join(p.dir, "media", "a.wav"), StartOffset: 5, Length: 10},
		{Index: 1, ItemGUID: "{MUTED}", SourceFile: filepath.Join(p.dir, "media", "a.wav"), StartOffset: 30, Length: 2, Muted: true},
		{Index: 2, ItemGUID: "{ITEM-B}", SourceFile: filepath.Join(p.dir, "media", "b.wav"), StartOffset: 1, Length: 6},
	}
	if manifest.SchemaVersion != 1 || len(manifest.Items) != len(want) {
		t.Fatalf("manifest = %+v", manifest)
	}
	for i, item := range manifest.Items {
		name := item.WordsFile
		item.WordsFile = ""
		if item != want[i] {
			t.Fatalf("item %d = %+v, want %+v", i, item, want[i])
		}
		if !strings.HasPrefix(name, "w-") || strings.ContainsAny(name, `/\:`) {
			t.Fatalf("words file %q is not a plain name", name)
		}
	}
	if planned.mutedLeft != 1 || planned.overlapping != 0 {
		t.Fatalf("plan = %+v", planned)
	}
}

func TestOverlappingItemsAreCountedAndTwoItemsPlayingOneRangeShareAWordsFile(t *testing.T) {
	p := newTestProject(t)
	p.items = []testItem{
		{guid: "{ONE}", source: "media/a.wav", position: 0, length: 10, playrate: 1},
		{guid: "{TWO}", source: "media/a.wav", position: 8, length: 10, playrate: 1},
	}
	p.writeRPP()
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)

	run(t, service, testRequest())

	if got := sidecar.transcriptions(); len(got) != 1 {
		t.Fatalf("one played range must be transcribed once, got %v", got)
	}
	if record := latestRecord(t, p); record.Counts["overlappingItems"] != 1 {
		t.Fatalf("counts = %v", record.Counts)
	}
}

func TestAnAllCachedRunTranscribesNothing(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	run(t, service, testRequest())

	run(t, service, testRequest())

	if got := sidecar.transcriptions(); len(got) != 2 {
		t.Fatalf("the second run transcribed again: %v", got)
	}
	if record := latestRecord(t, p); record.Counts["itemsSeeded"] != 2 || record.Counts["wordsStored"] != 0 {
		t.Fatalf("counts = %v", record.Counts)
	}
}

func TestAOneItemEditIsStaleAndOnlyThatItemIsTranscribedAgain(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	run(t, service, testRequest())
	p.items[1].length = 9 // item B now plays more of its source
	p.writeRPP()

	stale := currentResult(t, service, DefaultAlignmentParams)
	run(t, service, testRequest())

	if stale.State != evidence.StateStale || !slices.Contains(stale.Reasons, string(evidence.ReasonItemTrimmed)) {
		t.Fatalf("after the edit: %+v", stale)
	}
	if got := sidecar.transcriptions(); !slices.Equal(got, []string{"{ITEM-A}", "{ITEM-B}", "{ITEM-B}"}) {
		t.Fatalf("transcribed %v, want only item B again", got)
	}
	if !currentResult(t, service, DefaultAlignmentParams).Current() {
		t.Fatal("the new run must be current")
	}
}

func TestANarrowingTrimAndAMoveReuseTheCachedWords(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	run(t, service, testRequest())
	p.items[0].soffs, p.items[0].length = 6, 8 // trimmed on both sides
	p.items[1].position = 40                   // moved
	p.writeRPP()

	run(t, service, testRequest())

	if got := sidecar.transcriptions(); len(got) != 2 {
		t.Fatalf("a narrowing trim or a move transcribed again: %v", got)
	}
}

func TestItemsSharingASourceKeepTheirOwnRangesInTheCache(t *testing.T) {
	p := newTestProject(t)
	p.items = []testItem{
		{guid: "{ONE}", source: "media/a.wav", position: 0, length: 5, soffs: 0, playrate: 1},
		{guid: "{TWO}", source: "media/a.wav", position: 5, length: 5, soffs: 60, playrate: 1},
	}
	p.writeRPP()
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	run(t, service, testRequest())

	run(t, service, testRequest())

	if got := sidecar.transcriptions(); len(got) != 2 {
		t.Fatalf("two ranges of one source must both stay cached: %v", got)
	}
}

func TestAMutedItemIsListedButNeverTranscribed(t *testing.T) {
	p := newTestProject(t)
	p.items[1].muted = true
	p.writeRPP()
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)

	run(t, service, testRequest())

	if got := sidecar.transcriptions(); !slices.Equal(got, []string{"{ITEM-A}"}) {
		t.Fatalf("transcribed %v", got)
	}
	record := latestRecord(t, p)
	if !slices.Contains(record.Scope.ItemGUIDs, "{ITEM-B}") {
		t.Fatalf("the muted item must be listed: %+v", record.Scope)
	}
}

func TestCancelKeepsTheFinishedItemsAndRecordsAPartialRun(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{pauseAfter: 1, paused: make(chan struct{}), resume: make(chan struct{})}
	service := p.service(sidecar)
	if _, err := service.Start(testRequest()); err != nil {
		t.Fatal(err)
	}
	<-sidecar.paused

	service.Cancel()
	close(sidecar.resume)
	service.Wait()

	state := service.State()
	if state.Phase != PhaseCancelled || service.Busy() {
		t.Fatalf("state = %+v", state)
	}
	record := latestRecord(t, p)
	if record.Outcome != evidence.LedgerPartial || record.Counts["wordsStored"] != 1 {
		t.Fatalf("record = %+v", record)
	}
	if result := currentResult(t, service, DefaultAlignmentParams); result.State != evidence.StateNever {
		t.Fatalf("a partial run must never read as current: %+v", result)
	}

	next := &fakeSidecar{}
	nextService := p.service(next)
	run(t, nextService, testRequest())
	if got := next.transcriptions(); !slices.Equal(got, []string{"{ITEM-B}"}) {
		t.Fatalf("after a cancel only the unfinished item is transcribed, got %v", got)
	}
}

func TestAFailedSidecarRecordsAFailedRunWithItsMessage(t *testing.T) {
	p := newTestProject(t)
	service := p.service(&fakeSidecar{exitCode: 1, errorMessage: "The Whisper model could not be loaded."})

	state := run(t, service, testRequest())

	if state.Phase != PhaseFailed || state.Message != "The Whisper model could not be loaded." || service.Busy() {
		t.Fatalf("state = %+v", state)
	}
	if record := latestRecord(t, p); record.Outcome != evidence.LedgerFailed || record.Counts["wordsStored"] != 2 {
		t.Fatalf("record = %+v", record)
	}
	if result := currentResult(t, service, DefaultAlignmentParams); result.State != evidence.StateNever || result.Result != nil {
		t.Fatalf("result = %+v", result)
	}
}

func TestAFailureWithNoMessageNamesTheExitCode(t *testing.T) {
	p := newTestProject(t)
	state := run(t, p.service(&fakeSidecar{exitCode: 3}), testRequest())
	if state.Phase != PhaseFailed || state.Message != "The recording check stopped with exit code 3." {
		t.Fatalf("state = %+v", state)
	}
}

func TestResultsThatCannotBeReadFailTheRun(t *testing.T) {
	p := newTestProject(t)
	state := run(t, p.service(&fakeSidecar{badResults: true}), testRequest())
	if state.Phase != PhaseFailed || !strings.Contains(state.Message, "could not be read") {
		t.Fatalf("state = %+v", state)
	}
	if record := latestRecord(t, p); record.Outcome != evidence.LedgerFailed {
		t.Fatalf("record = %+v", record)
	}
}

func TestAnInputEditedDuringTheRunFailsItInsteadOfRecordingItComplete(t *testing.T) {
	edits := map[string]func(p *testProject){
		"the chapter text": func(p *testProject) { p.writeManuscript(testDocument, "Chapter One", "Something else entirely.") },
		"the equivalences": func(p *testProject) { p.writeFile("TranscriptCompare/equivalences.csv", "grey,gray") },
	}
	for name, edit := range edits {
		t.Run(name, func(t *testing.T) {
			p := newTestProject(t)
			state := run(t, p.service(&fakeSidecar{during: func() { edit(p) }}), testRequest())

			if state.Phase != PhaseFailed || !strings.Contains(state.Message, "changed during the recording check") {
				t.Fatalf("state = %+v", state)
			}
			if record := latestRecord(t, p); record.Outcome != evidence.LedgerFailed {
				t.Fatalf("record = %+v", record)
			}
		})
	}
}

func TestALaunchFailureWritesNothingAndLeavesTheServiceIdle(t *testing.T) {
	p := newTestProject(t)
	service := p.service(&fakeSidecar{launchErr: errors.New("no such file")})

	_, err := service.Start(testRequest())

	if err == nil || !strings.Contains(err.Error(), "no such file") || service.Busy() {
		t.Fatalf("err = %v busy = %v", err, service.Busy())
	}
	if recordCount(t, p) != 0 {
		t.Fatal("a run that never started must not be recorded")
	}
}

func TestRefusalsAreTypedAndRunNothing(t *testing.T) {
	cases := []struct {
		name   string
		change func(p *testProject, config *Config, request *Request)
		want   Reason
	}{
		{"a missing source", func(p *testProject, _ *Config, _ *Request) { _ = os.Remove(filepath.Join(p.dir, "media", "b.wav")) }, ReasonSourceMissing},
		{"an unmapped chapter", func(p *testProject, _ *Config, _ *Request) {
			_ = evidence.NewMappingStore(p.dir).Clear(testDocument, testTrack)
		}, ReasonUnmapped},
		{"two tracks for one chapter", func(p *testProject, _ *Config, _ *Request) { p.confirm(testDocument, "{EXTRA-0}", testChapter) }, ReasonMultipleTracks},
		{"a mapped track that is gone", func(p *testProject, _ *Config, _ *Request) {
			_ = evidence.NewMappingStore(p.dir).Clear(testDocument, testTrack)
			p.confirm(testDocument, "{GONE}", testChapter)
		}, ReasonMappedTrackMissing},
		{"an unsupported item", func(p *testProject, _ *Config, _ *Request) { p.items[0].kind = "MIDI"; p.writeRPP() }, ReasonUnsupportedItem},
		{"only muted items", func(p *testProject, _ *Config, _ *Request) {
			p.items[0].muted, p.items[1].muted = true, true
			p.writeRPP()
		}, ReasonNoItems},
		{"an empty played range", func(p *testProject, _ *Config, _ *Request) { p.items[0].playrate = 0; p.writeRPP() }, ReasonItemUnreadable},
		{"a Front Matter chapter", func(_ *testProject, _ *Config, request *Request) { request.ChapterID = "c-0002" }, ReasonNotNarration},
		{"an unknown chapter", func(_ *testProject, _ *Config, request *Request) { request.ChapterID = "c-0099" }, ReasonChapterNotFound},
		{"no manuscript", func(p *testProject, _ *Config, _ *Request) {
			_ = os.Remove(filepath.Join(p.dir, brand.ProjectFolder, "manuscript", "manuscript.json"))
		}, ReasonNoManuscript},
		{"a project file elsewhere that does not exist", func(_ *testProject, config *Config, _ *Request) {
			config.ProjectFile = func() (string, error) { return filepath.Join(os.TempDir(), "elsewhere.rpp"), nil }
		}, ReasonProjectUnreadable},
		{"a chosen file that is not a REAPER project", func(p *testProject, config *Config, _ *Request) {
			config.ProjectFile = func() (string, error) { return filepath.Join(p.dir, "notes.txt"), nil }
		}, ReasonNoProjectFile},
		{"no project file chosen", func(_ *testProject, config *Config, _ *Request) {
			config.ProjectFile = func() (string, error) { return "", errors.New("choose a project file") }
		}, ReasonNoProjectFile},
		{"an unreadable project file", func(p *testProject, _ *Config, _ *Request) { _ = os.WriteFile(p.rpp, []byte("not a project"), 0o600) }, ReasonProjectUnreadable},
		{"invalid alignment parameters", func(_ *testProject, _ *Config, request *Request) { request.Alignment.MinAnchorRun = 0 }, ReasonInvalidParams},
		{"no model", func(_ *testProject, _ *Config, request *Request) { request.Transcription.Model = "" }, ReasonInvalidParams},
		{"no sidecar", func(_ *testProject, config *Config, _ *Request) { config.Python = "" }, ReasonSidecarMissing},
		{"no project", func(_ *testProject, config *Config, _ *Request) { config.Project = "" }, ReasonNoProject},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			p := newTestProject(t)
			p.tracks = 1
			p.writeRPP()
			sidecar := &fakeSidecar{}
			config := Config{Project: p.dir, Python: "python", ProjectFile: func() (string, error) { return p.rpp, nil }, LoadManuscript: p.loadManuscript}
			request := testRequest()
			tc.change(p, &config, &request)
			service := New(config, sidecar.launcher(), nil)

			_, err := service.Start(request)

			if reason, ok := ReasonOf(err); !ok || reason != tc.want {
				t.Fatalf("err = %v, want reason %s", err, tc.want)
			}
			if len(sidecar.launches) != 0 || service.Busy() {
				t.Fatal("a refused run must not launch the sidecar or stay busy")
			}
			if tc.want != ReasonNoProject && recordCount(t, p) != 0 {
				t.Fatal("a refused run must not be recorded")
			}
		})
	}
}

func TestOnlyOneRunAtATime(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{pauseAfter: 1, paused: make(chan struct{}), resume: make(chan struct{})}
	service := p.service(sidecar)
	if _, err := service.Start(testRequest()); err != nil {
		t.Fatal(err)
	}
	<-sidecar.paused

	_, err := service.Start(testRequest())
	close(sidecar.resume)
	service.Wait()

	if reason, ok := ReasonOf(err); !ok || reason != ReasonBusy {
		t.Fatalf("err = %v", err)
	}
	if service.Busy() || service.State().Phase != PhaseComplete {
		t.Fatalf("the first run must finish normally: %+v", service.State())
	}
}

func waitFor(t *testing.T, condition func() bool) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for !condition() {
		if time.Now().After(deadline) {
			t.Fatal("timed out")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestProgressIsReportedAndNeverMovesBackwards(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{pauseAfter: 1, paused: make(chan struct{}), resume: make(chan struct{})}
	var mu sync.Mutex
	var seen []State
	service := New(Config{Project: p.dir, Python: "python", ProjectFile: func() (string, error) { return p.rpp, nil }, LoadManuscript: p.loadManuscript},
		sidecar.launcher(), func(state State) { mu.Lock(); seen = append(seen, state); mu.Unlock() })
	service.pollInterval = time.Millisecond
	if _, err := service.Start(testRequest()); err != nil {
		t.Fatal(err)
	}
	<-sidecar.paused
	waitFor(t, func() bool { return service.State().Percent == 50 })
	progress := sidecar.lastArgs()["--progress"]

	// The sidecar's ASCII "..." reaches the dialog as the one-character ellipsis the host's own messages use (R3PR2-22).
	progressLine(progress, "TRANSCRIBE", 30, "Transcribing item 2/3... 0:41 / 1:30")
	waitFor(t, func() bool { return service.State().Message == "Transcribing item 2/3… 0:41 / 1:30" })
	progressLine(progress, "TRANSCRIBE", 20, "a lower percent")
	waitFor(t, func() bool { return service.State().Message == "a lower percent" })
	progressLine(progress, "TRANSCRIBE", 999, "not a percent")
	time.Sleep(20 * time.Millisecond)
	state := service.State()
	close(sidecar.resume)
	service.Wait()

	if state.Percent != 50 || state.Message != "a lower percent" {
		t.Fatalf("state = %+v, want the percent to stay at 50 and the bad line ignored", state)
	}
	mu.Lock()
	defer mu.Unlock()
	if seen[0].Phase != PhaseRunning || seen[len(seen)-1].Phase != PhaseComplete {
		t.Fatalf("states = %+v", seen)
	}
	if seen[0].Message != "Starting the recording check…" {
		t.Fatalf("first message = %q, want one ellipsis character", seen[0].Message)
	}
	for i := 1; i < len(seen); i++ {
		if seen[i].Percent < seen[i-1].Percent {
			t.Fatalf("percent moved backwards: %+v", seen)
		}
	}
}

func TestCancelWithNoRunDoesNothing(t *testing.T) {
	p := newTestProject(t)
	service := p.service(&fakeSidecar{})
	service.Cancel()
	service.Wait()
	if state := service.State(); state.Phase != PhaseIdle {
		t.Fatalf("state = %+v", state)
	}
}

// State, Busy and Cancel are called from bindings while the watch goroutine
// updates the job; under -race this pins that every access is locked.
func TestStateAndCancelAreSafeWhileARunIsInFlight(t *testing.T) {
	p := newTestProject(t)
	service := p.service(&fakeSidecar{})
	if _, err := service.Start(testRequest()); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 200 {
				_ = service.State()
				_ = service.Busy()
			}
			service.Cancel()
		}()
	}
	wg.Wait()
	service.Wait()
	if phase := service.State().Phase; phase != PhaseComplete && phase != PhaseCancelled {
		t.Fatalf("phase = %s", phase)
	}
}

func TestTheSidecarIsToldHowToSplitTheAudioAndWhichWordsToDoubtOnTheFirstPassOnly(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)
	service.config.Machine = func() Machine { return Machine{CPUs: 8, FreeMemoryMB: 16384} }
	request := testRequest()
	request.Parallel = Parallel{Workers: 3, ChunkSeconds: 120, OverlapSeconds: 8}
	request.UnsureBelow = 0.55

	run(t, service, request)

	sidecar.mu.Lock()
	launch := sidecar.launches[0]
	sidecar.mu.Unlock()
	args := flags(launch)
	if args["--parallel-workers"] != "3" || args["--chunk-seconds"] != "120" || args["--chunk-overlap-seconds"] != "8" || args["--unsure-below"] != "0.55" {
		t.Fatalf("args = %v", args)
	}
}

func TestTheSidecarIsSentThePlannedCountForEachStagesModel(t *testing.T) {
	for _, tc := range []struct {
		name      string
		machine   Machine
		model     string
		requested int
		want      string
	}{
		{"automatic, tiny, 8 cores, 16 GB: half the cores", Machine{CPUs: 8, FreeMemoryMB: 16384}, "tiny", 0, "4"},
		{"automatic, large-v3, 8 cores, 4 GB: one copy fits", Machine{CPUs: 8, FreeMemoryMB: 4096}, "large-v3", 0, "1"},
		{"automatic, small, 16 cores, memory unread: the model's cap", Machine{CPUs: 16}, "small", 0, "4"},
		{"a named 2 is sent as 2", Machine{CPUs: 8, FreeMemoryMB: 16384}, "small", 2, "2"},
		{"a named 6 on 4 cores is sent as 4", Machine{CPUs: 4, FreeMemoryMB: 16384}, "small", 6, "4"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			p := newTestProject(t)
			sidecar := &fakeSidecar{}
			service := p.service(sidecar)
			service.config.Machine = func() Machine { return tc.machine }
			request := testRequest()
			request.Transcription.Model = tc.model
			request.Parallel = Parallel{Workers: tc.requested, ChunkSeconds: 120, OverlapSeconds: 8}

			run(t, service, request)

			sidecar.mu.Lock()
			launch := sidecar.launches[0]
			sidecar.mu.Unlock()
			if got := flags(launch)["--parallel-workers"]; got != tc.want {
				t.Fatalf("--parallel-workers = %q, want %s", got, tc.want)
			}
			if plan := service.WorkerPlan(request); strconv.Itoa(plan.Workers) != tc.want {
				t.Fatalf("WorkerPlan says %+v, the sidecar was sent %s", plan, tc.want)
			}
		})
	}
}

func TestABackgroundOrSharedRunPlansWithItsShareOfTheComputer(t *testing.T) {
	p := newTestProject(t)
	service := p.service(&fakeSidecar{})
	service.config.Machine = func() Machine { return Machine{CPUs: 16, FreeMemoryMB: 65536} }
	request := testRequest()
	request.Transcription.Model = "tiny"

	if got := service.WorkerPlan(request).Workers; got != 8 {
		t.Fatalf("the whole computer: %d, want 16/2", got)
	}
	request.CPUs = 4
	if got := service.WorkerPlan(request); got.Workers != 2 || got.CPUs != 4 {
		t.Fatalf("a background budget of 4: %+v, want 2 workers on 4", got)
	}
	request.CPUs, request.Concurrent = 0, 4
	if got := service.WorkerPlan(request); got.Workers != 2 || got.FreeMemoryMB != 16384 {
		t.Fatalf("one of 4 chapters: %+v, want 2 workers on 4 processors and a quarter of the memory", got)
	}
	request.Concurrent = 0
	request.Recheck, request.UnsureBelow, request.Pipeline = Transcription{Model: "large-v3"}, 0.5, true
	service.config.Machine = func() Machine { return Machine{CPUs: 16, FreeMemoryMB: 4096} }
	if got := service.WorkerPlan(request); got.Workers != 1 {
		t.Fatalf("a pipelined large-v3 beside tiny in 4 GB: %+v, want 1", got)
	}
}

func TestNoUnsureFlagIsSentWhenNoDoubtIsAsked(t *testing.T) {
	p := newTestProject(t)
	sidecar := &fakeSidecar{}
	service := p.service(sidecar)

	run(t, service, testRequest())

	sidecar.mu.Lock()
	launch := sidecar.launches[0]
	sidecar.mu.Unlock()
	args := flags(launch)
	if _, given := args["--unsure-below"]; given {
		t.Fatalf("args = %v", args)
	}
	if _, given := args["--chunk-seconds"]; given {
		t.Fatalf("a zero Parallel is the sidecar's own default, so nothing is sent: %v", args)
	}
}

// A chapter linked to a REAPER folder of voices (docs/prds/booth-voice-tracks.prd.md, phase 2b): the recording check covers the
// items on every track inside the folder, in play order, and none on the track after the folder.
func TestThePlanOfAFolderOfVoicesCoversEveryTrackInsideIt(t *testing.T) {
	p := newTestProject(t)
	p.items = []testItem{
		{guid: "{NARRATOR}", source: "media/a.wav", position: 0, length: 10, playrate: 1},
		{guid: "{VEYRA}", source: "media/b.wav", position: 10, length: 4, playrate: 1},
	}
	p.writeRPP()
	service := p.service(&fakeSidecar{})
	saved, _, err := service.savedProject()
	if err != nil {
		t.Fatal(err)
	}
	only := saved.Tracks[0]
	narrator, veyra, after := only, only, only
	narrator.GUID, narrator.Depth, narrator.Items = "{N}", 1, only.Items[:1]
	veyra.GUID, veyra.Depth, veyra.Items = "{V}", 1, only.Items[1:]
	after.GUID = "{AFTER}"
	project := saved
	project.Tracks = []tracks.Track{{GUID: "{FOLDER}", Name: "Chapter 3", IsFolder: true}, veyra, narrator, after}

	planned, err := buildPlan(project, "{FOLDER}", evidence.OncePerPass(p.dir, evidence.Identify))
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, item := range planned.manifest().Items {
		got = append(got, item.ItemGUID)
	}
	if strings.Join(got, ",") != "{NARRATOR},{VEYRA}" {
		t.Fatalf("items = %v, want the two voices' items in play order and none from the track after the folder", got)
	}
	if planned.trackGUID != "{FOLDER}" {
		t.Fatalf("plan track = %q, want the folder the chapter is linked to", planned.trackGUID)
	}
}

// A track the narrator marked as not a voice (a music bed) is not the chapter's audio: the recording check plans the voices only, so the
// bed is neither transcribed nor counted in the chapter's fingerprint (#3557).
func TestThePlanOfAFolderLeavesOutATrackMarkedAsNotAVoice(t *testing.T) {
	p := newTestProject(t)
	p.items = []testItem{
		{guid: "{NARRATOR}", source: "media/a.wav", position: 0, length: 10, playrate: 1},
		{guid: "{BED}", source: "media/b.wav", position: 0, length: 400, playrate: 1},
	}
	p.writeRPP()
	service := p.service(&fakeSidecar{})
	saved, _, err := service.savedProject()
	if err != nil {
		t.Fatal(err)
	}
	only := saved.Tracks[0]
	narrator, bed := only, only
	narrator.GUID, narrator.Depth, narrator.Items = "{N}", 1, only.Items[:1]
	bed.GUID, bed.Depth, bed.Items = "{BEDTRACK}", 1, only.Items[1:]
	project := saved
	project.Tracks = []tracks.Track{{GUID: "{FOLDER}", Name: "Chapter 3", IsFolder: true}, narrator, bed}
	identify := evidence.OncePerPass(p.dir, evidence.Identify)

	every, err := buildPlan(project, "{FOLDER}", identify)
	if err != nil {
		t.Fatal(err)
	}
	// The plan knows nothing of chapter links: a track another chapter is linked to inside this folder is planned like any child, which is the
	// owner's rule that a folder and its children are one chapter's voices except a marked one (#3594). A rule that dropped linked tracks here
	// would fail this count.
	if got := len(every.manifest().Items); got != 2 {
		t.Fatalf("with no rule the plan holds %d items, want both", got)
	}
	planned, err := buildPlan(project.WithAudioSkip(func(guid string) bool { return guid == "{BEDTRACK}" }), "{FOLDER}", identify)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, item := range planned.manifest().Items {
		got = append(got, item.ItemGUID)
	}
	if strings.Join(got, ",") != "{NARRATOR}" {
		t.Fatalf("items = %v, want the narrator's only", got)
	}
	if reflect.DeepEqual(planned.fingerprint, every.fingerprint) {
		t.Fatal("the bed is part of the chapter fingerprint: marking it must change what the check is of")
	}
}

// writeFolderProject saves a project whose confirmed track is a folder holding a narrator and a music bed, each with one item.
func writeFolderProject(p *testProject) {
	p.t.Helper()
	item := func(guid string, position, length float64, source string) string {
		return fmt.Sprintf("    <ITEM\n      POSITION %g\n      LENGTH %g\n      MUTE 0 0\n      IGUID %s\n      NAME take\n      SOFFS 0\n      PLAYRATE 1 1 0 -1 0 0.0025\n      GUID %s-take\n      <SOURCE WAVE\n        FILE %q\n      >\n    >\n", position, length, guid, strings.TrimSuffix(guid, "}"), source)
	}
	rpp := "<REAPER_PROJECT 0.1 \"7.80/win64\" 1789970042 0\n" +
		"  <TRACK " + testTrack + "\n    NAME \"Chapter One\"\n    ISBUS 1 1\n    TRACKID " + testTrack + "\n  >\n" +
		"  <TRACK {NARRATOR-TRACK}\n    NAME \"Narrator\"\n    ISBUS 0 0\n    TRACKID {NARRATOR-TRACK}\n" + item("{NARRATOR}", 0, 10, "media/a.wav") + "  >\n" +
		"  <TRACK {BED-TRACK}\n    NAME \"Music bed\"\n    ISBUS 2 -1\n    TRACKID {BED-TRACK}\n" + item("{BED}", 0, 400, "media/b.wav") + "  >\n>\n"
	if err := os.WriteFile(p.rpp, []byte(rpp), 0o600); err != nil {
		p.t.Fatal(err)
	}
	later := time.Now().Add(time.Hour)
	_ = os.Chtimes(p.rpp, later, later)
}

// The service hands the project to Config.ChapterAudio before it plans, so the manifest the sidecar reads holds the voices' items only:
// a music bed inside the chapter's folder is not transcribed (#3557).
func TestTheManifestTheSidecarReadsLeavesOutTheTracksChapterAudioSkips(t *testing.T) {
	itemsOf := func(skip func(guid string) bool) string { // the item GUIDs the sidecar transcribed, sorted
		p := newTestProject(t)
		p.items = []testItem{{guid: "{NARRATOR}", source: "media/a.wav", position: 0, length: 10, playrate: 1}, {guid: "{BED}", source: "media/b.wav", position: 0, length: 400, playrate: 1}}
		p.writeRPP() // writes the media the folder project below names
		writeFolderProject(p)
		sidecar := &fakeSidecar{}
		config := Config{Project: p.dir, Python: "python-sidecar", Backend: "compare.py", ProjectFile: func() (string, error) { return p.rpp, nil }, LoadManuscript: p.loadManuscript, Align: sidecar.align}
		if skip != nil {
			config.ChapterAudio = func(project tracks.Project) tracks.Project { return project.WithAudioSkip(skip) }
		}
		service := New(config, sidecar.launcher(), nil)
		service.pollInterval = time.Millisecond
		run(t, service, testRequest())
		got := append([]string(nil), sidecar.transcriptions()...)
		slices.Sort(got)
		return strings.Join(got, ",")
	}
	if got := itemsOf(nil); got != "{BED},{NARRATOR}" {
		t.Fatalf("with no rule the manifest holds %q, want both tracks' items", got)
	}
	if got := itemsOf(func(guid string) bool { return guid == "{BED-TRACK}" }); got != "{NARRATOR}" {
		t.Fatalf("manifest items = %q, want the narrator's only", got)
	}
}

// #3593: a chapter linked to a folder of voices reads current after its own run, because the read fingerprints the same tracks the plan did:
// the voices' items, and not a music bed the chapter's audio rule leaves out.
func TestAFolderLinkedChapterReadsCurrentAfterItsRunAndOnlyAMarkedBedIsLeftOut(t *testing.T) {
	skipBed := func(guid string) bool { return guid == "{BED-TRACK}" }
	setup := func(skip func(guid string) bool) (*Service, *testProject) {
		p := newTestProject(t)
		p.items = []testItem{{guid: "{NARRATOR}", source: "media/a.wav", position: 0, length: 10, playrate: 1}, {guid: "{BED}", source: "media/b.wav", position: 0, length: 400, playrate: 1}}
		p.writeRPP()
		writeFolderProject(p)
		sidecar := &fakeSidecar{}
		config := Config{Project: p.dir, Python: "python-sidecar", Backend: "compare.py", ProjectFile: func() (string, error) { return p.rpp, nil }, LoadManuscript: p.loadManuscript, Align: sidecar.align}
		if skip != nil {
			config.ChapterAudio = func(project tracks.Project) tracks.Project { return project.WithAudioSkip(skip) }
		}
		service := New(config, sidecar.launcher(), nil)
		service.pollInterval = time.Millisecond
		run(t, service, testRequest())
		return service, p
	}
	for name, skip := range map[string]func(string) bool{"with no bed marked": nil, "with the bed marked": skipBed} {
		t.Run(name, func(t *testing.T) {
			service, _ := setup(skip)
			if got := currentResult(t, service, testRequest().Alignment); got.State != evidence.StateCurrent {
				t.Fatalf("State/Reasons = %q/%v, want current right after the run", got.State, got.Reasons)
			}
		})
	}
	t.Run("marking the bed after the run makes the check stale, unmarking it again makes it current", func(t *testing.T) {
		service, _ := setup(nil)
		service.config.ChapterAudio = func(project tracks.Project) tracks.Project { return project.WithAudioSkip(skipBed) }
		if got := currentResult(t, service, testRequest().Alignment); got.State != evidence.StateStale {
			t.Fatalf("State = %q, want stale: the bed the run read is no longer the chapter's audio", got.State)
		}
		service.config.ChapterAudio = nil
		if got := currentResult(t, service, testRequest().Alignment); got.State != evidence.StateCurrent {
			t.Fatalf("State = %q, want current once the bed counts again", got.State)
		}
	})
}

func TestTheFinishedMessageNamesTheChapterWhenItHasAHeading(t *testing.T) {
	summary := Summary{PresentTokens: 2140, BodyTokens: 2140}
	for title, want := range map[string]string{
		"Down the\n  Rabbit-Hole": "Checked Down the Rabbit-Hole · text present 2,140 of 2,140 words.",
		"  ":                      "Text present: 2,140 of 2,140 words.",
		"CHAPTER VIII.":           "Checked CHAPTER VIII. · text present 2,140 of 2,140 words.",
		strings.Repeat("é", 80):   "Checked " + strings.Repeat("é", 39) + "… · text present 2,140 of 2,140 words.",
		"Chapter 8:":              "Checked Chapter 8 · text present 2,140 of 2,140 words.",
	} {
		if got := finishedMessage(title, summary); got != want {
			t.Errorf("finishedMessage(%q) = %q, want %q", title, got, want)
		}
	}
}
