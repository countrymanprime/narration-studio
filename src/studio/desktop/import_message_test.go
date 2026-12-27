package main

import (
	"testing"

	"desktop/internal/manuscript"
)

// The job-end message is what the app says when the narrator has left the import's review (#4940): the designer's words.
func TestTheImportsEndSaysWhatHappenedToTheProject(t *testing.T) {
	host := &Host{}
	events := collectJobEnds(host)
	for _, c := range []struct {
		job  manuscript.ImportJob
		want string
	}{
		{manuscript.ImportJob{Phase: "success", Changed: true}, "The manuscript was imported."},
		{manuscript.ImportJob{Phase: "success", Changed: true, Replaced: true}, "The manuscript was replaced."},
		{manuscript.ImportJob{Phase: "error", Message: "the file is gone", Replaced: true}, "The manuscript was not imported: the file is gone"},
		{manuscript.ImportJob{Phase: "error", Message: "the disk is full", Changed: true}, "The import stopped part way: the disk is full"},
	} {
		if got := importEndMessage(c.job); got != c.want {
			t.Errorf("%+v = %q, want %q", c.job, got, c.want)
		}
	}
	host.importJobEnded(manuscript.ImportJob{ID: "failed", Phase: "error", Message: "boom"})
	if event := nextJobEnd(t, events); event.Message != "The manuscript was not imported: boom" {
		t.Errorf("event message = %q", event.Message)
	}
}
