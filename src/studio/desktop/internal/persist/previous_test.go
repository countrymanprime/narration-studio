package persist

import (
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

type doc struct {
	SchemaVersion int    `json:"schemaVersion"`
	Text          string `json:"text"`
}

func readDoc(r *Reporter, path string, class Class) (doc, Outcome) {
	var got doc
	outcome := r.ReadJSON(path, "notes", class, func(raw []byte) error {
		var candidate doc
		if err := json.Unmarshal(raw, &candidate); err != nil {
			return err
		}
		got = candidate
		return nil
	})
	return got, outcome
}

func save(t *testing.T, r *Reporter, path, content string) {
	t.Helper()
	r.KeepPrevious(path)
	if err := WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func contentOf(t *testing.T, path string) string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestADamagedNarratorFileComesBackFromItsPreviousCopy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	var told []string
	r := &Reporter{Notify: func(text string) { told = append(told, text) }}
	save(t, r, path, `{"text":"one"}`)
	save(t, r, path, `{"text":"two"}`)
	put(t, path, `{"text":"thr`)

	got, outcome := readDoc(r, path, NarratorData)

	if outcome != Loaded || got.Text != "one" || contentOf(t, path) != `{"text":"one"}` {
		t.Fatalf("outcome %v, text %q", outcome, got.Text)
	}
	kept, err := filepath.Glob(path + ".corrupt-*")
	if err != nil || len(kept) != 1 || contentOf(t, kept[0]) != `{"text":"thr` {
		t.Fatalf("the damaged bytes were not kept: %v %v", kept, err)
	}
	if len(told) != 1 || !strings.Contains(told[0], "previous copy was used") {
		t.Fatalf("told %q", told)
	}
}

func TestADamagedCurrentFileNeverReplacesTheGoodCopy(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"one"}`)
	save(t, nil, path, `{"text":"two"}`)
	put(t, path, `{"text":`)
	save(t, nil, path, `{"text":"three"}`)

	if got := contentOf(t, path+PreviousSuffix); got != `{"text":"one"}` {
		t.Fatalf("previous = %q", got)
	}
}

func TestAClearedFileDoesNotComeBack(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"old book"}`)
	save(t, nil, path, `{"text":"old book 2"}`)
	if err := os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if _, outcome := readDoc(nil, path, NarratorData); outcome != Missing {
		t.Fatalf("a removed file read as %v", outcome)
	}
	save(t, nil, path, `{"text":"new book"}`)
	if _, err := os.Stat(path + PreviousSuffix); !os.IsNotExist(err) {
		t.Fatalf("the old copy is still there: %v", err)
	}
}

func TestNoFallback(t *testing.T) {
	for name, test := range map[string]struct {
		current, previous string
		class             Class
		want              Outcome
	}{
		"disposable state still heals":           {`{`, `{"text":"old"}`, Disposable, Healed},
		"no previous copy":                       {`{`, "", NarratorData, Quarantined},
		"the previous copy does not decode":      {`{`, `{"text":`, NarratorData, Quarantined},
		"the current file is of a newer version": {`{"schemaVersion":3,"text":7}`, `{"schemaVersion":2}`, NarratorData, Quarantined},
	} {
		t.Run(name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "notes.json")
			put(t, path, test.current)
			if test.previous != "" {
				put(t, path+PreviousSuffix, test.previous)
			}
			if _, outcome := readDoc(nil, path, test.class); outcome != test.want {
				t.Fatalf("outcome %v, want %v", outcome, test.want)
			}
		})
	}
}

func TestAHeldValueDoesNotHideTheFallback(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"one"}`)
	save(t, nil, path, `{"text":"two"}`)
	var held Held[string]
	read := func() (string, Outcome) {
		return ReadHeld(nil, path, "notes", NarratorData, &held, func(raw []byte) (string, error) {
			var got doc
			err := json.Unmarshal(raw, &got)
			return got.Text, err
		})
	}
	if got, _ := read(); got != "two" {
		t.Fatalf("got %q", got)
	}
	put(t, path, `{`)
	for range 2 {
		if got, outcome := read(); got != "one" || outcome != Loaded {
			t.Fatalf("got %q, %v", got, outcome)
		}
	}
}

// A crash between the copy and the replacement leaves the current file whole.
func TestACrashBetweenTheTwoWritesLosesNothing(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"one"}`)
	(*Reporter)(nil).KeepPrevious(path)

	if got, outcome := readDoc(nil, path, NarratorData); outcome != Loaded || got.Text != "one" {
		t.Fatalf("got %q, %v", got.Text, outcome)
	}
}

