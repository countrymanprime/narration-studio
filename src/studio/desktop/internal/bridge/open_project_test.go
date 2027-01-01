package bridge

import (
	"context"
	"errors"
	"testing"
)

func TestOpenProjectSendsTheLinkedFileAndReadsWhereItWas(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"OPENED", run(command), ProjectOpenedInNewTab}}
	})
	file := `C:\Books\My Book|v2.rpp`
	where, err := actions.OpenProject(context.Background(), file)
	if err != nil || where != ProjectOpenedInNewTab {
		t.Fatalf("OpenProject = %q, %v", where, err)
	}
	if command := fake.commands()[0]; command[1] != "open_project" || len(command) != 4 || command[3] != file {
		t.Fatalf("command = %v", command)
	}
}

func TestOpenProjectSendsNothingWithoutAFileAndPassesOnRefusals(t *testing.T) {
	actions, client, dir := newActionsSession(t, true)
	fake := startFakeReaper(t, client, dir, func(command []string) [][]string {
		return [][]string{{"ERROR", run(command), "REAPER is recording in the other project. Stop that take first."}}
	})
	if _, err := actions.OpenProject(context.Background(), ""); err == nil || len(fake.commands()) != 0 {
		t.Fatalf("no project file must be refused with nothing sent, err = %v", err)
	}
	_, err := actions.OpenProject(context.Background(), "Book.rpp")
	var refusal *RefusalError
	if !errors.As(err, &refusal) || refusal.Sentence != "REAPER is recording in the other project. Stop that take first." {
		t.Fatalf("err = %v, want the script's sentence", err)
	}
}
