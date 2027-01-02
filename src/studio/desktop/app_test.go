package main

import (
	"desktop/internal/brand"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport/reaper"
	"desktop/internal/layout"
	"desktop/internal/manuscript"
	"desktop/internal/project"
	"desktop/internal/recents"
	"desktop/internal/settings"
	"desktop/internal/transcript"
	"desktop/internal/tts"
	"github.com/wailsapp/wails/v3/pkg/application"
)

func TestResourceKeyChangesWithEmbeddedContent(t *testing.T) {
	first := fstest.MapFS{"cmd/app/resources/config.json": {Data: []byte(`{"version":1}`)}}
	second := fstest.MapFS{"cmd/app/resources/config.json": {Data: []byte(`{"version":2}`)}}

	firstKey, err := resourceKeyFor(first)
	if err != nil {
		t.Fatal(err)
	}
	secondKey, err := resourceKeyFor(second)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(firstKey, "v1-") {
		t.Fatalf("key %q lacks its cache namespace", firstKey)
	}
	if firstKey == secondKey {
		t.Fatal("different embedded resources must not share an extraction cache")
	}
}

func TestHostAPIVersionMatchesTheCurrentDesktopContract(t *testing.T) {
	if hostAPIVersion != 182 {
		t.Fatalf("host API version = %d, want 182; update it with src/studio/ui/src/hostApi.ts", hostAPIVersion)
	}
}

// The application's own version is stamped at build time (scripts/release/wails-build.mjs, -X main.version); a build without the
// stamp is a development build, and Bootstrap carries whichever it is so Settings can show it.
func TestBootstrapReportsTheApplicationVersion(t *testing.T) {
	host := newTestHost(t)
	if got := host.Bootstrap()["version"]; got != version {
		t.Fatalf("bootstrap version = %#v, want the stamped variable %q", got, version)
	}
	host.version = "9.8.7"
	if got := host.Bootstrap()["version"]; got != "9.8.7" {
		t.Fatalf("bootstrap version = %#v, want the host's version 9.8.7", got)
	}
}

func TestAnUnstampedBuildIsADevelopmentBuild(t *testing.T) {
	if version != developmentVersion {
		t.Skipf("this test binary was stamped with %q", version)
	}
	if developmentVersion != "0.0.0-dev" {
		t.Fatalf("development version = %q, want 0.0.0-dev", developmentVersion)
	}
}

func TestBootstrapReportsCanonicalNarratableTotals(t *testing.T) {
	project := t.TempDir()
	path := filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	data := `{"schemaVersion":1,"documentId":"book","importedAt":"2026-01-01T00:00:00Z","importer":{"format":"markdown"},"source":{"fileName":"book.md"},"chapters":[{"wordCount":100,"contentKind":"opening"},{"wordCount":1200,"contentKind":"narration"},{"wordCount":400,"contentKind":"reference"},{"wordCount":800}]}`
	if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
		t.Fatal(err)
	}
	host := newTestHost(t)
	host.config.projectFolder = project
	boot := host.Bootstrap()
	manuscript, ok := boot["manuscript"].(map[string]any)
	if !ok || manuscript["narratableWordCount"] != 2000 || manuscript["narratableChapterCount"] != 2 {
		t.Fatalf("bootstrap manuscript totals = %#v", boot["manuscript"])
	}
}

