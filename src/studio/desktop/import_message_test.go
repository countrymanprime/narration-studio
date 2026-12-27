package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"desktop/internal/hostlog"
	"desktop/internal/manuscript"
)

// The job-end message is what the app says when the narrator has left the import's review (#4940): the designer's words.
func TestTheImportsEndSaysWhatHappenedToTheProject(t *testing.T) {
	path := filepath.Join(t.TempDir(), "host.log")
	host := &Host{log: hostlog.New(path, 0)}
	events := collectJobEnds(host)
	for _, c := range []struct {
		job  manuscript.ImportJob
		want string
	}{
		{manuscript.ImportJob{Phase: "success", Changed: true}, "The manuscript was imported."},
		{manuscript.ImportJob{Phase: "success", Changed: true, Replaced: true}, "The manuscript was replaced."},
		{manuscript.ImportJob{Phase: "error", Message: manuscript.FailedSentence(true, false, "x")}, "The manuscript was not replaced, and nothing was changed: x"},
	} {
		if got := importEndMessage(c.job); got != c.want {
			t.Errorf("%+v = %q, want %q", c.job, got, c.want)
		}
	}
	host.importJobEnded(manuscript.ImportJob{ID: "failed", Phase: "error", Message: manuscript.FailedSentence(false, true, "boom"), Failure: "boom"})
	if event := nextJobEnd(t, events); event.Message != "The import stopped part way: boom" {
		t.Errorf("event message = %q", event.Message)
	}
	// The system's own words and the path are kept in the host log (#4958).
	host.importJobEnded(manuscript.ImportJob{ID: "gone", Phase: "error", Failure: `could not open the selected manuscript: open D:\book.docx`})
	written, err := os.ReadFile(path)
	if err != nil || !strings.Contains(string(written), `D:\\book.docx`) && !strings.Contains(string(written), `D:\book.docx`) {
		t.Errorf("host log = %q (%v)", written, err)
	}
}
