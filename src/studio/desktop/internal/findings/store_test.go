package findings

import (
	"desktop/internal/brand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"desktop/internal/persist"
)

func testFinding(id, chapter string, evidenceVersion string) Finding {
	return Finding{
		SchemaVersion:    SchemaVersion,
		ID:               id,
		Analyzer:         "transcript_compare",
		Category:         CategoryTranscriptDiscrepancy,
		Severity:         SeverityWarning,
		Confidence:       floatPtr(0.8),
		ConfidenceReason: "asr alignment score",
		EvidenceVersion:  evidenceVersion,
		Manuscript:       &Manuscript{ChapterID: chapter},
		Review:           ReviewState{Status: StatusUnreviewed},
	}
}

func TestSaveAnalyzerFindingsWritesUnderTheDocumentedLayout(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	path := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare", "c-0001.json")
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("expected a scope file at %s: %v", path, err)
	}
}

func TestSaveAnalyzerFindingsRejectsUnsafeAnalyzerOrScopeNames(t *testing.T) {
	store := NewStore(t.TempDir())
	if _, err := store.SaveAnalyzerFindings("../escape", "c-0001", nil); err == nil {
		t.Fatal("expected an error for a path-traversal analyzer name")
	}
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "../../escape", nil); err == nil {
		t.Fatal("expected an error for a path-traversal scope name")
	}
}

func TestMergeKeepsTheDecisionWhenEvidenceVersionIsUnchanged(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	first, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")})
	if err != nil {
		t.Fatal(err)
	}
	if len(first) != 1 || first[0].Review.Status != StatusUnreviewed {
		t.Fatalf("first save = %+v", first)
	}

	if _, _, err := store.RecordDecision("f1", "v1", StatusDismissed, "known room noise", "2026-09-19T10:00:00Z"); err != nil {
		t.Fatal(err)
	}

	// Re-run the analyzer with the same id and evidence_version: the decision
	// must survive, and no new id is produced.
	second, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")})
	if err != nil {
		t.Fatal(err)
	}
	if len(second) != 1 {
		t.Fatalf("re-run must not create new ids, got %d findings: %+v", len(second), second)
	}
	if second[0].Review.Status != StatusDismissed || second[0].Review.Note != "known room noise" {
		t.Fatalf("decision lost across re-run: %+v", second[0].Review)
	}
}

func TestMergeResetsToUnreviewedAndKeepsTheNoteWhenEvidenceVersionChanges(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "re-recorded, sounds right", "2026-09-19T10:00:00Z"); err != nil {
		t.Fatal(err)
	}

	// The narrator re-recorded the line: the adapter now reports a new
	// evidence_version for the same manuscript-anchored id.
	changed, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v2")})
	if err != nil {
		t.Fatal(err)
	}
	if len(changed) != 1 {
		t.Fatalf("changed evidence must not create a new id, got %+v", changed)
	}
	if changed[0].Review.Status != StatusUnreviewed {
		t.Fatalf("Review.Status = %q, want unreviewed after evidence changed", changed[0].Review.Status)
	}
	if changed[0].Review.Note != "re-recorded, sounds right" {
		t.Fatalf("Review.Note = %q, want the earlier note kept", changed[0].Review.Note)
	}
}

func TestMergeFlagsAbsentFindingsAsNotInLatestRunAndNeverDeletesThem(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{
		testFinding("f1", "c-0001", "v1"),
		testFinding("f2", "c-0001", "v1"),
	}); err != nil {
		t.Fatal(err)
	}

	// f2 is fixed and no longer reproduced by the next run.
	merged, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")})
	if err != nil {
		t.Fatal(err)
	}
	if len(merged) != 2 {
		t.Fatalf("expected f2 to be carried forward, not deleted; got %+v", merged)
	}
	var f2 *Finding
	for i := range merged {
		if merged[i].ID == "f2" {
			f2 = &merged[i]
		}
	}
	if f2 == nil {
		t.Fatal("f2 was deleted")
	}
	if !f2.NotInLatestRun {
		t.Fatalf("f2.NotInLatestRun = false, want true")
	}

	// List excludes it by default, includes it on request.
	visible, err := store.List(Query{})
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range visible {
		if f.ID == "f2" {
			t.Fatal("List() with a zero Query must exclude findings not in the latest run by default")
		}
	}
	all, err := store.List(Query{IncludeNotInLatestRun: true})
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, f := range all {
		found = found || f.ID == "f2"
	}
	if !found {
		t.Fatal("List() with IncludeNotInLatestRun must still return f2")
	}
}

