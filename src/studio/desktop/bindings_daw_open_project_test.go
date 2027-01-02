package main

import (
	"context"
	"errors"
	"strings"
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/dawport"
)

type openerStub struct {
	asked  []string
	result dawport.Result
	err    error
}

func (o *openerStub) OpenProject(_ context.Context, path string) (dawport.Result, error) {
	o.asked = append(o.asked, path)
	return o.result, o.err
}

func TestDawOpenProjectIn(t *testing.T) {
	available := dawport.Support{Available: true}
	open := func(opener dawport.ProjectOpener, path, missing string) dawport.Result {
		t.Helper()
		result, err := dawOpenProjectIn(context.Background(), "REAPER", available, opener, path, missing)
		if err != nil {
			t.Fatal(err)
		}
		return result
	}

	opener := &openerStub{result: dawport.OK("Opened Book.rpp in REAPER.", false)}
	if got := open(opener, "/books/Book.rpp", ""); !got.OK || len(opener.asked) != 1 || opener.asked[0] != "/books/Book.rpp" {
		t.Fatalf("got %+v asked %v", got, opener.asked)
	}

	gone := &openerStub{}
	got := open(gone, "", "/books/Alice/Alice.rpp")
	if got.OK || got.Code != dawport.CodeFileMissing || !strings.HasPrefix(got.Refused, "Alice.rpp is not where it was: ") || len(gone.asked) != 0 {
		t.Fatalf("a missing file: %+v asked %v", got, gone.asked)
	}
	if got := open(gone, "", ""); got.OK || got.Code != "" || len(gone.asked) != 0 {
		t.Fatalf("no link: %+v", got)
	}
	if got := open(nil, "/books/Book.rpp", ""); !strings.Contains(got.Refused, "not connected") {
		t.Fatalf("no adapter: %+v", got)
	}
	if got, _ := dawOpenProjectIn(context.Background(), "REAPER", dawport.Support{Message: "Not here."}, opener, "/b.rpp", ""); got.Refused != "Not here." {
		t.Fatalf("unsupported: %+v", got)
	}

	for name, tc := range map[string]struct {
		err  error
		code string
		says string
	}{
		"no answer":   {bridge.ErrNoAnswer, dawport.CodeNoAnswer, "nothing was opened"},
		"late answer": {bridge.ErrAnswerLate, dawport.CodeUnconfirmed, "has not said"},
		"unavailable": {bridge.ErrUnavailable, "", "not connected"},
		"other":       {errors.New("disk full"), "", "disk full"},
	} {
		got := open(&openerStub{err: tc.err}, "/books/Book.rpp", "")
		if got.OK || got.Code != tc.code || !strings.Contains(got.Refused, tc.says) {
			t.Errorf("%s: %+v", name, got)
		}
	}
}

// The goldens the UI's wireContracts row and mock answer to: a project opened, and the refusal for a linked file that is gone.
func TestDawOpenProjectGoldens(t *testing.T) {
	for name, tc := range map[string]struct{ path, missing string }{
		"daw-open-project-done":         {path: "C:/Books/Alice.rpp"},
		"daw-open-project-file-missing": {missing: "C:/Books/Alice.rpp"},
	} {
		t.Run(name, func(t *testing.T) {
			opener := &openerStub{result: dawport.OK("Opened Alice.rpp in REAPER.", false)}
			got, err := dawOpenProjectIn(t.Context(), "REAPER", dawport.Support{Available: true}, opener, tc.path, tc.missing)
			if err != nil {
				t.Fatal(err)
			}
			// The folder is the host's own path spelling (backslashes on Windows); the golden is written with slashes.
			got.Message, got.Refused = strings.ReplaceAll(got.Message, `\`, "/"), strings.ReplaceAll(got.Refused, `\`, "/")
			contractfile.Check(t, name, got)
		})
	}
}
