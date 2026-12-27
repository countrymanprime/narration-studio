package manuscript

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/brand"
)

const cannotStop = "This import is already writing to the project, so it cannot be stopped."

func written(project string) bool {
	_, err := os.Stat(filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json"))
	return err == nil
}

func TestCancelBeforeTheCommitStopsIt(t *testing.T) {
	project := t.TempDir()
	service := New(project)
	job := previewedImport(t, service, project)
	if err := service.Cancel(job.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := service.StartCommit(job.ID, false, Choices{}, nil); err == nil {
		t.Fatal("a cancelled import must not be committed")
	}
	if written(project) {
		t.Error("a cancelled import wrote the manuscript")
	}
	if state, _ := service.State(job.ID); state.Phase != "cancelled" {
		t.Errorf("phase = %q, want cancelled", state.Phase)
	}
}

// Back and the close button are pressed while the commit writes (#4940): no page may claim to have stopped it.
func TestCancelWhileWritingIsRefusedAndTheImportFinishes(t *testing.T) {
	project := t.TempDir()
	service := New(project)
	first := previewedImport(t, service, project)
	if _, err := service.Commit(first.ID, false, Choices{}); err != nil {
		t.Fatal(err)
	}
	ended := collectEnds(service)
	job := previewedImport(t, service, project)
	entered, leave := make(chan struct{}), make(chan struct{})
	post := func(func(int, string)) error {
		close(entered)
		<-leave
		return nil
	}
	if _, err := service.StartCommit(job.ID, true, Choices{}, post); err != nil {
		t.Fatal(err)
	}
	<-entered
	if err := service.Cancel(job.ID); err == nil || err.Error() != cannotStop {
		t.Errorf("Cancel = %v, want %q", err, cannotStop)
	}
	if state, _ := service.State(job.ID); state.Phase != "committing" {
		t.Errorf("phase = %q, want committing", state.Phase)
	}
	close(leave)
	got := expectEnd(t, ended)
	if got.Phase != "success" || !got.Replaced || !written(project) {
		t.Errorf("ended = %q replaced=%v written=%v", got.Phase, got.Replaced, written(project))
	}
	if err := service.Cancel(job.ID); err == nil || err.Error() != cannotStop {
		t.Errorf("Cancel after the write = %v, want %q", err, cannotStop)
	}
	if state, _ := service.State(job.ID); state.Phase != "success" {
		t.Errorf("phase after = %q, want success", state.Phase)
	}
}

func TestAFailedCommitSaysWhetherAnythingHadBeenCleared(t *testing.T) {
	for _, reset := range []bool{false, true} {
		project := t.TempDir()
		service := New(project)
		if reset {
			first := previewedImport(t, service, project)
			if _, err := service.Commit(first.ID, false, Choices{}); err != nil {
				t.Fatal(err)
			}
		}
		ended := collectEnds(service)
		job := previewedImport(t, service, project)
		failing := func(func(int, string)) error { return fmt.Errorf("the disk is full") }
		if _, err := service.StartCommit(job.ID, reset, Choices{}, failing); err != nil {
			t.Fatal(err)
		}
		got := expectEnd(t, ended)
		// A first import's post step runs after the manuscript is written, so it too stopped part way.
		if got.Phase != "error" || !got.Changed {
			t.Errorf("reset=%v: phase = %q changed = %v", reset, got.Phase, got.Changed)
		}
	}
	project := t.TempDir()
	service := New(project)
	ended := collectEnds(service)
	job := previewedImport(t, service, project)
	if err := os.Remove(filepath.Join(project, "book.md")); err != nil {
		t.Fatal(err)
	}
	if _, err := service.StartCommit(job.ID, false, Choices{}, nil); err != nil {
		t.Fatal(err)
	}
	if got := expectEnd(t, ended); got.Phase != "error" || got.Changed {
		t.Errorf("nothing was written: phase = %q changed = %v", got.Phase, got.Changed)
	}
}

func TestACancelledPreviewStaysCancelled(t *testing.T) {
	project := t.TempDir()
	service := New(project)
	source := filepath.Join(project, "book.md")
	if err := os.WriteFile(source, []byte("# Chapter One\nBody text.\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	job := service.Begin(source)
	claimed, err := service.beginPreview(job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if err := service.Cancel(job.ID); err != nil {
		t.Fatal(err)
	}
	service.runPreview(claimed, 1)
	if state, _ := service.State(job.ID); state.Phase != "cancelled" {
		t.Errorf("phase = %q, want cancelled", state.Phase)
	}
	// Nor does a read that then fails turn it into an error.
	service.fail(claimed, fmt.Errorf("the file is gone"))
	if state, _ := service.State(job.ID); state.Phase != "cancelled" {
		t.Errorf("phase after a failed read = %q, want cancelled", state.Phase)
	}
}