func TestRecordDecisionReportsWhetherTheFindingExists(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	decided, found, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z")
	if err != nil {
		t.Fatal(err)
	}
	if !found {
		t.Fatal("found = false for a finding that exists")
	}
	if decided.Review.Status != StatusAccepted {
		t.Fatalf("RecordDecision did not return the updated finding: %+v", decided)
	}

	updated, found, err := store.Get("f1")
	if err != nil {
		t.Fatal(err)
	}
	if !found || updated.Review.Status != StatusAccepted {
		t.Fatalf("Get(f1) after RecordDecision = %+v, %v", updated, found)
	}

	_, foundUnknown, err := store.RecordDecision("does-not-exist", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z")
	if err != nil {
		t.Fatal(err)
	}
	if foundUnknown {
		t.Fatal("found = true for an id the store has never seen")
	}
}

func TestRecordDecisionRejectsAnUnknownStatus(t *testing.T) {
	store := NewStore(t.TempDir())
	if _, _, err := store.RecordDecision("f1", "v1", "maybe", "", ""); err == nil {
		t.Fatal("expected an error for an unrecognised status")
	}
}

func TestGetFindsAFindingAcrossAnalyzersAndScopes(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SaveAnalyzerFindings("guide", "c-0002", []Finding{testFinding("f2", "c-0002", "v1")}); err != nil {
		t.Fatal(err)
	}

	f, found, err := store.Get("f2")
	if err != nil {
		t.Fatal(err)
	}
	if !found || f.ID != "f2" {
		t.Fatalf("Get(f2) = %+v, %v", f, found)
	}

	_, found, err = store.Get("nope")
	if err != nil {
		t.Fatal(err)
	}
	if found {
		t.Fatal("Get() found an id that was never saved")
	}
}

func TestListFiltersByQuery(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{
		testFinding("f1", "c-0001", "v1"),
		testFinding("f2", "c-0002", "v1"),
	}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f2", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z"); err != nil {
		t.Fatal(err)
	}

	byChapter, err := store.List(Query{ChapterID: "c-0002"})
	if err != nil {
		t.Fatal(err)
	}
	if len(byChapter) != 1 || byChapter[0].ID != "f2" {
		t.Fatalf("ChapterID filter = %+v", byChapter)
	}

	byStatus, err := store.List(Query{Status: StatusAccepted})
	if err != nil {
		t.Fatal(err)
	}
	if len(byStatus) != 1 || byStatus[0].ID != "f2" {
		t.Fatalf("Status filter = %+v", byStatus)
	}

	high, err := store.List(Query{MinConfidence: floatPtr(0.9)})
	if err != nil {
		t.Fatal(err)
	}
	if len(high) != 0 {
		t.Fatalf("MinConfidence filter = %+v, want none (both findings are 0.8)", high)
	}
}

func TestCorruptScopeFileIsHealedNotSwallowed(t *testing.T) {
	project := t.TempDir()
	scopeDir := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare")
	if err := os.MkdirAll(scopeDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(scopeDir, "c-0001.json"), []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}

	var logged []string
	store := NewStore(project)
	store.SetPersist(&persist.Reporter{Log: func(kind, message string) { logged = append(logged, kind+": "+message) }})

	merged, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")})
	if err != nil {
		t.Fatalf("a corrupt disposable scope file must heal, not fail the save: %v", err)
	}
	if len(merged) != 1 || merged[0].ID != "f1" {
		t.Fatalf("merged = %+v", merged)
	}
	if len(logged) == 0 {
		t.Fatal("a corrupt file must be logged, not silently replaced")
	}
}

