package guide

import (
	"os"
	"reflect"
	"strings"
	"testing"

	"desktop/internal/contractfile"
)

// An entry with three names, the middle one carrying everything an alias can hold and a flag to look at it (#4531).
const threeNames = `{"id": "entity-1", "canonical_name": "Wren", "category": "Character", "review_state": "needs review", "review": {"entry": false, "aliases": ["the Sparrow"]}, "occurrences": [], "occurrence_count": 1, "aliases": [{"text": "Jenny", "pronunciation": {}, "occurrences": []}, {"text": "the Sparrow", "pronunciation": {"ipa": "spæɹoʊ", "source": "manual", "note": "Two syllables."}, "occurrences": [{"chapter": "c1"}], "kept_by_a_newer_build": 3}, {"text": "Bird", "pronunciation": {}, "occurrences": []}]}`

func aliasBible(entity string) string { return `{"schema_version": 2, "entities": [` + entity + `]}` }

func entryOf(t *testing.T, s *Service, id string) map[string]any {
	t.Helper()
	s.editMu.Lock()
	defer s.editMu.Unlock()
	document, err := s.documentForEdit()
	if err != nil {
		t.Fatal(err)
	}
	_, entity, err := findEntity(document, id)
	if err != nil {
		t.Fatal(err)
	}
	return deepCopy(entity).(map[string]any)
}

func removedSparrow(t *testing.T) (s *Service, before map[string]any, removed RemovedAlias) {
	t.Helper()
	s = hostEditService(t)
	writeStart(t, s, aliasBible(threeNames))
	before = entryOf(t, s, "entity-1")
	removed, err := s.RemoveAlias("entity-1", "the sparrow")
	if err != nil {
		t.Fatal(err)
	}
	return s, before, removed
}

func TestRestoreAliasPutsTheNameBackWithEverythingItHad(t *testing.T) {
	s, before, removed := removedSparrow(t)
	after := entryOf(t, s, "entity-1")
	if len(after["aliases"].([]any)) != 2 || after["review_state"] != "reviewed" {
		t.Fatalf("after removal = %v", after)
	}
	if id, err := s.RestoreAlias(removed.UndoID); err != nil || id != "entity-1" {
		t.Fatal(id, err)
	}
	if got := entryOf(t, s, "entity-1"); !reflect.DeepEqual(got, before) {
		t.Errorf("restored = %v\nbefore = %v", got, before)
	}
}

func TestRestoreAliasChangesNothingWhenItNoLongerFits(t *testing.T) {
	for name, c := range map[string]struct {
		change func(t *testing.T, s *Service)
		says   string
	}{
		"the name is there again": {func(t *testing.T, s *Service) {
			writeStart(t, s, aliasBible(strings.Replace(threeNames, `"text": "Jenny"`, `"text": "The Sparrow"`, 1)))
		}, "it is already in the list"},
		"another entry has the name": {func(t *testing.T, s *Service) {
			writeStart(t, s, `{"schema_version": 2, "entities": [`+threeNames+`, {"id": "entity-2", "canonical_name": "the sparrow", "aliases": []}]}`)
			dropSparrow(t, s)
		}, "“the sparrow” has that name now."},
		"the entry is called that now": {func(t *testing.T, s *Service) {
			writeStart(t, s, aliasBible(strings.Replace(threeNames, `"canonical_name": "Wren"`, `"canonical_name": "The Sparrow"`, 1)))
			dropSparrow(t, s)
		}, "it is this entry's own name now"},
		"the entry is locked": {func(t *testing.T, s *Service) {
			writeStart(t, s, aliasBible(strings.Replace(threeNames, `"category"`, `"locked": true, "category"`, 1)))
		}, "the entry is locked. Unlock it and undo again."},
		"the Story Bible was deleted": {func(t *testing.T, s *Service) {
			if err := os.Remove(s.guidePath()); err != nil {
				t.Fatal(err)
			}
		}, "the entry is no longer in the Story Bible."},
		"the entry is gone": {func(t *testing.T, s *Service) {
			writeStart(t, s, aliasBible(strings.Replace(threeNames, `"entity-1"`, `"entity-9"`, 1)))
		}, "the entry is no longer in the Story Bible."},
	} {
		t.Run(name, func(t *testing.T) {
			s, _, removed := removedSparrow(t)
			c.change(t, s)
			stored, err := os.ReadFile(s.guidePath())
			if err != nil && !os.IsNotExist(err) {
				t.Fatal(err)
			}
			if _, err := s.RestoreAlias(removed.UndoID); err == nil || !strings.Contains(err.Error(), c.says) {
				t.Errorf("err = %v, want %q", err, c.says)
			}
			if now, _ := os.ReadFile(s.guidePath()); string(now) != string(stored) {
				t.Error("a refused restore changed the file")
			}
		})
	}
}

