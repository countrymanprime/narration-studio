package transcript

import (
	"testing"

	"desktop/internal/contractfile"
)

// The payloads the host sends to the UI as `Bootstrap.transcript` and the `transcript:state` event. The UI's
// contract tests validate these files against its schemas. Volatile values (time, run id) are fixed so the file is stable.
func stable(state map[string]any) map[string]any {
	state["elapsed"] = 12.5
	if state["completedAt"] != nil {
		state["completedAt"] = "2026-09-21T10:00:00Z"
	}
	if state["runId"] != nil {
		state["runId"] = "1789000000000000"
	}
	return state
}

func TestContractIdleState(t *testing.T) {
	service, _ := testService(t)
	contractfile.Check(t, "transcript-idle", stable(service.Snapshot()))
}

func TestContractCompletedStateWithRowsAndAMarkerExport(t *testing.T) {
	service, _ := testService(t)
	service.state = empty()
	service.state["runId"], service.state["phase"], service.state["projectChangeCount"] = "run-1", "inspecting", 41
	service.Handle([]string{"COMPARE_MARKER", "run-1", "row-1", "MISREAD", "Alice", "alice", "Alyss", "3.5", "2", "Chapter 1", "4", "script context", "audio context", "pending", "", "1.25"})
	service.Handle([]string{"COMPARE_MARKER", "run-1", "row-2", "EXTRA", "Hatter", "hatter", "", "9.25", "3", "Chapter 1", "6", "", "", "existing", "Hatter (marker)", "8.5"})
	service.Handle([]string{"COMPARE_INSPECTED", "run-1", "2 discrepancies found.", "2", "0"})
	contractfile.Check(t, "transcript-success", stable(service.Snapshot()))
}

// The words treated as the same (#2808): the list, and what an add and a removal answer.
func TestEquivalenceContracts(t *testing.T) {
	service, _ := testService(t)
	added, err := service.AddEquivalenceWords("Gryphon", "griffin")
	if err != nil {
		t.Fatal(err)
	}
	pairs, err := service.Equivalences()
	if err != nil {
		t.Fatal(err)
	}
	removed, err := service.RemoveEquivalence("Gryphon", []string{"griffin"})
	if err != nil {
		t.Fatal(err)
	}
	contractfile.Check(t, "transcript-equivalence-added", added)
	contractfile.Check(t, "transcript-equivalences", map[string]any{"pairs": pairs})
	contractfile.Check(t, "transcript-equivalence-removed", removed)
}
