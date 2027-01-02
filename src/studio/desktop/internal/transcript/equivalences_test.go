package transcript

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"desktop/internal/compare"
)

// A file written by hand: a comment, CRLF line breaks, a group of three and no final line break.
const handFile = "# mine\r\nmad, made\r\n\r\nGryphon, griffin, Griffon # both\r\nhare, hair"

func handWritten(t *testing.T, content string) (*Service, string) {
	t.Helper()
	service, _ := testService(t)
	path := filepath.Join(service.config.Project, "TranscriptCompare", "equivalences.csv")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	return service, path
}

func TestEquivalencesListsTheGroupsInTheScriptWordsOrderAsTheFileHoldsThem(t *testing.T) {
	service, _ := handWritten(t, handFile+"\r\nMad, Made\r\nalone\r\n")
	pairs, err := service.Equivalences()
	want := []EquivalencePair{{"Gryphon", []string{"griffin", "Griffon"}}, {"hare", []string{"hair"}}, {"mad", []string{"made"}}}
	if err != nil || !reflect.DeepEqual(pairs, want) {
		t.Fatalf("pairs = %#v, %v", pairs, err)
	}
}

func TestEquivalencesWithNoFileIsEmptyAndAnUnreadableOneIsAnError(t *testing.T) {
	service, _ := testService(t)
	if pairs, err := service.Equivalences(); err != nil || pairs == nil || len(pairs) != 0 {
		t.Fatalf("no file = %#v, %v", pairs, err)
	}
	// A folder where the file should be cannot be read, and is not an empty list.
	if err := os.MkdirAll(filepath.Join(service.config.Project, "TranscriptCompare", "equivalences.csv"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := service.Equivalences(); err == nil {
		t.Fatal("an unreadable file read as a list")
	}
	service.config.Project = ""
	if _, err := service.Equivalences(); err == nil {
		t.Fatal("no project read as a list")
	}
}

func TestRemoveEquivalenceTakesOnlyThatGroupAndUndoLeavesTheFileAsItWas(t *testing.T) {
	service, path := handWritten(t, handFile)
	removed, err := service.RemoveEquivalence("gryphon", []string{"griffin", "griffon"})
	if err != nil || !removed.Removed {
		t.Fatalf("remove = %#v, %v", removed, err)
	}
	if got := equivalencesFile(t, service); got != "# mine\r\nmad, made\r\n\r\nhare, hair" {
		t.Fatalf("after remove = %q", got)
	}
	if err := service.UndoEquivalence(removed.Change); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(path); string(got) != handFile {
		t.Fatalf("after undo = %q", got)
	}
	if err := service.UndoEquivalence(removed.Change); err == nil {
		t.Fatal("a change was taken back twice")
	}
	if gone, err := service.RemoveEquivalence("cat", []string{"hat"}); err != nil || gone.Removed || gone.Change != "" {
		t.Fatalf("a group that is gone = %#v, %v", gone, err)
	}
}

func TestAddEquivalenceWordsAndUndoLeaveTheFileAsItWas(t *testing.T) {
	service, path := handWritten(t, handFile)
	added, err := service.AddEquivalenceWords(" dormouse ", "door   mouse")
	if err != nil || !added.Added || added.Written != "dormouse" || added.Heard != "door mouse" {
		t.Fatalf("add = %#v, %v", added, err)
	}
	if err := service.UndoEquivalence(added.Change); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(path); string(got) != handFile {
		t.Fatalf("after undo = %q", got)
	}
}

func TestUndoingTheFirstAddLeavesNoFile(t *testing.T) {
	service, _ := testService(t)
	added, err := service.AddEquivalenceWords("Dinah", "Dina")
	if err != nil {
		t.Fatal(err)
	}
	if err := service.UndoEquivalence(added.Change); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(service.config.Project, "TranscriptCompare", "equivalences.csv")); !os.IsNotExist(err) {
		t.Fatalf("the file stayed: %v", err)
	}
}

// Undo of an older change keeps what was changed since.
func TestUndoAfterLaterChangesPutsBackOnlyItsOwnLines(t *testing.T) {
	service, _ := handWritten(t, handFile)
	removed, err := service.RemoveEquivalence("hare", []string{"hair"})
	if err != nil {
		t.Fatal(err)
	}
	added, err := service.AddEquivalenceWords("Dinah", "Dina")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.RemoveEquivalence("mad", []string{"made"}); err != nil {
		t.Fatal(err)
	}
	if err := service.UndoEquivalence(removed.Change); err != nil {
		t.Fatal(err)
	}
	if err := service.UndoEquivalence(added.Change); err != nil {
		t.Fatal(err)
	}
	groups := compare.LoadEquivalenceGroups(equivalencesFile(t, service))
	want := [][]string{{"gryphon", "griffin", "griffon"}, {"hare", "hair"}}
	if !reflect.DeepEqual(groups, want) {
		t.Fatalf("groups = %#v in %q", groups, equivalencesFile(t, service))
	}
}

// A removed word is flagged again: the comparison no longer keys the two as one, and the file's hash, which the recording
// check's parameters hold, is another.
func TestARemovedPairIsNoLongerTheSameWord(t *testing.T) {
	service, _ := handWritten(t, "mad, made\n")
	same := func() bool {
		tokens := compare.NewTokenizer(compare.LoadEquivalenceGroups(equivalencesFile(t, service)))
		return tokens.Key("mad") == tokens.Key("made")
	}
	if !same() {
		t.Fatal("the pair was not read")
	}
	if _, err := service.RemoveEquivalence("mad", []string{"made"}); err != nil {
		t.Fatal(err)
	}
	if same() {
		t.Fatal("the removed pair still counts")
	}
}

// A pair checks would still flag is refused with the reason and nothing is written; a pair that works is written.
func TestAddEquivalenceRefusesAPairChecksWouldStillFlag(t *testing.T) {
	for _, pair := range [][2]string{
		{"Jean-Luc", "John Luke"}, {"Jean-Luc", "Jean Luke"}, {"tea-tray", "tea dray"}, {"Forty", "for tea"},
		{"—", "dash"}, {"'", "tick"}, {"Иван", "Ivan"},
	} {
		service, _ := testService(t)
		if added, err := service.AddEquivalenceWords(pair[0], pair[1]); err == nil {
			t.Errorf("%q was accepted: %+v", pair, added)
		}
		if _, err := os.Stat(filepath.Join(service.config.Project, "TranscriptCompare", "equivalences.csv")); !os.IsNotExist(err) {
			t.Errorf("%q: a refused pair wrote the file: %v", pair, err)
		}
	}
	for _, pair := range [][2]string{{"Jean-Luc", "Jonluke"}, {"Mary-Ann", "Marianne"}, {"dormouse", "door mouse"}, {"Dinah", "Dina"}} {
		service, _ := testService(t)
		added, err := service.AddEquivalenceWords(pair[0], pair[1])
		if err != nil || !added.Added {
			t.Errorf("%q = %+v, %v", pair, added, err)
			continue
		}
		if !comparesAsSame(compare.NewTokenizer(compare.LoadEquivalenceGroups(equivalencesFile(t, service))), pair[0], pair[1]) {
			t.Errorf("%q was written and is still flagged", pair)
		}
	}
}