func TestCorruptReviewHistoryIsQuarantinedNotSwallowed(t *testing.T) {
	project := t.TempDir()
	findingsDir := filepath.Join(project, brand.ProjectFolder, "findings")
	if err := os.MkdirAll(findingsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	reviewPath := filepath.Join(findingsDir, "review.json")
	if err := os.WriteFile(reviewPath, []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}

	var notified []string
	store := NewStore(project)
	store.SetPersist(&persist.Reporter{Notify: func(text string) { notified = append(notified, text) }})

	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z"); err != nil {
		t.Fatal(err)
	}
	if len(notified) == 0 {
		t.Fatal("a corrupt narrator-authored review history must notify, not silently replace")
	}
	if _, err := os.Stat(reviewPath + ".tmp"); err == nil {
		t.Fatal("leftover .tmp file")
	}
	quarantined, _ := filepath.Glob(reviewPath + ".corrupt-*")
	if len(quarantined) != 1 {
		t.Fatalf("expected exactly one quarantined copy, found %v", quarantined)
	}
	quarantinedContent, err := os.ReadFile(quarantined[0])
	if err != nil {
		t.Fatal(err)
	}
	if string(quarantinedContent) != "{not json" {
		t.Fatal("quarantined copy does not hold the original bytes")
	}
}

func TestConcurrentListDuringSaveNeverSeesATornWrite(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	errs := make(chan error, 40)
	for i := 0; i < 20; i++ {
		wg.Add(2)
		go func(n int) {
			defer wg.Done()
			id := "f" + string(rune('a'+n%26))
			if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding(id, "c-0001", "v1")}); err != nil {
				errs <- err
			}
		}(i)
		go func() {
			defer wg.Done()
			if _, err := store.List(Query{}); err != nil {
				errs <- err
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatalf("concurrent read/write returned an error: %v", err)
	}
}

func TestReviewHistoryIsAppendOnlyAcrossMultipleDecisions(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusDeferred, "listen later", "2026-09-19T10:00:00Z"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "sounds fine", "2026-09-19T11:00:00Z"); err != nil {
		t.Fatal(err)
	}

	raw, err := os.ReadFile(filepath.Join(project, brand.ProjectFolder, "findings", "review.json"))
	if err != nil {
		t.Fatal(err)
	}
	var history reviewHistory
	if err := json.Unmarshal(raw, &history); err != nil {
		t.Fatal(err)
	}
	if len(history.Decisions) != 2 {
		t.Fatalf("expected both decisions kept (append-only), got %+v", history.Decisions)
	}

	f, found, err := store.Get("f1")
	if err != nil || !found {
		t.Fatalf("Get(f1) = %v, %v, %v", f, found, err)
	}
	if f.Review.Status != StatusAccepted || f.Review.Note != "sounds fine" {
		t.Fatalf("expected the latest decision to win: %+v", f.Review)
	}
}

func TestDecidingWhatIsAlreadyDecidedAddsNoLine(t *testing.T) {
	store := NewStore(t.TempDir())
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "pickup", "t1"); err != nil {
		t.Fatal(err)
	}
	again, found, err := store.RecordDecision("f1", "v1", StatusAccepted, "pickup", "t2")
	if err != nil || !found || again.Review.Status != StatusAccepted || again.Review.Timestamp != "t1" {
		t.Fatalf("a repeat decision = %+v, %v, %v; want the first decision kept as it was", again.Review, found, err)
	}
	history, _ := store.readHistory()
	if len(history.Decisions) != 1 {
		t.Fatalf("history = %+v, want one line for a repeat", history.Decisions)
	}
}

func TestTheSameDecisionWithANewNoteIsALine(t *testing.T) {
	store := NewStore(t.TempDir())
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "t1"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "a new note", "t2"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusUnreviewed, "a new note", "t3"); err != nil {
		t.Fatal(err)
	}
	history, _ := store.readHistory()
	if len(history.Decisions) != 3 {
		t.Fatalf("history = %+v, want a line for the new note and one for the reopen", history.Decisions)
	}
}

func TestListOnAFreshProjectReturnsEmptyWithoutError(t *testing.T) {
	// Nothing has ever been saved, so the findings directory does not exist
	// yet. scopeFiles must treat that as an empty store, not an error.
	store := NewStore(t.TempDir())
	findings, err := store.List(Query{})
	if err != nil {
		t.Fatalf("List on a project with no findings directory must not error: %v", err)
	}
	if len(findings) != 0 {
		t.Fatalf("expected no findings, got %+v", findings)
	}
}

