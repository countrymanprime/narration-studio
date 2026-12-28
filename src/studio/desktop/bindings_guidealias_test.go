package main

import (
	"encoding/json"
	"testing"
)

// The removal of a name and its Undo are the host's own: no sidecar process (#4531). The payload of the removal is what the UI's
// schema is checked against (guide-alias-remove.json).
func TestGuideAliasRemoveAndRestoreStartNoProcess(t *testing.T) {
	service, calls, project := countingGuideIn(t)
	writeStoryBible(t, project)
	host := &Host{guide: service}
	payload, err := host.GuideAliasRemove("entity-1", "Alfie")
	if err != nil {
		t.Fatal(err)
	}
	var removed struct {
		UndoID string `json:"undoId"`
	}
	if err := json.Unmarshal([]byte(payload), &removed); err != nil || removed.UndoID == "" {
		t.Fatal(payload, err)
	}
	if _, err := host.GuideAliasRestore("entity-1", removed.UndoID); err != nil {
		t.Fatal(err)
	}
	if _, err := host.GuideAliasRestore("entity-1", removed.UndoID); err == nil {
		t.Error("one removal was put back twice")
	}
	if got := calls(); len(got) != 0 {
		t.Fatalf("the sidecar was started: %v", got)
	}
}
