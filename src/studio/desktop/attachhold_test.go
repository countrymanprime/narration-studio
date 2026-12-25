package main

import (
	"context"
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"desktop/internal/extraction/apply"
	"desktop/internal/guide"
	"desktop/internal/manuscript"
)

// storyBibleReaders are the Guide* and Extraction* bindings that write no project data a switch could strand. Every other one must
// hold the project (holdProject): a new binding is added to one side or the other.
var storyBibleReaders = map[string]string{
	"GuideEntities":           "reads the file",
	"GuideDialogueCues":       "reads the cues",
	"GuideDialogueCuesIn":     "reads the cues",
	"GuideTypes":              "reads the types",
	"GuideTypesChanged":       "reads the types",
	"GuidePreview":            "plays a name; it writes only its own audio cache",
	"ExtractionList":          "reads the suggestions",
	"ExtractionSources":       "reads which sources can run",
	"ExtractionScan":          "the scan is a job idleLockedFor sees",
	"ExtractionScanState":     "reads the job",
	"ExtractionScanCancel":    "cancels the job",
	"ExtractionImportPreview": "plans and writes nothing",
	"ExtractionImportPrompt":  "builds a text",
	"ExtractionAccept":        "holds in extractionDecide",
	"ExtractionReject":        "holds in extractionDecide",
	"ExtractionReview":        "holds in extractionDecide",
	"ExtractionReopen":        "holds in extractionDecide",
}

func TestEveryStoryBibleWriteHoldsTheProject(t *testing.T) {
	files, err := filepath.Glob("*.go")
	if err != nil {
		t.Fatal(err)
	}
	// The writers outside the two prefixes.
	mustHold := map[string]bool{"extractionDecide": false, "startGuideBuild": false, "TeleprompterStart": false}
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") {
			continue
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), file, nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		for _, declaration := range parsed.Decls {
			function, ok := declaration.(*ast.FuncDecl)
			if !ok || function.Recv == nil {
				continue
			}
			name := function.Name.Name
			_, listed := mustHold[name]
			binding := function.Name.IsExported() && (strings.HasPrefix(name, "Guide") || strings.HasPrefix(name, "Extraction"))
			if _, reader := storyBibleReaders[name]; !listed && (!binding || reader) {
				continue
			}
			holds := false
			// The first statement, so the hold is taken before the services() snapshot.
			if len(function.Body.List) > 0 {
				if deferred, ok := function.Body.List[0].(*ast.DeferStmt); ok {
					if inner, ok := deferred.Call.Fun.(*ast.CallExpr); ok {
						if selector, ok := inner.Fun.(*ast.SelectorExpr); ok && selector.Sel.Name == "holdProject" {
							holds = true
						}
					}
				}
			}
			if !holds {
				t.Errorf("%s: %s must start with `defer h.holdProject()()`, or be listed in storyBibleReaders with a reason", file, name)
			}
			if listed {
				mustHold[name] = true
			}
		}
	}
	for name, found := range mustHold {
		if !found {
			t.Errorf("%s is gone; take it out of this guard", name)
		}
	}
}

func TestAHeldProjectIsNotSwitchedAndIsAgainOnceReleased(t *testing.T) {
	host := newTestHost(t)
	open := host.config.projectFolder
	release := host.holdProject()
	if host.idle() {
		t.Fatal("an update restart must wait for the write too")
	}
	if !host.idleForBackground() {
		t.Fatal("a hold must not stop a background recording check")
	}
	answer := decodeBinding(t, mustSwitch(t, host))
	if answer["switched"] != false || answer["reason"] != attachBusyReason || host.config.projectFolder != open {
		t.Fatalf("answer %+v, project %q", answer, host.config.projectFolder)
	}
	release()
	if !host.canAttach() {
		t.Fatal("a released hold must allow the switch")
	}
}

// waitingBible stops a suggestion decision in the middle of its write.
type waitingBible struct {
	*apply.FakeBible
	entered, leave chan struct{}
}

func (b *waitingBible) Entries() ([]apply.Entry, error) {
	b.entered <- struct{}{}
	<-b.leave
	return b.FakeBible.Entries()
}

func TestAStoryBibleDecisionInFlightRefusesTheSwitch(t *testing.T) {
	host, fake := extractionHost(t)
	bible := &waitingBible{FakeBible: fake, entered: make(chan struct{}, 16), leave: make(chan struct{})}
	host.extractionBible = bible
	list, err := host.extractionStore().List()
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = host.ExtractionReject(list[0].ID)
	}()
	select {
	case <-bible.entered:
	case <-time.After(10 * time.Second):
		t.Fatal("the decision never reached the Story Bible")
	}
	if host.canAttach() {
		t.Error("a switch must be refused while the decision writes")
	}
	close(bible.leave)
	<-done
	if !host.canAttach() {
		t.Error("the switch must be allowed once the decision ends")
	}
}

func TestTheWorkAfterAnImportRefusesTheSwitchUntilItEnds(t *testing.T) {
	host := &Host{}
	entered, leave := make(chan struct{}), make(chan struct{})
	host.refreshCues = func(context.Context, ...string) (guide.CueCounts, error) {
		close(entered)
		<-leave
		return guide.CueCounts{}, nil
	}
	host.importJobEnded(manuscript.ImportJob{ID: "ok", Phase: "success"})
	// Held before importJobEnded returns, so there is no gap between the commit and the cues.
	if host.canAttach() {
		t.Error("a switch must be refused as soon as the import ends")
	}
	<-entered
	close(leave)
	host.waitForBackground()
	if !host.canAttach() {
		t.Error("the switch must be allowed once the cues are written")
	}
}

func mustSwitch(t *testing.T, host *Host) string {
	t.Helper()
	raw, err := host.ProjectSwitch(t.TempDir(), "Other")
	if err != nil {
		t.Fatal(err)
	}
	return raw
}