func TestListAndRecordDecisionFailWhenTheFindingsDirCannotBeListed(t *testing.T) {
	// A NUL byte in the project path: every file operation fails with an
	// invalid-argument error that is not fs.ErrNotExist, on Linux and Windows
	// alike and without needing permissions an elevated CI runner would
	// bypass. (A plain file where the directory belongs does not work: Windows
	// reports reading it as a directory as path-not-found.)
	project := filepath.Join(t.TempDir(), "bad\x00project")

	store := NewStore(project)
	if _, err := store.List(Query{}); err == nil {
		t.Fatal("List must surface a real (non-missing) error reading the findings directory, not swallow it")
	}
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z"); err == nil {
		t.Fatal("RecordDecision must fail when the findings directory is not a directory")
	}
}

func TestScopeFilesFailsWhenAnAnalyzerSubdirectoryCannotBeListed(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	analyzerDir := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare")
	makeUnreadable(t, analyzerDir)

	if _, err := store.List(Query{}); err == nil || !strings.Contains(err.Error(), "transcript_compare") {
		t.Fatalf("List must fail, naming the analyzer, when its subdirectory exists but cannot be listed: %v", err)
	}
}

func TestSaveAnalyzerFindingsFailsWhenThePreviousScopeFileCannotBeRead(t *testing.T) {
	project := t.TempDir()
	scopeDir := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare")
	if err := os.MkdirAll(filepath.Join(scopeDir, "c-0001.json"), 0o755); err != nil {
		t.Fatal(err)
	}

	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err == nil {
		t.Fatal("expected an error: the scope file path is a directory, so it cannot be read")
	}
}

func TestSaveAnalyzerFindingsFailsWhenTheReviewHistoryCannotBeRead(t *testing.T) {
	project := t.TempDir()
	reviewPath := filepath.Join(project, brand.ProjectFolder, "findings", "review.json")
	if err := os.MkdirAll(reviewPath, 0o755); err != nil {
		t.Fatal(err)
	}

	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err == nil {
		t.Fatal("expected an error: review.json is a directory, so the review history cannot be read")
	}
}

func TestSaveAnalyzerFindingsFailsWhenTheAnalyzerNameCollidesWithAFile(t *testing.T) {
	project := t.TempDir()
	dir := filepath.Join(project, brand.ProjectFolder, "findings")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	// A plain file sits where the analyzer's own folder needs to go, so
	// writeJSONFile's os.MkdirAll cannot create it.
	if err := os.WriteFile(filepath.Join(dir, "transcript_compare"), []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}

	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err == nil {
		t.Fatal("expected an error: the analyzer folder cannot be created because a file already has that name")
	}
}

func TestRecordDecisionFailsWhenTheReviewHistoryFileCannotBeOverwritten(t *testing.T) {
	project := t.TempDir()
	reviewPath := filepath.Join(project, brand.ProjectFolder, "findings", "review.json")
	if err := os.MkdirAll(reviewPath, 0o755); err != nil {
		t.Fatal(err)
	}

	store := NewStore(project)
	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z"); err == nil {
		t.Fatal("expected an error: review.json is a directory, so CanOverwrite must refuse to replace it")
	}
}

func TestRecordDecisionFailsWhenWritingTheUpdatedScopeFileFails(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	failWrites(t)

	if _, _, err := store.RecordDecision("f1", "v1", StatusAccepted, "", "2026-09-19T10:00:00Z"); err == nil {
		t.Fatal("expected an error: the write fails")
	}
}

func TestWriteJSONFileFailsWhenTheValueCannotBeMarshalled(t *testing.T) {
	path := filepath.Join(t.TempDir(), "bad.json")
	// A channel has no JSON representation; encoding/json refuses it.
	if err := writeJSONFile(path, make(chan int)); err == nil {
		t.Fatal("expected an error for a value json.Marshal cannot encode")
	}
	if _, err := os.Stat(path); err == nil {
		t.Fatal("a failed marshal must not leave a file behind")
	}
}

