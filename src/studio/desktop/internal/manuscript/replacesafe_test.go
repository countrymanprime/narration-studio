package manuscript

import (
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/bookmarks"
	"desktop/internal/brand"
	"desktop/internal/evidence"
)

// A project with a manuscript and work made from it, a second import of it previewed.
func workedProject(t *testing.T) (project string, service *Service, job ImportJob, made []string) {
	t.Helper()
	project = t.TempDir()
	service = New(project)
	first := previewedImport(t, service, project)
	if _, err := service.Commit(first.ID, false, Choices{}); err != nil {
		t.Fatal(err)
	}
	made = []string{bookmarks.File(project), filepath.Join(project, "ManuscriptGuide", "guide.json"), filepath.Join(project, brand.ProjectFolder, "manuscript-notes.json")}
	for _, path := range made {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	second := previewedImport(t, service, project)
	job, err := service.State(second.ID) // with the preview's draft
	if err != nil {
		t.Fatal(err)
	}
	return project, service, job, made
}

func manuscriptFile(project string) string {
	return filepath.Join(project, brand.ProjectFolder, "manuscript", "manuscript.json")
}

func stored(t *testing.T, project string) []string {
	t.Helper()
	copies, err := filepath.Glob(filepath.Join(project, brand.ProjectFolder, "manuscript", "sources", "*"))
	if err != nil {
		t.Fatal(err)
	}
	return copies
}

func replaceWith(t *testing.T, service *Service, job ImportJob, choices Choices) ImportJob {
	t.Helper()
	ended := collectEnds(service)
	if _, err := service.StartCommit(job.ID, true, choices, nil); err != nil {
		t.Fatal(err)
	}
	return expectEnd(t, ended)
}

// Everything that can fail happens before anything is cleared (#4952).
func TestAReplaceThatCannotBeBuiltClearsNothing(t *testing.T) {
	for name, breakIt := range map[string]func(t *testing.T, project string, job ImportJob) Choices{
		"the source is gone after the preview": func(t *testing.T, _ string, job ImportJob) Choices {
			if err := os.Remove(job.Source); err != nil {
				t.Fatal(err)
			}
			return Choices{}
		},
		"the copy cannot be stored": func(t *testing.T, project string, _ ImportJob) Choices {
			sources := filepath.Join(project, brand.ProjectFolder, "manuscript", "sources")
			if err := os.RemoveAll(sources); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(sources, []byte("in the way"), 0o600); err != nil {
				t.Fatal(err)
			}
			return Choices{}
		},
		"the manuscript cannot be built": func(_ *testing.T, _ string, job ImportJob) Choices {
			return Choices{SectionKinds: map[string]string{job.Draft.Sections[0].ID: "nonsense"}}
		},
		"the manuscript cannot be written": func(t *testing.T, project string, _ ImportJob) Choices {
			if err := os.MkdirAll(filepath.Join(manuscriptFile(project)+stagedSuffix, "in the way"), 0o755); err != nil {
				t.Fatal(err)
			}
			return Choices{}
		},
	} {
		t.Run(name, func(t *testing.T) {
			project, service, job, made := workedProject(t)
			before, err := os.ReadFile(manuscriptFile(project))
			if err != nil {
				t.Fatal(err)
			}
			choices := breakIt(t, project, job)
			copies := len(stored(t, project))
			got := replaceWith(t, service, job, choices)
			if got.Phase != "error" || got.Changed {
				t.Fatalf("phase = %q changed = %v (%s)", got.Phase, got.Changed, got.Error)
			}
			for _, path := range made {
				if _, err := os.Stat(path); err != nil {
					t.Errorf("%s was cleared", path)
				}
			}
			if after, err := os.ReadFile(manuscriptFile(project)); err != nil || string(after) != string(before) {
				t.Errorf("the manuscript changed: %v", err)
			}
			if now := len(stored(t, project)); now > copies {
				t.Errorf("the failed import left a copy of its source: %d, want %d", now, copies)
			}
		})
	}
}

// A clear that fails half way has stopped part way: the old manuscript is still there, so the replace can be run again.
func TestAClearThatFailsHalfWayKeepsTheOldManuscriptAndSaysSo(t *testing.T) {
	project, service, job, _ := workedProject(t)
	before, _ := os.ReadFile(manuscriptFile(project))
	// A file where a folder belongs: what lies under it cannot be removed.
	folder := filepath.Dir(evidence.CacheDir(project))
	if err := os.RemoveAll(folder); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(folder, []byte("in the way"), 0o600); err != nil {
		t.Fatal(err)
	}
	got := replaceWith(t, service, job, Choices{})
	if got.Phase != "error" || !got.Changed {
		t.Fatalf("phase = %q changed = %v (%s)", got.Phase, got.Changed, got.Error)
	}
	if after, err := os.ReadFile(manuscriptFile(project)); err != nil || string(after) != string(before) {
		t.Errorf("the manuscript changed: %v", err)
	}
	if _, err := os.Stat(manuscriptFile(project) + stagedSuffix); !os.IsNotExist(err) {
		t.Errorf("the staged manuscript was left behind: %v", err)
	}
}

// The last step can still fail, after the clear (on Windows, a program holding manuscript.json): the old manuscript stays.
func TestARenameThatFailsAfterTheClearKeepsWhatIsThereAndSaysSo(t *testing.T) {
	project, service, job, _ := workedProject(t)
	// A folder with something in it where manuscript.json goes: a file cannot be renamed over it.
	target := manuscriptFile(project)
	if err := os.Remove(target); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(target, "in the way"), 0o755); err != nil {
		t.Fatal(err)
	}
	got := replaceWith(t, service, job, Choices{})
	if got.Phase != "error" || !got.Changed {
		t.Fatalf("phase = %q changed = %v (%s)", got.Phase, got.Changed, got.Error)
	}
	if _, err := os.Stat(filepath.Join(target, "in the way")); err != nil {
		t.Errorf("what was in place is gone: %v", err)
	}
	if _, err := os.Stat(target + stagedSuffix); !os.IsNotExist(err) {
		t.Errorf("the staged manuscript was left behind: %v", err)
	}
}

// Two previewed imports cannot write at once: they would share the staged manuscript.
func TestASecondImportCannotCommitWhileOneIsWriting(t *testing.T) {
	project, service, job, _ := workedProject(t)
	second := previewedImport(t, service, project)
	entered, leave := make(chan struct{}), make(chan struct{})
	post := func(func(int, string)) error {
		close(entered)
		<-leave
		return nil
	}
	ended := collectEnds(service)
	if _, err := service.StartCommit(job.ID, true, Choices{}, post); err != nil {
		t.Fatal(err)
	}
	<-entered
	before, _ := os.ReadFile(manuscriptFile(project))
	if _, err := service.StartCommit(second.ID, true, Choices{}, nil); err == nil {
		t.Error("a second commit was taken while the first was writing")
	}
	if after, _ := os.ReadFile(manuscriptFile(project)); string(after) != string(before) {
		t.Error("the refused commit changed the manuscript")
	}
	close(leave)
	if got := expectEnd(t, ended); got.Phase != "success" {
		t.Fatalf("first = %q (%s)", got.Phase, got.Error)
	}
	// Once the first has ended, the second goes through.
	if _, err := service.Commit(second.ID, true, Choices{}); err != nil {
		t.Fatal(err)
	}
}