func TestBootstrapOffersAManuscriptFileFoundInTheProjectFolder(t *testing.T) {
	project := t.TempDir()
	if err := os.WriteFile(filepath.Join(project, "Manuscript.docx"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	host := newTestHost(t)
	host.config.projectFolder = project
	boot := host.Bootstrap()
	candidate, ok := boot["manuscriptCandidate"].(map[string]any)
	if boot["manuscript"] != nil || !ok || candidate["name"] != "Manuscript.docx" {
		t.Fatalf("bootstrap = manuscript %#v candidate %#v", boot["manuscript"], boot["manuscriptCandidate"])
	}
}

func TestPollWorkJobTailsSidecarProgressAndLogOnce(t *testing.T) {
	dir := t.TempDir()
	progress, logPath := filepath.Join(dir, "progress.txt"), filepath.Join(dir, "log.txt")
	job := &workJob{percent: 1}
	var logAt int64

	if err := os.WriteFile(progress, []byte("EXTRACT|30|Finding people, places, and organizations...\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(logPath, []byte("Reading canonical manuscript\nLoaded 120 paragraphs\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pollWorkJob(job, progress, logPath, &logAt)
	if job.percent != 30 || job.message != "Finding people, places, and organizations..." || len(job.logs) != 2 {
		t.Fatalf("first poll: percent %d message %q logs %#v", job.percent, job.message, job.logs)
	}

	pollWorkJob(job, progress, logPath, &logAt)
	if len(job.logs) != 2 {
		t.Fatalf("an unchanged log must not be re-read: %#v", job.logs)
	}

	if err := os.WriteFile(progress, []byte("LOAD|5|Reading manuscript...\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	file, err := os.OpenFile(logPath, os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := file.WriteString("Merging generated entries\n"); err != nil {
		t.Fatal(err)
	}
	_ = file.Close()
	pollWorkJob(job, progress, logPath, &logAt)
	if job.percent != 30 {
		t.Fatalf("progress moved backwards to %d", job.percent)
	}
	if len(job.logs) != 3 || job.logs[2] != "Merging generated entries" {
		t.Fatalf("appended line was not picked up: %#v", job.logs)
	}
}

func TestVoiceDownloadSizeIncludesEveryVerifiedFile(t *testing.T) {
	voice := tts.Voice{Files: []tts.File{{Name: "voice.onnx", Size: 10}, {Name: "voice.onnx.json", Size: 4}}}
	if size := voiceDownloadSize(voice); size != 14 {
		t.Fatalf("download size = %d, want 14", size)
	}
}

func TestResolveDeveloperSidecarsUsesCheckoutVirtualEnvironment(t *testing.T) {
	root := t.TempDir()
	python := filepath.Join(root, ".venv", "Scripts", "python.exe")
	if os.PathSeparator != '\\' {
		python = filepath.Join(root, ".venv", "bin", "python")
	}
	if err := os.MkdirAll(filepath.Dir(python), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(python, nil, 0o700); err != nil {
		t.Fatal(err)
	}
	host := &Host{config: config{repoRoot: root}}
	host.resolveDeveloperSidecars()
	if host.config.manuscriptPython != python || host.config.comparePython != python {
		t.Fatalf("sidecar Python = %#v", host.config)
	}
	if host.config.manuscriptBackend == "" || host.config.compareBackend == "" {
		t.Fatalf("sidecar backends = %#v", host.config)
	}
}

func TestParseConfigArgsUsesForwardedSecondInstanceArguments(t *testing.T) {
	config := parseConfigArgs(`C:\repo`, []string{"--project-folder", `C:\books\novel`, "--session-dir", `C:\books\novel\session`, "--daw", "reaper"})
	if config.projectFolder != `C:\books\novel` || config.sessionDir != `C:\books\novel\session` || config.daw != "reaper" {
		t.Fatalf("forwarded config = %#v", config)
	}
}

// TestParseConfigArgsReadsProjectFile pins that the REAPER launcher passes
// --project-file so a second launch (and first launch) can map the rpp back to
// its own project.
func TestParseConfigArgsReadsProjectFile(t *testing.T) {
	config := parseConfigArgs(`C:\repo`, []string{"--project-file", `C:\books\novel\Book.rpp`, "--daw", "REAPER"})
	if config.projectFile != `C:\books\novel\Book.rpp` {
		t.Fatalf("projectFile = %q, want %q", config.projectFile, `C:\books\novel\Book.rpp`)
	}
}

// TestParseConfigArgsWithNoProjectFileLeavesItEmpty covers the unsaved-REAPER-project
// case: the launcher passes an empty --project-file, and an absent flag
// entirely (a standalone launch) must behave the same way.
func TestParseConfigArgsWithNoProjectFileLeavesItEmpty(t *testing.T) {
	config := parseConfigArgs(`C:\repo`, []string{"--daw", "REAPER"})
	if config.projectFile != "" {
		t.Fatalf("projectFile = %q, want empty", config.projectFile)
	}
}

// TestResolveProjectFileMapsAnRppToItsLinkedProjectEvenOutsideTheRppsOwnFolder
// pins that the rpp may live outside its project's folder, so the match comes
// from the manifest's link, not from next.projectFolder (which the launcher
// only ever sets to the rpp's own containing folder).
func TestResolveProjectFileMapsAnRppToItsLinkedProjectEvenOutsideTheRppsOwnFolder(t *testing.T) {
	projectsDir := t.TempDir()
	rppFolder := t.TempDir()
	rpp := filepath.Join(rppFolder, "Book.rpp")
	if err := os.WriteFile(rpp, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	projectFolder := filepath.Join(projectsDir, "Alice")
	if err := os.MkdirAll(projectFolder, 0o755); err != nil {
		t.Fatal(err)
	}
	link, err := project.BuildDawLink(projectFolder, rpp)
	if err != nil {
		t.Fatal(err)
	}
	manifest := project.New("Alice", time.Now())
	manifest.DawProjectFile = &link
	if err := manifest.Save(projectFolder); err != nil {
		t.Fatal(err)
	}

	next := resolveProjectFile(nil, projectsDir, config{projectFile: rpp, projectFolder: rppFolder, projectName: "Book"})
	if next.projectFolder != projectFolder {
		t.Fatalf("projectFolder = %q, want the linked project %q, not the rpp's own folder", next.projectFolder, projectFolder)
	}
	if next.projectName != "Alice" {
		t.Fatalf("projectName = %q, want %q", next.projectName, "Alice")
	}
}

// TestResolveProjectFileWithNoMatchKeepsTheLaunchersGuess pins that an existing
// REAPER session with no link yet still attaches the rpp's own folder as
// before, unchanged.
func TestResolveProjectFileWithNoMatchKeepsTheLaunchersGuess(t *testing.T) {
	projectsDir := t.TempDir()
	next := resolveProjectFile(nil, projectsDir, config{projectFile: filepath.Join(t.TempDir(), "Book.rpp"), projectFolder: "guessed-folder", projectName: "Book"})
	if next.projectFolder != "guessed-folder" || next.projectName != "Book" {
		t.Fatalf("next = %#v, want the launcher's guess unchanged", next)
	}
}

// TestResolveProjectFileWithNoProjectFileIsANoOp covers the unsaved-REAPER-project
// case: nothing to match, so config passes through unchanged and the
// caller's existing empty-projectFolder handling opens the picker.
func TestResolveProjectFileWithNoProjectFileIsANoOp(t *testing.T) {
	next := resolveProjectFile(nil, t.TempDir(), config{projectFolder: "", projectName: "Unsaved REAPER project"})
	if next.projectFolder != "" || next.projectName != "Unsaved REAPER project" {
		t.Fatalf("next = %#v, want unchanged", next)
	}
}

// TestOnSecondInstanceMapsTheRppToItsLinkedProjectInsteadOfTheRppsOwnFolder
// pins the link match end to end through the real second-instance path: a relaunch from
// REAPER must not silently replace the narrator's chosen project with the
// rpp's own (now decoupled) folder when a link exists elsewhere.
func TestOnSecondInstanceMapsTheRppToItsLinkedProjectInsteadOfTheRppsOwnFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("HOME", home)
	projectsDir := filepath.Join(home, project.DefaultDirName)
	rppFolder := t.TempDir()
	rpp := filepath.Join(rppFolder, "Book.rpp")
	if err := os.WriteFile(rpp, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	projectFolder := filepath.Join(projectsDir, "Alice")
	if err := os.MkdirAll(projectFolder, 0o755); err != nil {
		t.Fatal(err)
	}
	link, err := project.BuildDawLink(projectFolder, rpp)
	if err != nil {
		t.Fatal(err)
	}
	manifest := project.New("Alice", time.Now())
	manifest.DawProjectFile = &link
	if err := manifest.Save(projectFolder); err != nil {
		t.Fatal(err)
	}

	host := newTestHost(t)
	host.onSecondInstance(application.SecondInstanceData{Args: []string{
		"--project-folder", rppFolder,
		"--project-name", "Book",
		"--project-file", rpp,
		"--daw", "REAPER",
	}})
	if host.config.projectFolder != projectFolder {
		t.Fatalf("projectFolder = %q, want the linked project %q", host.config.projectFolder, projectFolder)
	}
}

func TestCanAttachRejectsPreparedImportAndActiveTranscript(t *testing.T) {
	host := newTestHost(t)
	host.manuscript.Begin("draft.md")
	if host.canAttachLocked() {
		t.Fatal("prepared manuscript import must prevent a project switch")
	}
	host.manuscript = manuscript.New("")
	project := t.TempDir()
	canonical := filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")
	if err := os.MkdirAll(filepath.Dir(canonical), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(canonical, []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	client, err := bridge.New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	host.transcript = transcript.NewWithReview(transcript.Config{Project: project}, reaper.ReviewFor(client), host.settings, host.sidecars, nil)
	if err := host.transcript.Start(map[string]string{}); err != nil {
		t.Fatal(err)
	}
	if host.canAttachLocked() {
		t.Fatal("active transcript state must prevent a project switch")
	}
}

func TestAttachProjectLockedAppliesFolderNameAndDaw(t *testing.T) {
	host := newTestHost(t)
	project := t.TempDir()
	next := host.config
	next.projectFolder, next.projectName, next.daw = project, "My Book", "Standalone"
	attached, reason := host.attachProjectLocked(next)
	if !attached || reason != "" {
		t.Fatalf("attachProjectLocked() = (%v, %q), want (true, \"\")", attached, reason)
	}
	if host.config.projectFolder != project || host.config.projectName != "My Book" || host.config.daw != "Standalone" {
		t.Fatalf("config after attach = %#v", host.config)
	}
	if host.transcript == nil || host.guide == nil {
		t.Fatal("attachProjectLocked must reconfigure project-scoped services")
	}
}

func TestAttachProjectLockedRejectsEmptyFolder(t *testing.T) {
	host := newTestHost(t)
	before := host.config
	next := host.config
	next.projectName, next.daw = "Name", "Standalone"
	attached, reason := host.attachProjectLocked(next)
	if attached {
		t.Fatal("an empty folder must not attach")
	}
	if reason != "No project folder was provided." {
		t.Fatalf("reason = %q", reason)
	}
	if host.config != before {
		t.Fatalf("config changed on rejected attach: %#v", host.config)
	}
}

func TestAttachProjectLockedRefusesWhenBusy(t *testing.T) {
	host := newTestHost(t)
	host.manuscript.Begin("draft.md")
	before := host.config
	next := host.config
	next.projectFolder, next.projectName, next.daw = t.TempDir(), "Busy Book", "Standalone"
	attached, reason := host.attachProjectLocked(next)
	if attached {
		t.Fatal("busy host must refuse to attach")
	}
	if reason != "The app is busy, so the current project was left unchanged." {
		t.Fatalf("reason = %q", reason)
	}
	if host.config != before {
		t.Fatalf("config changed while busy: %#v", host.config)
	}
}

func TestConfigureLockedToleratesAbsentSessionDirAndProjectFolder(t *testing.T) {
	root := t.TempDir()
	host := newTestHost(t)
	host.configureLocked(parseConfigArgs(root, []string{}))

	boot := host.Bootstrap()
	if boot["projectFolder"] != "" {
		t.Fatalf("projectFolder = %#v, want empty", boot["projectFolder"])
	}
	if boot["manuscript"] != nil {
		t.Fatalf("manuscript = %#v, want nil", boot["manuscript"])
	}
	if host.transcript == nil || host.guide == nil {
		t.Fatal("project-scoped services must still be constructed with no project folder")
	}
}

func TestProjectCreateInMakesDirectoryAndManifestAndAttaches(t *testing.T) {
	host := newTestHost(t)
	parent := t.TempDir()
	raw, err := host.ProjectCreateIn(parent, "New Book")
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatal(err)
	}
	if result["switched"] != true {
		t.Fatalf("result = %#v, want switched:true", result)
	}
	want := filepath.Join(parent, "New Book")
	if _, err := os.Stat(want); err != nil {
		t.Fatalf("project folder was not created: %v", err)
	}
	if _, err := os.Stat(project.Path(want)); err != nil {
		t.Fatalf("project manifest was not created: %v", err)
	}
	if host.config.projectFolder != want {
		t.Fatalf("projectFolder = %q, want %q", host.config.projectFolder, want)
	}
	if host.config.projectName != "New Book" {
		t.Fatalf("projectName = %q, want %q", host.config.projectName, "New Book")
	}
}

func TestProjectCreateInDefaultsAnEmptyParentToTheProjectsDirectory(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("HOME", home)
	host := newTestHost(t)
	raw, err := host.ProjectCreateIn("", "Default Location Book")
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatal(err)
	}
	if result["switched"] != true {
		t.Fatalf("result = %#v, want switched:true", result)
	}
	want := filepath.Join(home, project.DefaultDirName, "Default Location Book")
	if host.config.projectFolder != want {
		t.Fatalf("projectFolder = %q, want %q", host.config.projectFolder, want)
	}
}

func TestProjectDefaultLocationNamesTheFolderAnEmptyParentCreatesIn(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("HOME", home)
	raw, err := NewHost().ProjectDefaultLocation()
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(home, project.DefaultDirName); result["path"] != want {
		t.Fatalf("path = %#v, want %q", result["path"], want)
	}
}

func TestProjectCreateInRequiresANonEmptyName(t *testing.T) {
	host := newTestHost(t)
	if _, err := host.ProjectCreateIn(t.TempDir(), ""); err == nil {
		t.Fatal("ProjectCreateIn() error = nil, want an error for an empty name")
	}
}

func TestProjectCreateInRejectsAnInvalidName(t *testing.T) {
	host := newTestHost(t)
	if _, err := host.ProjectCreateIn(t.TempDir(), "CON"); err == nil {
		t.Fatal("ProjectCreateIn() error = nil, want an error for a reserved name")
	}
}

func TestProjectCreateInRefusesACollisionWithoutTouchingTheExistingFolder(t *testing.T) {
	host := newTestHost(t)
	parent := t.TempDir()
	existing := filepath.Join(parent, "Taken")
	if err := os.MkdirAll(existing, 0o755); err != nil {
		t.Fatal(err)
	}
	marker := filepath.Join(existing, "keep.txt")
	if err := os.WriteFile(marker, []byte("keep"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := host.ProjectCreateIn(parent, "Taken"); err == nil {
		t.Fatal("ProjectCreateIn() error = nil, want an error for a name collision")
	}
	if _, err := os.Stat(marker); err != nil {
		t.Fatalf("a refused create must not touch the existing folder: %v", err)
	}
	if _, err := os.Stat(project.Path(existing)); !os.IsNotExist(err) {
		t.Fatal("a refused create must not write a manifest into the existing folder")
	}
}

func TestProjectCreateInRefusesWithoutCreatingTheFolderWhenBusy(t *testing.T) {
	host := newTestHost(t)
	host.manuscript.Begin("draft.md")
	before := host.config
	parent := t.TempDir()
	raw, err := host.ProjectCreateIn(parent, "Busy Book")
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatal(err)
	}
	if result["switched"] != false {
		t.Fatalf("result = %#v, want switched:false", result)
	}
	if reason, _ := result["reason"].(string); reason != attachBusyReason {
		t.Fatalf("reason = %q, want the busy reason", reason)
	}
	if _, err := os.Stat(filepath.Join(parent, "Busy Book")); !os.IsNotExist(err) {
		t.Fatalf("a refused create must not leave the folder behind (stat error: %v)", err)
	}
	if host.config != before {
		t.Fatalf("config changed on a refused create: %#v", host.config)
	}
}

func TestProjectCreateInRequiresAnAbsoluteParent(t *testing.T) {
	host := newTestHost(t)
	relative := "relative-parent-that-must-not-exist"
	t.Cleanup(func() { _ = os.RemoveAll(relative) })
	_, err := host.ProjectCreateIn(relative, "Book")
	if err == nil || !strings.Contains(err.Error(), "absolute") {
		t.Fatalf("err = %v, want an error saying the location must be absolute", err)
	}
	if _, statErr := os.Stat(relative); !os.IsNotExist(statErr) {
		t.Fatalf("a relative parent must not create a folder under the working directory (stat error: %v)", statErr)
	}
}

func TestProjectSwitchRefusesWhenBusy(t *testing.T) {
	host := newTestHost(t)
	host.manuscript.Begin("draft.md")
	raw, err := host.ProjectSwitch(t.TempDir(), "Busy Book")
	if err != nil {
		t.Fatal(err)
	}
	var result map[string]any
	if err := json.Unmarshal([]byte(raw), &result); err != nil {
		t.Fatal(err)
	}
	if result["switched"] != false {
		t.Fatalf("result = %#v, want switched:false", result)
	}
	if reason, _ := result["reason"].(string); reason == "" {
		t.Fatal("expected a non-empty busy reason")
	}
}

func TestProjectSwitchTouchesRecents(t *testing.T) {
	host := newTestHost(t)
	host.recents = recents.New(filepath.Join(t.TempDir(), "recent-projects.json"))
	project := t.TempDir()
	if _, err := host.ProjectSwitch(project, "My Project"); err != nil {
		t.Fatal(err)
	}
	entries, err := host.recents.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Path != filepath.Clean(project) || entries[0].Name != "My Project" {
		t.Fatalf("recents = %#v", entries)
	}
}

func TestProjectRecentsEncodesTheStoredList(t *testing.T) {
	host := newTestHost(t)
	host.recents = recents.New(filepath.Join(t.TempDir(), "recent-projects.json"))
	project := t.TempDir()
	if err := host.recents.Touch(project, "My Project"); err != nil {
		t.Fatal(err)
	}
	raw, err := host.ProjectRecents()
	if err != nil {
		t.Fatal(err)
	}
	var entries []recents.Entry
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name != "My Project" {
		t.Fatalf("entries = %#v", entries)
	}
}

func TestProjectRecentsReturnsEmptyArrayWithNoStore(t *testing.T) {
	host := &Host{}
	raw, err := host.ProjectRecents()
	if err != nil {
		t.Fatal(err)
	}
	if raw != "[]" {
		t.Fatalf("raw = %q, want an empty JSON array", raw)
	}
}

func TestProjectRemoveRecentDropsTheEntry(t *testing.T) {
	host := newTestHost(t)
	host.recents = recents.New(filepath.Join(t.TempDir(), "recent-projects.json"))
	first := t.TempDir()
	second := t.TempDir()
	if err := host.recents.Touch(first, "First"); err != nil {
		t.Fatal(err)
	}
	if err := host.recents.Touch(second, "Second"); err != nil {
		t.Fatal(err)
	}
	raw, err := host.ProjectRemoveRecent(first)
	if err != nil {
		t.Fatal(err)
	}
	var entries []recents.Entry
	if err := json.Unmarshal([]byte(raw), &entries); err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 || entries[0].Name != "Second" {
		t.Fatalf("entries = %#v, want only %q left", entries, "Second")
	}
}

func TestProjectRemoveRecentReturnsEmptyArrayWithNoStore(t *testing.T) {
	host := &Host{}
	raw, err := host.ProjectRemoveRecent(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if raw != "[]" {
		t.Fatalf("raw = %q, want an empty JSON array", raw)
	}
}

func TestProjectSelectFolderRejectsWhenHostNotReady(t *testing.T) {
	host := newTestHost(t)
	if _, err := host.ProjectSelectFolder(); err == nil || !strings.Contains(err.Error(), "not ready") {
		t.Fatalf("err = %v, want a not-ready error", err)
	}
}

func TestOnSecondInstanceRefreshesSessionDirFromNewArgs(t *testing.T) {
	host := newTestHost(t)
	host.config.sessionDir = `C:\old\session`
	host.onSecondInstance(application.SecondInstanceData{Args: []string{
		"--project-folder", t.TempDir(),
		"--session-dir", `C:\new\session`,
		"--daw", "REAPER",
	}})
	if host.config.sessionDir != `C:\new\session` {
		t.Fatalf("sessionDir = %q, want the second launch's session dir", host.config.sessionDir)
	}
}

func TestWriteReaperLauncherPathRefreshesMovedExecutable(t *testing.T) {
	root := t.TempDir()
	if err := writeReaperLauncherPath(root, `C:\old\`+brand.Name+`.exe`); err != nil {
		t.Fatal(err)
	}
	if err := writeReaperLauncherPath(root, `D:\moved\`+brand.Name+`.exe`); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(root, "reaper", brand.Executable+"-app-path.txt")
	bytes, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := string(bytes), "D:\\moved\\"+brand.Name+".exe\n"; got != want {
		t.Fatalf("launcher target = %q, want %q", got, want)
	}
}

// A progress line that cannot be read keeps the last good progress and is reported once, not zeroed and not on every poll.
func TestPollWorkJobKeepsTheLastGoodProgressWhenALineIsMalformedAndReportsItOnce(t *testing.T) {
	dir := t.TempDir()
	progress, logPath := filepath.Join(dir, "progress.txt"), filepath.Join(dir, "log.txt")
	var reports []string
	job := &workJob{percent: 1, report: func(kind, message string) { reports = append(reports, kind+" "+message) }}
	var logAt int64

	if err := os.WriteFile(progress, []byte("EXTRACT|40|Finding names\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pollWorkJob(job, progress, logPath, &logAt)
	if err := os.WriteFile(progress, []byte("EXTRACT|forty|Finding names\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	pollWorkJob(job, progress, logPath, &logAt)
	pollWorkJob(job, progress, logPath, &logAt)

	if job.percent != 40 || job.message != "Finding names" {
		t.Fatalf("percent %d, message %q: a bad line must keep the last good progress", job.percent, job.message)
	}
	if len(reports) != 1 || !strings.HasPrefix(reports[0], "progress_line_ignored ") {
		t.Fatalf("reports = %v, want exactly one", reports)
	}
}

// The settings store configureLocked builds for a project is the one the narrator's settings are read through, so it must carry the
// reporter: a corrupt settings file is kept and the narrator told, not lost in silence.
func TestTheProjectSettingsStoreReportsACorruptFileToTheNarrator(t *testing.T) {
	appData := t.TempDir()
	t.Setenv("APPDATA", appData)
	t.Setenv("USERPROFILE", appData)
	host := newTestHost(t)
	var notices []string
	host.persist.Notify = func(text string) { notices = append(notices, text) }
	path := filepath.Join(appData, brand.DataFolder, "global-settings.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(`{"General": `), 0o600); err != nil {
		t.Fatal(err)
	}

	host.mu.Lock()
	host.configureLocked(host.config)
	host.mu.Unlock()
	_ = host.services().settings.Global("General")

	if len(notices) != 1 || !strings.Contains(notices[0], "settings") {
		t.Fatalf("notices = %v: the store configureLocked builds must report to the narrator", notices)
	}
}

func TestAReaperTakeTheAppStartedBlocksAProjectSwitch(t *testing.T) {
	host := newTestHost(t)
	if !host.idle() || !host.canAttach() {
		t.Fatal("a host with no take and every job idle must allow a project switch")
	}
	host.readAloudRecordingChapter = "ch-1"
	host.mu.RLock()
	idle, canAttach := host.idleLocked(), host.canAttachLocked()
	host.mu.RUnlock()
	if idle || canAttach {
		t.Fatalf("idleLocked() = %v, canAttachLocked() = %v with a take running, want both false", idle, canAttach)
	}
	if host.idle() {
		t.Fatal("idle() gates the update swap and must be false while the take runs")
	}
	next := host.config
	next.projectFolder = t.TempDir()
	host.mu.Lock()
	attached, reason := host.attachProjectLocked(next)
	host.mu.Unlock()
	if attached || reason != attachBusyReason {
		t.Fatalf("attachProjectLocked() = (%v, %q), want the busy-host refusal", attached, reason)
	}
}

func TestATakeTheAppDidNotStartDoesNotBlockAProjectSwitch(t *testing.T) {
	host := newTestHost(t)
	// REAPER recording on its own leaves readAloudRecordingChapter empty: the app holds no handle to stop it.
	if !host.canAttach() {
		t.Fatal("a take the app did not start must not block a project switch")
	}
}

func TestTheProjectSwitchBlockLiftsWhenTheTakeEnds(t *testing.T) {
	host := newTestHost(t)
	host.readAloudRecordingChapter = "ch-1"
	if host.canAttach() {
		t.Fatal("the take must block the switch")
	}
	host.clearReadAloudRecording()
	if !host.canAttach() || !host.idle() {
		t.Fatal("clearing the take must make the host idle again")
	}
}

// Script.definition_source is offered as web, local or api and reads as web on a fresh install; a save outside the three is refused and
// leaves the stored choice as it was.
func TestSettingsDefinitionSourceDefaultsToWebAndRefusesAnUnknownValue(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	host := newTestHost(t)
	host.settings = settings.New(layout.FindRoot("."), t.TempDir())
	field := func() map[string]any {
		t.Helper()
		fields, err := host.settingsForScope("global")
		if err != nil {
			t.Fatal(err)
		}
		for _, field := range fields["Script"].([]map[string]any) {
			if field["key"] == "definition_source" {
				return field
			}
		}
		t.Fatal("Script has no definition_source field")
		return nil
	}
	first := field()
	if got := fmt.Sprint(first["choices"]); got != "[web local api]" {
		t.Fatalf("choices = %s, want [web local api]", got)
	}
	if first["effectiveValue"] != "web" || first["isSet"] != false {
		t.Fatalf("fresh field = %v, want web and unset", first)
	}
	local, unknown := "local", "thesaurus"
	if err := host.saveSettings("Script", "global", map[string]*string{"definition_source": &local}); err != nil {
		t.Fatal(err)
	}
	if err := host.saveSettings("Script", "global", map[string]*string{"definition_source": &unknown}); err == nil {
		t.Fatal("saving an unknown definition source must fail")
	}
	if got := field()["effectiveValue"]; got != "local" {
		t.Fatalf("after a refused save the source is %v, want local", got)
	}
}

// Editing.fx_cap_pct is the Effects tab's coverage cap: a whole percent from 1 to 100 that reads as 10 on a fresh install. A save outside the
// range, or not a whole number, is refused and leaves the stored cap as it was. The tool's fields are pinned as the Effects tab reads them:
// unset (tests/fixtures/contracts/settings-fx-cap.json) and with 25 saved for the project (settings-fx-cap-set.json).
func TestSettingsFxCapDefaultsToTenAndRefusesAValueOutOfRange(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	host := newTestHost(t)
	host.settings = settings.New(layout.FindRoot("."), t.TempDir())
	editing := func() []map[string]any {
		t.Helper()
		fields, err := host.settingsForScope("project")
		if err != nil {
			t.Fatal(err)
		}
		return fields["Editing"].([]map[string]any)
	}
	field := func() map[string]any {
		t.Helper()
		for _, field := range editing() {
			if field["key"] == "fx_cap_pct" {
				return field
			}
		}
		t.Fatal("Editing has no fx_cap_pct field")
		return nil
	}
	first := field()
	if first["kind"] != "number" || first["effectiveValue"] != "10" || first["isSet"] != false {
		t.Fatalf("fresh field = %v, want a number reading 10, unset", first)
	}
	if got := fmt.Sprint(first["number"]); !strings.Contains(got, "min:1") || !strings.Contains(got, "max:100") || !strings.Contains(got, "step:1") {
		t.Fatalf("range = %s, want 1 to 100 in steps of 1", got)
	}
	contractfile.Check(t, "settings-fx-cap", map[string]any{"Editing": editing()})
	cap := "25"
	if err := host.saveSettings("Editing", "project", map[string]*string{"fx_cap_pct": &cap}); err != nil {
		t.Fatal(err)
	}
	for _, refused := range []string{"0", "101", "12.5", "ten"} {
		value := refused
		if err := host.saveSettings("Editing", "project", map[string]*string{"fx_cap_pct": &value}); err == nil {
			t.Fatalf("saving a cap of %q must fail", refused)
		}
	}
	if got := field()["effectiveValue"]; got != "25" {
		t.Fatalf("after the refused saves the cap is %v, want 25", got)
	}
	contractfile.Check(t, "settings-fx-cap-set", map[string]any{"Editing": editing()})
}

// Booth.follow_chapter_in_daw (#3427) is a bool that reads on for a fresh install: going to a chapter in the Booth moves the DAW unless the
// narrator turned it off. Saved off it reads off, at the computer's scope the Booth reads it from.
func TestSettingsFollowChapterInDawDefaultsOnAndSavesOff(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	host := newTestHost(t)
	host.settings = settings.New(layout.FindRoot("."), t.TempDir())
	read := func() map[string]any {
		t.Helper()
		fields, err := host.settingsForScope("global")
		if err != nil {
			t.Fatal(err)
		}
		for _, field := range fields["Booth"].([]map[string]any) {
			if field["key"] == "follow_chapter_in_daw" {
				return field
			}
		}
		t.Fatal("Booth has no follow_chapter_in_daw field")
		return nil
	}
	if first := read(); first["kind"] != "bool" || first["effectiveValue"] != "true" || first["isSet"] != false {
		t.Fatalf("fresh field = %v, want a bool reading true, unset", first)
	}
	off := "false"
	if err := host.saveSettings("Booth", "global", map[string]*string{"follow_chapter_in_daw": &off}); err != nil {
		t.Fatal(err)
	}
	if saved := read(); saved["effectiveValue"] != "false" || saved["isSet"] != true {
		t.Fatalf("saved field = %v, want false and set", saved)
	}
}

// Booth.words_per_page is where the Booth draws its page breaks: a whole number of words from 50 to 1000 that reads as 250 (a manuscript
// page) on a fresh install. A save outside the range, or not a whole number, is refused and leaves the stored figure as it was. The tool's
// fields are pinned as the Booth reads them: unset (settings-words-per-page.json) and with 300 saved for the project
// (settings-words-per-page-set.json).
func TestSettingsWordsPerPageDefaultsTo250AndRefusesAValueOutOfRange(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	host := newTestHost(t)
	host.settings = settings.New(layout.FindRoot("."), t.TempDir())
	booth := func() []map[string]any {
		t.Helper()
		fields, err := host.settingsForScope("project")
		if err != nil {
			t.Fatal(err)
		}
		return fields["Booth"].([]map[string]any)
	}
	field := func() map[string]any {
		t.Helper()
		for _, field := range booth() {
			if field["key"] == "words_per_page" {
				return field
			}
		}
		t.Fatal("Booth has no words_per_page field")
		return nil
	}
	first := field()
	if first["kind"] != "number" || first["effectiveValue"] != "250" || first["isSet"] != false {
		t.Fatalf("fresh field = %v, want a number reading 250, unset", first)
	}
	if got := fmt.Sprint(first["number"]); !strings.Contains(got, "min:50") || !strings.Contains(got, "max:1000") || !strings.Contains(got, "step:1") {
		t.Fatalf("range = %s, want 50 to 1000 in steps of 1", got)
	}
	contractfile.Check(t, "settings-words-per-page", map[string]any{"Booth": booth()})
	figure := "300"
	if err := host.saveSettings("Booth", "project", map[string]*string{"words_per_page": &figure}); err != nil {
		t.Fatal(err)
	}
	for _, refused := range []string{"49", "1001", "250.5", "many"} {
		value := refused
		if err := host.saveSettings("Booth", "project", map[string]*string{"words_per_page": &value}); err == nil {
			t.Fatalf("saving %q words per page must fail", refused)
		}
	}
	if got := field()["effectiveValue"]; got != "300" {
		t.Fatalf("after the refused saves the figure is %v, want 300", got)
	}
	contractfile.Check(t, "settings-words-per-page-set", map[string]any{"Booth": booth()})
}

// TestResolveProjectFileFindsAProjectOutsideTheProjectsDirectoryThroughKnownFolders pins the owner's find: a project created outside
// the starting folder (ProjectCreateIn takes any absolute parent) did not recognise the REAPER project inside it, because only the
// projects directory was scanned and the launcher's guess (the rpp's own folder) won instead.
func TestResolveProjectFileFindsAProjectOutsideTheProjectsDirectoryThroughKnownFolders(t *testing.T) {
	projectsDir := t.TempDir()
	outside := filepath.Join(t.TempDir(), "My Book")
	if err := os.MkdirAll(outside, 0o755); err != nil {
		t.Fatal(err)
	}
	rpp := filepath.Join(outside, "reaper", "Book.rpp")
	if err := os.MkdirAll(filepath.Dir(rpp), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(rpp, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	link, err := project.BuildDawLink(outside, rpp)
	if err != nil {
		t.Fatal(err)
	}
	manifest := project.New("My Book", time.Now())
	manifest.DawProjectFile = &link
	if err := manifest.Save(outside); err != nil {
		t.Fatal(err)
	}
	launch := config{projectFile: rpp, projectFolder: filepath.Dir(rpp), projectName: "Book"}

	if got := resolveProjectFile(nil, projectsDir, launch); got.projectFolder != filepath.Dir(rpp) {
		t.Fatalf("without the known folders the launcher's guess is kept, got %q", got.projectFolder)
	}
	got := resolveProjectFile(nil, projectsDir, launch, outside)
	if got.projectFolder != outside || got.projectName != "My Book" {
		t.Fatalf("resolved to (%q, %q), want the linked project (%q, \"My Book\")", got.projectFolder, got.projectName, outside)
	}
}

// TestResolveProjectFileLockedSearchesTheOpenAndTheRecentProjects pins where the host gets its known folders from.
func TestResolveProjectFileLockedSearchesTheOpenAndTheRecentProjects(t *testing.T) {
	t.Setenv("USERPROFILE", t.TempDir())
	t.Setenv("HOME", t.TempDir())
	linked := func(root, name string) (folder, rpp string) {
		folder = filepath.Join(root, name)
		rpp = filepath.Join(folder, name+".rpp")
		if err := os.MkdirAll(folder, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(rpp, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
		link, err := project.BuildDawLink(folder, rpp)
		if err != nil {
			t.Fatal(err)
		}
		manifest := project.New(name, time.Now())
		manifest.DawProjectFile = &link
		if err := manifest.Save(folder); err != nil {
			t.Fatal(err)
		}
		return folder, rpp
	}
	root := t.TempDir()
	openFolder, openRpp := linked(root, "Open")
	recentFolder, recentRpp := linked(root, "Recent")
	recent := recents.New(filepath.Join(t.TempDir(), "recents.json"))
	if err := recent.Touch(recentFolder, "Recent"); err != nil {
		t.Fatal(err)
	}
	host := &Host{config: config{projectFolder: openFolder}, recents: recent}

	for _, tc := range []struct{ rpp, want string }{{openRpp, openFolder}, {recentRpp, recentFolder}} {
		got := host.resolveProjectFileLocked(config{projectFile: tc.rpp, projectFolder: filepath.Dir(tc.rpp)})
		if got.projectFolder != tc.want {
			t.Fatalf("%s resolved to %q, want %q", tc.rpp, got.projectFolder, tc.want)
		}
	}
	other := filepath.Join(root, "Unlinked", "Unlinked.rpp")
	if got := host.resolveProjectFileLocked(config{projectFile: other, projectFolder: filepath.Dir(other)}); got.projectFolder != filepath.Dir(other) {
		t.Fatalf("an unlinked rpp resolved to %q, want the launcher's guess", got.projectFolder)
	}
}

// A project's own words per page is that project's alone: another project keeps reading the figure for all projects (#2974).
func TestAProjectsOwnWordsPerPageLeavesAnotherProjectsAlone(t *testing.T) {
	t.Setenv("APPDATA", t.TempDir())
	host := newTestHost(t)
	first, second := t.TempDir(), t.TempDir()
	repo := layout.FindRoot(".")
	perPage := func(project string) any {
		t.Helper()
		host.settings = settings.New(repo, project)
		fields, err := host.settingsForScope("project")
		if err != nil {
			t.Fatal(err)
		}
		for _, field := range fields["Booth"].([]map[string]any) {
			if field["key"] == "words_per_page" {
				return field["effectiveValue"]
			}
		}
		t.Fatal("Booth has no words_per_page field")
		return nil
	}
	save := func(project, scope, value string) {
		t.Helper()
		host.settings = settings.New(repo, project)
		if err := host.saveSettings("Booth", scope, map[string]*string{"words_per_page": &value}); err != nil {
			t.Fatal(err)
		}
	}
	save(first, "global", "320")
	save(first, "project", "300")
	if got := perPage(first); got != "300" {
		t.Fatalf("the project with its own figure reads %v, want 300", got)
	}
	if got := perPage(second); got != "320" {
		t.Fatalf("the other project reads %v, want the figure for all projects, 320", got)
	}
}