func TestWriteJSONFileFailsWhenTheFinalPathIsAnExistingDirectory(t *testing.T) {
	path := filepath.Join(t.TempDir(), "target")
	if err := os.Mkdir(path, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := writeJSONFile(path, []Finding{testFinding("f1", "c-0001", "v1")}); err == nil {
		t.Fatal("expected an error: renaming the temp file over an existing directory must fail")
	}
	// The directory at path must survive untouched: a failed activation must
	// not have destroyed what was there before.
	info, err := os.Stat(path)
	if err != nil || !info.IsDir() {
		t.Fatalf("expected the pre-existing directory at %s to survive a failed rename, got %v, %v", path, info, err)
	}
}

func TestMatchesFiltersByAnalyzerCategoryAndSeverity(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	needle := testFinding("f2", "c-0001", "v1")
	needle.Analyzer = "guide"
	needle.Category = CategoryPronunciation
	needle.Severity = SeverityError

	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{
		testFinding("f1", "c-0001", "v1"), // Analyzer transcript_compare, CategoryTranscriptDiscrepancy, SeverityWarning
		needle,
	}); err != nil {
		t.Fatal(err)
	}

	byAnalyzer, err := store.List(Query{Analyzer: "guide"})
	if err != nil {
		t.Fatal(err)
	}
	if len(byAnalyzer) != 1 || byAnalyzer[0].ID != "f2" {
		t.Fatalf("Analyzer filter = %+v", byAnalyzer)
	}

	byCategory, err := store.List(Query{Category: CategoryPronunciation})
	if err != nil {
		t.Fatal(err)
	}
	if len(byCategory) != 1 || byCategory[0].ID != "f2" {
		t.Fatalf("Category filter = %+v", byCategory)
	}

	bySeverity, err := store.List(Query{Severity: SeverityError})
	if err != nil {
		t.Fatal(err)
	}
	if len(bySeverity) != 1 || bySeverity[0].ID != "f2" {
		t.Fatalf("Severity filter = %+v", bySeverity)
	}
}

func TestListFailsWhenAScopeFileCannotBeRead(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	scopePath := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare", "c-0001.json")
	makeUnreadable(t, scopePath)

	if _, err := store.List(Query{}); err == nil || !strings.Contains(err.Error(), "c-0001.json") {
		t.Fatalf("List must surface a real read failure on the scope file scopeFiles already found, naming it, not swallow it: %v", err)
	}
}

func TestGetFailsWhenAScopeFileCannotBeRead(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}

	scopePath := filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare", "c-0001.json")
	makeUnreadable(t, scopePath)

	if _, _, err := store.Get("f1"); err == nil || !strings.Contains(err.Error(), "c-0001.json") {
		t.Fatalf("Get must surface locate's read failure on the scope file, naming it, not swallow it: %v", err)
	}
}

func TestListSortsByChapterThenIDAndTreatsAMissingManuscriptAsAnEmptyChapter(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)

	noManuscript := testFinding("f-none", "unused", "v1")
	noManuscript.Manuscript = nil

	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{
		testFinding("f-b", "c-0002", "v1"),
		testFinding("f-a", "c-0001", "v1"),
		noManuscript,
	}); err != nil {
		t.Fatal(err)
	}

	all, err := store.List(Query{})
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 3 {
		t.Fatalf("expected 3 findings, got %+v", all)
	}
	got := []string{all[0].ID, all[1].ID, all[2].ID}
	want := []string{"f-none", "f-a", "f-b"} // "" (no manuscript) < c-0001 < c-0002
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("List() order = %v, want %v (chapter id, then finding id)", got, want)
		}
	}
}

func TestRecordTypeRoundTripsAndTheDefaultClearsIt(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	got, found, err := store.RecordType("f1", "v1", NotePron, "2026-09-19T10:00:00Z")
	if err != nil || !found || got.Review.Type != NotePron || got.Review.Status != StatusUnreviewed {
		t.Fatalf("RecordType = %+v, %v, %v", got.Review, found, err)
	}
	again, _, err := NewStore(project).Get("f1")
	if err != nil || again.Review.Type != NotePron {
		t.Fatalf("a new store over the folder read type %q (%v)", again.Review.Type, err)
	}
	if _, _, err := store.RecordType("f1", "v1", "", "2026-09-19T10:01:00Z"); err != nil {
		t.Fatal(err)
	}
	cleared, _, _ := store.Get("f1")
	if cleared.Review.Type != "" {
		t.Fatalf("type after choosing the default = %q, want absent", cleared.Review.Type)
	}
}

