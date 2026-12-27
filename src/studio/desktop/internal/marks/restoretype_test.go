package marks

import (
	"os"
	"reflect"
	"strings"
	"testing"
)

// A type with three marks, removed with them: what a narrator's Undo brings back (#4531).
func removedStress(t *testing.T) (service *Service, book *Book, before Marks, kind MarkType, gone []Resolved) {
	t.Helper()
	lines := alice()
	book = &lines
	service = newService(t, t.TempDir(), book)
	mustAdd(t, service, "c1", "p1", 0, 5, "stress", "first")
	mustAdd(t, service, "c1", "p1", 6, 9, "stress", "")
	third := mustAdd(t, service, "c1", "p1", 0, 3, "stress", "third")
	if _, err := service.Reply(third.ID, "you", "a reply"); err != nil {
		t.Fatal(err)
	}
	mustAdd(t, service, "c1", "p1", 0, 5, "note", "stays")
	before = mustList(t, service)
	kind = before.Types[0]
	for _, mark := range before.Marks {
		if mark.Type == kind.Key {
			gone = append(gone, mark)
		}
	}
	if _, err := service.SaveTypes(before.Types[1:], true); err != nil {
		t.Fatal(err)
	}
	return service, book, before, kind, gone
}

func TestRestoreTypePutsTheTypeAndItsMarksBackAsTheyWere(t *testing.T) {
	service, _, before, kind, gone := removedStress(t)
	answer, err := service.RestoreType(kind, 0, gone)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(answer, before) || !reflect.DeepEqual(mustList(t, service), before) {
		t.Errorf("restored = %+v\nbefore = %+v", answer, before)
	}
}

func TestRestoreTypeChangesNothingWhenItNoLongerFits(t *testing.T) {
	for name, c := range map[string]struct {
		change func(t *testing.T, service *Service, book *Book, before Marks, gone []Resolved)
		says   string
	}{
		"the type is there again": {func(t *testing.T, service *Service, _ *Book, before Marks, _ []Resolved) {
			if _, err := service.SaveTypes(before.Types, false); err != nil {
				t.Fatal(err)
			}
		}, "already there"},
		"the text was imported again": {func(_ *testing.T, _ *Service, book *Book, _ Marks, _ []Resolved) {
			book.Lines[0].Text = "Something else entirely, and longer than before."
		}, "the text has changed since, so nothing was put back"}, // the app knows this sentence: MARKS_TEXT_CHANGED
		"a mark is back already": {func(t *testing.T, service *Service, _ *Book, _ Marks, gone []Resolved) {
			mark := gone[0].Mark
			mark.Type = "note"
			if _, err := service.Restore(mark); err != nil {
				t.Fatal(err)
			}
		}, "already there"},
	} {
		t.Run(name, func(t *testing.T) {
			service, book, before, kind, gone := removedStress(t)
			c.change(t, service, book, before, gone)
			stored, err := os.ReadFile(File(service.config.Project))
			if err != nil {
				t.Fatal(err)
			}
			_, err = service.RestoreType(kind, 0, gone)
			if err == nil || !strings.Contains(err.Error(), c.says) {
				t.Errorf("err = %v, want %q", err, c.says)
			}
			if after, _ := os.ReadFile(File(service.config.Project)); string(after) != string(stored) {
				t.Error("a refused restore changed the file")
			}
		})
	}
}

// Saving allows two kinds of one name, so a restore beside one of them does too.
func TestRestoreTypeGoesBackBesideAnotherOfItsName(t *testing.T) {
	service, _, before, kind, gone := removedStress(t)
	taken := append(append([]MarkType{}, before.Types[1:]...), MarkType{Name: strings.ToUpper(kind.Name), Colour: "ok", Style: "box"})
	if _, err := service.SaveTypes(taken, false); err != nil {
		t.Fatal(err)
	}
	answer, err := service.RestoreType(kind, 0, gone)
	if err != nil {
		t.Fatal(err)
	}
	if len(answer.Types) != len(before.Types)+1 || answer.Types[0].Key != kind.Key {
		t.Errorf("types = %+v", answer.Types)
	}
}

// A mark that was stale before the removal comes back stale: nothing has changed for it.
func TestRestoreTypeKeepsAStaleMarkStale(t *testing.T) {
	service, book, _, kind, gone := removedStress(t)
	book.Lines[0].Text = "Something else entirely, and longer than before."
	for index := range gone {
		gone[index].Stale = true
	}
	answer, err := service.RestoreType(kind, 99, gone)
	if err != nil {
		t.Fatal(err)
	}
	if last := answer.Types[len(answer.Types)-1]; last.Key != kind.Key {
		t.Errorf("a place past the end puts it last, got %q", last.Key)
	}
}

func TestRestoreTypeRefusesAMarkOfAnotherType(t *testing.T) {
	service, _, _, kind, gone := removedStress(t)
	gone[0].Type = "note"
	if _, err := service.RestoreType(kind, 0, gone); err == nil {
		t.Error("a mark of another type was taken")
	}
}
