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
}