func TestRecordTypeRefusesAnUnknownWordOrEmptyIDAndWritesNothing(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, _, err := store.RecordType("f1", "v1", "loud", "t"); err == nil {
		t.Fatal("expected an unknown type to be refused")
	}
	if _, _, err := store.RecordType("", "v1", NotePron, "t"); err == nil {
		t.Fatal("expected an empty id to be refused")
	}
	if _, err := os.Stat(store.reviewPath()); !os.IsNotExist(err) {
		t.Fatalf("review.json written by a refused retype: %v", err)
	}
}

func TestTypeHistoryIsAppendOnlyAndInterleavesWithDecisions(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	if _, err := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := store.RecordType("f1", "v1", NotePron, "t1"); err != nil {
		t.Fatal(err)
	}
	decided, _, err := store.RecordDecision("f1", "v1", StatusDeferred, "later", "t2")
	if err != nil || decided.Review.Type != NotePron || decided.Review.Status != StatusDeferred {
		t.Fatalf("a decision after a retype = %+v (%v), want the type kept", decided.Review, err)
	}
	retyped, _, err := store.RecordType("f1", "v1", NoteSkip, "t3")
	if err != nil || retyped.Review.Type != NoteSkip || retyped.Review.Status != StatusDeferred || retyped.Review.Note != "later" {
		t.Fatalf("a retype after a decision = %+v (%v), want status and note kept", retyped.Review, err)
	}
	history, err := store.readHistory()
	if err != nil || len(history.Types) != 2 || history.Types[0].Type != NotePron || len(history.Decisions) != 1 {
		t.Fatalf("history = %+v (%v), want both type entries and the decision", history, err)
	}
	// A re-run of the analyzer on unchanged evidence keeps the type; changed evidence drops it.
	same, _ := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v1")})
	if same[0].Review.Type != NoteSkip {
		t.Fatalf("type lost on an unchanged re-run: %+v", same[0].Review)
	}
	changed, _ := store.SaveAnalyzerFindings("transcript_compare", "c-0001", []Finding{testFinding("f1", "c-0001", "v2")})
	if changed[0].Review.Type != "" {
		t.Fatalf("type kept across changed evidence: %+v", changed[0].Review)
	}
}

func TestDefaultNoteTypeMapsEveryCategoryToOneOfTheTen(t *testing.T) {
	for _, category := range Categories() {
		if got := DefaultNoteType(Finding{Category: category}); !validNoteType(got) {
			t.Errorf("%s maps to %q, not one of the ten", category, got)
		}
	}
	if got := DefaultNoteType(Finding{Category: CategoryTranscriptDiscrepancy, Evidence: map[string]any{"kind": "SKIPPED"}}); got != NoteSkip {
		t.Errorf("SKIPPED maps to %q, want skip", got)
	}
	if got := DefaultNoteType(Finding{Category: CategoryAudioQuality, Evidence: map[string]any{"kind": "plosive"}}); got != NotePlosive {
		t.Errorf("plosive maps to %q", got)
	}
}

// #2800 (walkthrough 1): a pickup the retired take review saved is a line read again, not a misread. Every other pickup keeps its
// word.
func TestARetiredTakeReviewPickupIsARepeat(t *testing.T) {
	if got := DefaultNoteType(Finding{Analyzer: "take-review", Category: CategoryPickup, Evidence: map[string]any{"kind": "pickup"}}); got != NoteRepeat {
		t.Errorf("take-review pickup maps to %q, want repeat", got)
	}
	if got := DefaultNoteType(Finding{Analyzer: "teleprompter", Category: CategoryPickup, Evidence: map[string]any{"kind": "restart"}}); got != NoteMisread {
		t.Errorf("a read-aloud restart maps to %q, want misread as before", got)
	}
}

func TestDefaultNoteTypeRefinesAudioQualityByEvidenceKind(t *testing.T) {
	for kind, want := range map[string]NoteType{
		"mouth_click": NoteMouth, "MOUTH": NoteMouth, "plosive": NotePlosive, "breath": NoteBreath, "hiss": NoteNoise, "": NoteNoise,
	} {
		f := Finding{Category: CategoryAudioQuality, Evidence: map[string]any{"kind": kind}}
		if got := DefaultNoteType(f); got != want {
			t.Errorf("audio_quality kind %q = %q, want %q", kind, got, want)
		}
	}
}