func TestASaveThatLandsDuringARestoreIsKept(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"one"}`)
	save(t, nil, path, `{"text":"two"}`)
	put(t, path, `{`)
	var got doc
	var logged []string
	reporter := &Reporter{Log: func(_, message string) { logged = append(logged, message) }}
	outcome := reporter.ReadJSON(path, "notes", NarratorData, func(raw []byte) error {
		if string(raw) == `{"text":"one"}` { // the previous copy being checked: the restore has started
			if err := WriteFile(path, []byte(`{"text":"new work"}`), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		return json.Unmarshal(raw, &got)
	})

	if outcome != Loaded || got.Text != "new work" || contentOf(t, path) != `{"text":"new work"}` {
		t.Fatalf("outcome %v, text %q, file %q", outcome, got.Text, contentOf(t, path))
	}
	if len(logged) != 1 || !strings.Contains(logged[0], "rewritten while it was being restored") {
		t.Fatalf("logged %q", logged)
	}
}

func TestAnUnusedCopySurvivesTheSaveAfterAQuarantine(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	put(t, path, `{"schemaVersion":3,"text":7}`)
	put(t, path+PreviousSuffix, `{"schemaVersion":2,"text":"notes"}`)
	if _, outcome := readDoc(nil, path, NarratorData); outcome != Quarantined {
		t.Fatalf("outcome %v", outcome)
	}
	save(t, nil, path, `{"text":"fresh"}`)

	kept, err := filepath.Glob(path + ".corrupt-*" + PreviousSuffix)
	if err != nil || len(kept) != 1 || contentOf(t, kept[0]) != `{"schemaVersion":2,"text":"notes"}` {
		t.Fatalf("the copy is gone: %v %v", kept, err)
	}
}

func TestAnUnreadableCopyLeavesBothFiles(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	put(t, path, `{`)
	if err := os.Mkdir(path+PreviousSuffix, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, outcome := readDoc(nil, path, NarratorData); outcome != Unreadable || contentOf(t, path) != `{` {
		t.Fatalf("outcome %v", outcome)
	}
}

// Every writer of a narrator's file keeps the previous copy: a package that reads one as NarratorData calls KeepPrevious.
func TestEveryNarratorDataPackageKeepsAPreviousCopy(t *testing.T) {
	reads, keeps := map[string]bool{}, map[string]bool{}
	err := filepath.WalkDir("..", func(path string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") || filepath.Base(filepath.Dir(path)) == "persist" {
			return err
		}
		source, readErr := os.ReadFile(path)
		if readErr != nil {
			return readErr
		}
		dir := filepath.Dir(path)
		reads[dir] = reads[dir] || strings.Contains(string(source), "persist.NarratorData")
		keeps[dir] = keeps[dir] || strings.Contains(string(source), ".KeepPrevious(")
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	for dir, read := range reads {
		if read && !keeps[dir] {
			t.Errorf("%s reads NarratorData and never calls KeepPrevious before writing it", dir)
		}
	}
}

func BenchmarkSave(b *testing.B) {
	data := []byte(`{"text":"` + strings.Repeat("a", 1300*1024) + `"}`)
	for name, keep := range map[string]bool{"write": false, "keepPreviousThenWrite": true} {
		b.Run(name, func(b *testing.B) {
			path := filepath.Join(b.TempDir(), "notes.json")
			for range b.N {
				if keep {
					(*Reporter)(nil).KeepPrevious(path)
				}
				if err := WriteFile(path, data, 0o600); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}

// When the copy cannot be put in place, the damaged file stays where it is and the writer is told not to save over it.
func TestARestoreThatFailsLeavesTheDamagedFile(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	save(t, nil, path, `{"text":"one"}`)
	save(t, nil, path, `{"text":"two"}`)
	put(t, path, `{`)
	defer swapRename(func(string, string) error { return os.ErrPermission })()

	if _, outcome := readDoc(nil, path, NarratorData); outcome != Unreadable {
		t.Fatalf("outcome %v", outcome)
	}
	if kept, _ := filepath.Glob(path + ".corrupt-*"); len(kept) != 0 {
		t.Fatalf("a failed restore left %v", kept)
	}
	if contentOf(t, path) != `{` || contentOf(t, path+PreviousSuffix) != `{"text":"one"}` {
		t.Fatal("a file changed")
	}
}

func TestAFailureToKeepOrMoveTheCopyIsLogged(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	var logged []string
	r := &Reporter{Log: func(kind, _ string) { logged = append(logged, kind) }}
	save(t, nil, path, `{"text":"one"}`)
	defer swapRename(func(string, string) error { return os.ErrPermission })()

	r.KeepPrevious(path)
	put(t, path, `{`)
	put(t, path+PreviousSuffix, `{`)
	readDoc(r, path, NarratorData)

	if !slices.Contains(logged, "persisted_previous") || len(logged) < 2 {
		t.Fatalf("logged %v", logged)
	}
}

func TestAFileThatLandsDuringARestoreAndDoesNotDecodeIsUnreadable(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	put(t, path, `{`)
	put(t, path+PreviousSuffix, `{"text":"one"}`)
	var got doc
	outcome := (*Reporter)(nil).ReadJSON(path, "notes", NarratorData, func(raw []byte) error {
		if string(raw) == `{"text":"one"}` { // the previous copy being checked: the restore has started
			put(t, path, `[`)
		}
		return json.Unmarshal(raw, &got)
	})

	if outcome != Unreadable || contentOf(t, path) != `[` {
		t.Fatalf("outcome %v", outcome)
	}
}

func TestDropPrevious(t *testing.T) {
	path := filepath.Join(t.TempDir(), "notes.json")
	put(t, path+PreviousSuffix, `{}`)
	for range 2 {
		if err := DropPrevious(path); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.MkdirAll(filepath.Join(path+PreviousSuffix, "held"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := DropPrevious(path); err == nil {
		t.Fatal("a copy that cannot be removed was not reported")
	}
}
