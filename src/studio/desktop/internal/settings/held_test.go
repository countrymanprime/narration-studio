package settings

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"desktop/internal/persist"
)

// heldStore is a store over three settings files of its own: the repository's defaults, this computer's and a project's.
func heldStore(t *testing.T) (store *Store, projectFile string) {
	t.Helper()
	t.Setenv("APPDATA", t.TempDir())
	repo, project := t.TempDir(), t.TempDir()
	store = New(repo, project)
	for _, scope := range []string{"global", "project"} {
		value := "debug"
		if err := store.Save("General", scope, map[string]*string{"log_verbosity": &value}); err != nil {
			t.Fatal(err)
		}
	}
	return store, ProjectFile(project)
}

func decodedDuring(work func()) int64 {
	before, _ := persist.Work()
	work()
	after, _ := persist.Work()
	return after - before
}

func TestLookupsOfUnchangedFilesDecodeEachFileOnce(t *testing.T) {
	store, _ := heldStore(t)
	decoded := decodedDuring(func() {
		for range 50 {
			store.Effective("General", "log_verbosity", "")
			store.Effective("General", "notifications", "")
		}
	})
	// The project file and the global file; the repository has no defaults file.
	if decoded != 2 {
		t.Fatalf("100 lookups decoded %d files, want 2", decoded)
	}
}

func TestARewriteOfTheSameSizeAndTimeIsSeen(t *testing.T) {
	store, path := heldStore(t)
	if value, _ := store.Effective("General", "log_verbosity", ""); value != "debug" {
		t.Fatalf("value = %q", value)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	changed := []byte(string(raw))
	for i := range changed {
		if string(changed[i:min(i+5, len(changed))]) == "debug" {
			copy(changed[i:], "quiet")
		}
	}
	if err := os.WriteFile(path, changed, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, time.Now(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if value, _ := store.Effective("General", "log_verbosity", ""); value != "quiet" {
		t.Fatalf("value after the rewrite = %q, want quiet", value)
	}
}

func TestAWriteIsSeenByTheNextReadAndLeavesTheHeldDocumentAlone(t *testing.T) {
	store, _ := heldStore(t)
	before := store.Project("General")
	held := store.readDocument(store.projectPath(), persist.NarratorData)
	value := "normal"
	if err := store.Save("General", "project", map[string]*string{"log_verbosity": &value}); err != nil {
		t.Fatal(err)
	}
	if got, _ := store.Effective("General", "log_verbosity", ""); got != "normal" || before["log_verbosity"] != "debug" {
		t.Fatalf("after the save: %q, before %q", got, before["log_verbosity"])
	}
	if section, _ := held["General"].(map[string]any); section["log_verbosity"] != "debug" {
		t.Fatalf("the save changed a document a reader holds: %v", section)
	}
}

// A snapshot reads each file once: a file removed after its first lookup still answers, and the store itself sees the removal.
func TestASnapshotReadsEachFileOnce(t *testing.T) {
	store, path := heldStore(t)
	if err := os.Remove(filepath.Join(os.Getenv("APPDATA"), filepath.Base(filepath.Dir(globalPath())), "global-settings.json")); err != nil {
		t.Fatal(err)
	}
	view := store.Snapshot()
	view.Effective("General", "log_verbosity", "")
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if value, source := view.Effective("General", "log_verbosity", ""); value != "debug" || source != "project" {
		t.Fatalf("the snapshot read the file again: %q from %q", value, source)
	}
	if _, source := store.Effective("General", "log_verbosity", ""); source == "project" {
		t.Fatal("the store kept answering from a removed file")
	}
}

// A helper takes a snapshot of the store it is handed, which may be one already: it must not read the files a second time.
func TestASnapshotOfASnapshotIsTheSame(t *testing.T) {
	store, _ := heldStore(t)
	view := store.Snapshot()
	if view.Snapshot() != view {
		t.Fatal("a nested snapshot reads the files again")
	}
}