func TestRemoveAnalyzerDeletesOnlyThatAnalyzersFindings(t *testing.T) {
	store := NewStore(t.TempDir())
	if _, err := store.SaveAnalyzerFindings("story-bible", "entities", []Finding{testFinding("f1", "c-0001", "v1")}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.SaveAnalyzerFindings("guide", "c-0002", []Finding{testFinding("f2", "c-0002", "v1")}); err != nil {
		t.Fatal(err)
	}
	if err := store.RemoveAnalyzer("story-bible"); err != nil {
		t.Fatal(err)
	}
	left, err := store.List(Query{})
	if err != nil {
		t.Fatal(err)
	}
	if len(left) != 1 || left[0].ID != "f2" {
		t.Fatalf("after removing story-bible = %+v, want only f2", left)
	}
	// Nothing saved for it is not an error, and a name that could leave the folder is refused.
	if err := store.RemoveAnalyzer("story-bible"); err != nil {
		t.Fatalf("a second remove = %v", err)
	}
	if err := store.RemoveAnalyzer(".."); err == nil {
		t.Fatal(`RemoveAnalyzer("..") was not refused`)
	}
}

// failWrites makes every save in the findings package fail until the test ends.
func failWrites(t *testing.T) {
	t.Helper()
	previous := writeFile
	writeFile = func(string, []byte, os.FileMode) error { return errors.New("disk full") }
	t.Cleanup(func() { writeFile = previous })
}

// A snapshot answers every query of one pass from one reading of the files (issue 3749).
func TestSnapshotWhenAskedReadsTheFindingsOnce(t *testing.T) {
	store := NewStore(t.TempDir())
	save := func(chapterID, id string) {
		t.Helper()
		if _, err := store.SaveAnalyzerFindings("transcript_compare", chapterID, []Finding{testFinding(id, chapterID, "v1")}); err != nil {
			t.Fatal(err)
		}
	}
	save("c-0001", "f1")
	snapshot := store.SnapshotWhenAsked()
	first, err := snapshot(Query{ChapterID: "c-0001"})
	if err != nil || len(first) != 1 {
		t.Fatalf("first ask = %d findings, %v; want 1", len(first), err)
	}
	save("c-0002", "f2")
	later, err := snapshot(Query{ChapterID: "c-0002"})
	if err != nil || len(later) != 0 {
		t.Fatalf("a file written after the reading = %d findings, %v; want none", len(later), err)
	}
	fresh, err := store.SnapshotWhenAsked()(Query{ChapterID: "c-0002"})
	if err != nil || len(fresh) != 1 {
		t.Fatalf("the next pass = %d findings, %v; want 1", len(fresh), err)
	}
}

// ListScope answers one analyzer's file for one scope: nothing of another's, and it refuses what List would.
func TestListScopeReadsOneScopeAlone(t *testing.T) {
	project := t.TempDir()
	store := NewStore(project)
	for _, scope := range []string{"c-0001", "c-0002"} {
		if _, err := store.SaveAnalyzerFindings("transcript_compare", scope, []Finding{testFinding("f-"+scope, scope, "v1")}); err != nil {
			t.Fatal(err)
		}
	}

	got, err := store.ListScope("transcript_compare", "c-0001", Query{})
	if err != nil || len(got) != 1 || got[0].ID != "f-c-0001" {
		t.Fatalf("ListScope = %+v, %v", got, err)
	}
	if none, err := store.ListScope("transcript_compare", "c-0009", Query{}); err != nil || len(none) != 0 {
		t.Fatalf("a scope with no file: %+v, %v", none, err)
	}
	if _, err := store.ListScope("transcript_compare", "c-0001", Query{Limit: -1}); err == nil {
		t.Error("a bad query is refused")
	}
	if _, err := store.ListScope("../escape", "c-0001", Query{}); err == nil {
		t.Error("a bad analyzer name is refused")
	}
	if _, err := store.ListScope("transcript_compare", "../escape", Query{}); err == nil {
		t.Error("a bad scope name is refused")
	}
	// A folder where the file belongs cannot be read.
	if err := os.MkdirAll(filepath.Join(project, brand.ProjectFolder, "findings", "transcript_compare", "c-0003.json"), 0o755); err != nil {
		t.Fatal(err)
	}
	if _, err := store.ListScope("transcript_compare", "c-0003", Query{}); err == nil {
		t.Error("an unreadable file is an error, not an empty list")
	}
}
