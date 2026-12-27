package manuscript

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const goneReason = "the file is not there any more. It may have been moved, renamed or deleted."

// The open window shows the job's Error and the closing message its Message: one sentence, the designer's (#4958).
func TestAFailedImportSaysWhatItDidToTheProject(t *testing.T) {
	gone := func(t *testing.T, job ImportJob) {
		if err := os.Remove(job.Source); err != nil {
			t.Fatal(err)
		}
	}
	for name, c := range map[string]struct {
		replace bool
		post    PostCommit
		break_  func(t *testing.T, job ImportJob)
		want    string
	}{
		"first import, nothing written":     {false, nil, gone, "The manuscript was not imported: " + goneReason},
		"replacement, nothing cleared":      {true, nil, gone, "The manuscript was not replaced, and nothing was changed: " + goneReason},
		"a failure after the project moved": {true, func(func(int, string)) error { return fmt.Errorf("the disk is full") }, nil, "The import stopped part way: the disk is full"},
	} {
		t.Run(name, func(t *testing.T) {
			project := t.TempDir()
			service := New(project)
			if c.replace {
				first := previewedImport(t, service, project)
				if _, err := service.Commit(first.ID, false, Choices{}); err != nil {
					t.Fatal(err)
				}
			}
			ready := previewedImport(t, service, project)
			job, err := service.State(ready.ID)
			if err != nil {
				t.Fatal(err)
			}
			if c.break_ != nil {
				c.break_(t, job)
			}
			ended := collectEnds(service)
			if _, err := service.StartCommit(job.ID, c.replace, Choices{}, c.post); err != nil {
				t.Fatal(err)
			}
			got := expectEnd(t, ended)
			if got.Error != c.want || got.Message != c.want {
				t.Errorf("error = %q\nmessage = %q\nwant %q", got.Error, got.Message, c.want)
			}
			// The system's own words and the path are for the host log, not the window.
			if c.break_ != nil && (!strings.Contains(got.Failure, job.Source) || strings.Contains(strings.Join(got.Logs, "\n"), filepath.Dir(job.Source)+string(filepath.Separator)+"book.md")) {
				t.Errorf("failure = %q, logs = %q", got.Failure, got.Logs)
			}
		})
	}
}

func TestARefusedCommitSaysNothingWasChanged(t *testing.T) {
	for replace, want := range map[bool]string{
		false: "The manuscript was not imported: another manuscript import is still writing.",
		true:  "The manuscript was not replaced, and nothing was changed: another manuscript import is still writing.",
	} {
		project := t.TempDir()
		service := New(project)
		if replace {
			first := previewedImport(t, service, project)
			if _, err := service.Commit(first.ID, false, Choices{}); err != nil {
				t.Fatal(err)
			}
		}
		one, two := previewedImport(t, service, project), previewedImport(t, service, project)
		// The first is held while it reports its end, when it still counts as writing only until then; hold it in its post step.
		entered, leave := make(chan struct{}), make(chan struct{})
		post := func(func(int, string)) error {
			close(entered)
			<-leave
			return nil
		}
		ended := collectEnds(service)
		if _, err := service.StartCommit(one.ID, replace, Choices{}, post); err != nil {
			t.Fatal(err)
		}
		<-entered
		// A first import has written manuscript.json by its post step, so the second is asked as it would be.
		if !replace {
			if err := os.Remove(manuscriptFile(project)); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := service.StartCommit(two.ID, true, Choices{}, nil); err == nil || err.Error() != want {
			t.Errorf("replace=%v: %v, want %q", replace, err, want)
		}
		close(leave)
		expectEnd(t, ended)
	}
}

// A file that cannot be read before the review keeps its own reason: no import was asked for yet.
func TestAFailedPreviewKeepsItsOwnReason(t *testing.T) {
	service := New(t.TempDir())
	job := service.Begin(filepath.Join(t.TempDir(), "gone.md"))
	got, err := service.Preview(job.ID, 1)
	if err != nil {
		t.Fatal(err)
	}
	if got.Phase != "error" || strings.HasPrefix(got.Error, "The manuscript was not") {
		t.Errorf("phase = %q error = %q", got.Phase, got.Error)
	}
}

// The same import committed again while it writes may already have changed the project, so it claims nothing about it.
func TestTheSameImportCommittedAgainSaysOnlyThatItIsWorking(t *testing.T) {
	project := t.TempDir()
	service := New(project)
	job := previewedImport(t, service, project)
	entered, leave := make(chan struct{}), make(chan struct{})
	post := func(func(int, string)) error {
		close(entered)
		<-leave
		return nil
	}
	ended := collectEnds(service)
	if _, err := service.StartCommit(job.ID, false, Choices{}, post); err != nil {
		t.Fatal(err)
	}
	<-entered
	if _, err := service.StartCommit(job.ID, true, Choices{}, nil); err == nil || err.Error() != "This manuscript import is still working." {
		t.Errorf("err = %v", err)
	}
	close(leave)
	expectEnd(t, ended)
}

// A commit that failed and is then run again carries nothing of the failure into its success.
func TestARetriedImportForgetsTheEarlierFailure(t *testing.T) {
	project := t.TempDir()
	service := New(project)
	ready := previewedImport(t, service, project)
	job, err := service.State(ready.ID)
	if err != nil {
		t.Fatal(err)
	}
	source, err := os.ReadFile(job.Source)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(job.Source); err != nil {
		t.Fatal(err)
	}
	if got, err := service.Commit(job.ID, false, Choices{}); err != nil || got.Failure == "" {
		t.Fatalf("first = %q (%v), want a failure", got.Phase, err)
	}
	if err := os.WriteFile(job.Source, source, 0o600); err != nil {
		t.Fatal(err)
	}
	got, err := service.Commit(job.ID, false, Choices{})
	if err != nil || got.Phase != "success" || got.Failure != "" {
		t.Errorf("retry = %q failure = %q (%v)", got.Phase, got.Failure, err)
	}
}