func TestRemoveAliasRefusesANameTheEntryDoesNotHave(t *testing.T) {
	s := hostEditService(t)
	writeStart(t, s, aliasBible(threeNames))
	if _, err := s.RemoveAlias("entity-1", "nobody"); err == nil {
		t.Error("removed a name that is not there")
	}
	if _, err := s.RestoreAlias("0123456789abcdef"); err == nil {
		t.Error("restored an unknown removal")
	}
}

// Two flagged names keep their order, and an entry stored with no review state has none again.
func TestRestoreAliasKeepsFlagOrderAndAMissingState(t *testing.T) {
	s := hostEditService(t)
	writeStart(t, s, aliasBible(`{"id": "entity-1", "canonical_name": "Wren", "review": {"entry": false, "aliases": ["the Sparrow", "Bird"]}, "occurrence_count": 0, "aliases": [{"text": "the Sparrow"}, {"text": "Bird"}]}`))
	before := entryOf(t, s, "entity-1")
	removed, err := s.RemoveAlias("entity-1", "the Sparrow")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.RestoreAlias(removed.UndoID); err != nil {
		t.Fatal(err)
	}
	if got := entryOf(t, s, "entity-1"); !reflect.DeepEqual(got, before) {
		t.Errorf("restored = %v\nbefore = %v", got, before)
	}
}

// A rebuilt Service (the project's DAW changed) still restores; another project's does not.
func TestRestoreAliasOutlivesTheServiceButNotTheProject(t *testing.T) {
	s, before, removed := removedSparrow(t)
	other := hostEditService(t)
	if _, err := other.RestoreAlias(removed.UndoID); err == nil {
		t.Error("another project restored it")
	}
	again := New(s.project, s.python, s.backend, s.settings, s.sidecars)
	if _, err := again.RestoreAlias(removed.UndoID); err != nil {
		t.Fatal(err)
	}
	if got := entryOf(t, again, "entity-1"); !reflect.DeepEqual(got, before) {
		t.Errorf("restored = %v", got)
	}
}

// Of two names that differ only in case, the one pressed goes, and it comes back beside the other.
func TestRemoveAliasTakesTheExactNameOfTwo(t *testing.T) {
	s := hostEditService(t)
	writeStart(t, s, aliasBible(`{"id": "entity-1", "canonical_name": "Wren", "aliases": [{"text": "Jenny"}, {"text": "jenny"}]}`))
	before := entryOf(t, s, "entity-1")
	removed, err := s.RemoveAlias("entity-1", "jenny")
	if err != nil {
		t.Fatal(err)
	}
	if left := entryOf(t, s, "entity-1")["aliases"].([]any); left[0].(map[string]any)["text"] != "Jenny" {
		t.Fatalf("left = %v", left)
	}
	if _, err := s.RestoreAlias(removed.UndoID); err != nil {
		t.Fatal(err)
	}
	if got := entryOf(t, s, "entity-1")["aliases"]; !reflect.DeepEqual(got, before["aliases"]) {
		t.Errorf("restored = %v", got)
	}
}

// The answer GuideAliasRemove sends the page, as the wire contract pins it.
func TestRemovedAliasMatchesTheContractFile(t *testing.T) {
	s := hostEditService(t)
	writeStart(t, s, aliasBible(threeNames))
	s.undoIDs = func() string { return "0123456789abcdef" }
	removed, err := s.RemoveAlias("entity-1", "Bird")
	if err != nil {
		t.Fatal(err)
	}
	contractfile.Check(t, "guide-alias-remove", removed)
}

// dropSparrow takes the removed name out of a file written from threeNames, as the removal had left it.
func dropSparrow(t *testing.T, s *Service) {
	t.Helper()
	if _, err := s.RemoveAlias("entity-1", "the Sparrow"); err != nil {
		t.Fatal(err)
	}
}

// The app lets an Undo step go by these exact words (NEVER_PUT_BACK, ui/src/api/contracts/storyBible.ts): change both together.
func TestTheRefusalsThatCanNeverSucceedKeepTheirWords(t *testing.T) {
	for err, words := range map[error]string{
		errAliasThere:  "it is already in the list",
		errEntryGone:   "the entry is no longer in the Story Bible.",
		errRemovalGone: "that removal is not kept any more",
	} {
		if err.Error() != words {
			t.Errorf("err = %q, want %q", err, words)
		}
	}
}
