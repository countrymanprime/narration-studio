package main

import (
	"testing"

	"desktop/internal/bridge"
	"desktop/internal/contractfile"
	"desktop/internal/coverage"
	"desktop/internal/dawport"
	"desktop/internal/findings"
	"desktop/internal/gapreview"
	"desktop/internal/tracks"
)

const retakeItem = "{BBBBBBBB-0000-4000-8000-00000000000B}"

// retakeFixture: "the Queen shouted." (tokens 4 to 6) heard at 12 to 14 s on my item, read again at 102 to 106 s on another item
// of the same track, and listed as a retake by the recording check.
type retakeFixture struct {
	deps      retakeDeps
	mover     *fakeReplacer
	findingID string
	track     tracks.Track
	folder    string
}

func newRetakeFixture(t *testing.T) *retakeFixture {
	t.Helper()
	replace := newReplaceFixture(t)
	view := replaceView()
	for i, word := range []string{"“Off", "with", "her", "head!”", "the", "Queen", "shouted.", "The"} {
		view.Tokens[i].Text = word
	}
	view.Items = append(view.Items, coverage.AlignmentItem{Index: 1, ItemGUID: retakeItem, Live: true, TakeGUID: "{R}", Position: 100, Length: 10, PlayRate: 1})
	start, end := 2.0, 6.0
	finding := findings.Finding{
		SchemaVersion: findings.SchemaVersion, ID: "f00d", Analyzer: gapreview.RetakeAnalyzer, Category: findings.CategoryDuplicateRead,
		Severity: findings.SeverityInfo, ConfidenceReason: coverage.ConfNoWordScores, EvidenceVersion: "v1",
		Source:     findings.Source{ItemGUID: retakeItem},
		Manuscript: &findings.Manuscript{ChapterID: replaceChapter, Expected: "the Queen shouted."},
		TimeRange:  &findings.TimeRange{Start: 102, End: 106, SourceStart: &start, SourceEnd: &end},
		Evidence: map[string]any{"after_last_audio": true, "paragraph": 1, "last_paragraph": 1, "first_token": 4, "end_token": 7,
			"end_item_guid": retakeItem, "end_source_time": end},
		Review: findings.ReviewState{Status: findings.StatusUnreviewed},
	}
	store := findings.NewStore(replace.project)
	if _, err := store.SaveAnalyzerFindings(gapreview.RetakeAnalyzer, replaceChapter, []findings.Finding{finding}); err != nil {
		t.Fatal(err)
	}
	f := &retakeFixture{mover: replace.replacer, findingID: finding.ID, track: tracks.Track{Items: []tracks.Item{{GUID: replaceMine}, {GUID: retakeItem}}}}
	f.mover.retake = dawport.RetakeMoved{Result: dawport.OK("Done.", true).WithUndoSteps(1)}
	f.deps = retakeDeps{
		support: dawport.Support{Available: true, Level: dawport.Experimental}, mover: f.mover, daw: "REAPER", log: replace.deps.log,
		findings:  store,
		alignment: func(string) (coverage.AlignmentView, error) { return view, nil },
		folder:    func(string) string { return f.folder },
		project:   func() (tracks.Project, error) { return tracks.Project{Tracks: []tracks.Track{f.track}}, nil },
	}
	return f
}

func (f *retakeFixture) finding(t *testing.T) findings.Finding {
	t.Helper()
	finding, found, err := findRetake(f.deps, replaceChapter, f.findingID, true)
	if err != nil || !found {
		t.Fatalf("finding = %v, %v", found, err)
	}
	return finding
}

// Using a retake sends the DAW the old read and the retake's two ends, settles the finding and marks it used; putting the old
// read back opens it again and says where the new read went (#5114).
func TestUseTheNewReadAndPutTheOldReadBack(t *testing.T) {
	f := newRetakeFixture(t)
	plan, err := planRetake(f.deps, replaceChapter, f.findingID)
	if err != nil || !plan.view.Result.OK || plan.view.Paragraph != 1 || plan.view.Shift != 2 {
		t.Fatalf("plan = %+v, %v", plan.view, err)
	}
	used, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil || !used.Result.OK {
		t.Fatalf("use = %+v, %v", used, err)
	}
	want := dawport.UseRetakeRequest{ItemGUID: replaceMine, Start: 12, End: 14, RetakeItemGUID: retakeItem, RetakeStart: 102,
		RetakeEndItemGUID: retakeItem, RetakeEnd: 106, FadeMs: retakeFadeMs, ID: f.findingID}
	if len(f.mover.used) != 1 || f.mover.used[0] != want {
		t.Fatalf("sent %+v, want %+v", f.mover.used, want)
	}
	if got := f.finding(t); !retakeUsed(got) || got.Review.Status != findings.StatusAccepted || got.Review.Fix != findings.FixEdit {
		t.Fatalf("after use: %+v %+v", got.Review, got.Evidence)
	}
	if again, _ := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID); again.Result.Refused != retakeUsedSentence {
		t.Fatalf("used twice: %+v", again.Result)
	}
	// A later check that no longer hears it keeps it, so it can still be put back.
	if _, err := f.deps.findings.SaveAnalyzerFindings(gapreview.RetakeAnalyzer, replaceChapter, nil); err != nil {
		t.Fatal(err)
	}
	f.mover.retake.At = 842
	back, err := dawRestoreRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil || back.Result.Message != "Done. The new read is after the last audio, at 00:14:02.000." {
		t.Fatalf("restore = %+v, %v", back.Result, err)
	}
	if got := f.finding(t); retakeUsed(got) || got.Review.Status != findings.StatusUnreviewed {
		t.Fatalf("after put-back: %+v", got.Review)
	}
	if again, _ := dawRestoreRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID); again.Result.Refused != retakeNotUsedSentence {
		t.Fatalf("put back twice: %+v", again.Result)
	}
}

func TestTheAppsUndoOpensAUsedRetakeAgain(t *testing.T) {
	f := newRetakeFixture(t)
	if _, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID); err != nil {
		t.Fatal(err)
	}
	if _, err := retakeForgetIn(f.deps, replaceChapter, f.findingID); err != nil {
		t.Fatal(err)
	}
	if got := f.finding(t); retakeUsed(got) || got.Review.Status != findings.StatusUnreviewed {
		t.Fatalf("after undo: %+v %+v", got.Review, got.Evidence)
	}
}

// Nothing is sent to the DAW where the move would leave the chapter wrong, or the retake is not what was checked.
func TestUseTheNewReadRefusesAndSendsNothing(t *testing.T) {
	for name, c := range map[string]struct {
		change func(*retakeFixture)
		want   string
	}{
		"several voices": {func(f *retakeFixture) { f.folder = "{F}" }, retakeFolderSentence},
		"fixed lanes":    {func(f *retakeFixture) { f.track.FixedLanes = true }, retakeLanesSentence},
		"item gone":      {func(f *retakeFixture) { f.track.Items = nil }, retakeNotCurrentSentence},
		"words changed": {func(f *retakeFixture) {
			view, _ := f.deps.alignment("")
			view.Tokens[5].Text = "King"
		}, retakeNotCurrentSentence},
		"not connected":  {func(f *retakeFixture) { f.deps.mover = nil }, replaceNotConnected("REAPER")},
		"unknown retake": {func(f *retakeFixture) { f.findingID = "nope" }, retakeGoneSentence},
	} {
		f := newRetakeFixture(t)
		c.change(f)
		got, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
		if err != nil || got.Result.OK || got.Result.Refused != c.want || len(f.mover.used) != 0 {
			t.Errorf("%s: %+v, %v, sent %v", name, got.Result, err, f.mover.used)
		}
	}
}

// The payloads as the host sends them (tests/fixtures/contracts/retake-*.json), for the UI's schemas.
func TestRetakeContractPayloads(t *testing.T) {
	stable := func(name string, value any) {
		t.Helper()
		got, err := contractfile.Stabilize(value)
		if err != nil {
			t.Fatal(err)
		}
		contractfile.Check(t, name, got)
	}
	f := newRetakeFixture(t)
	plan, err := planRetake(f.deps, replaceChapter, f.findingID)
	if err != nil {
		t.Fatal(err)
	}
	stable("retake-plan-ok", plan.view)
	used, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil {
		t.Fatal(err)
	}
	stable("retake-used", used)
	refused, err := planRetake(f.deps, replaceChapter, f.findingID)
	if err != nil {
		t.Fatal(err)
	}
	stable("retake-plan-refused", refused.view)
	f.mover.retake.At = 842
	restored, err := dawRestoreRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil {
		t.Fatal(err)
	}
	stable("retake-restored", restored)
}

// An answer that comes too late may still have moved the audio, so the way back stays.
func TestALateAnswerKeepsPutTheOldReadBack(t *testing.T) {
	f := newRetakeFixture(t)
	f.mover.err = bridge.ErrAnswerLate
	got, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil || got.Result.OK {
		t.Fatalf("use = %+v, %v", got.Result, err)
	}
	if !retakeUsed(f.finding(t)) {
		t.Fatal("the retake is not marked, so the old read could never be put back")
	}
}

// A check that heard the retake again opens its note; the DAW still decides whether the old read can be put back.
func TestPutBackIsStillAskedOfTheDAWAfterACheckOpenedTheNote(t *testing.T) {
	f := newRetakeFixture(t)
	if _, err := dawUseRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID); err != nil {
		t.Fatal(err)
	}
	finding := f.finding(t)
	delete(finding.Evidence, gapreview.UsedKey)
	if _, err := f.deps.findings.MergeAnalyzerFindings(gapreview.RetakeAnalyzer, replaceChapter, []findings.Finding{finding}); err != nil {
		t.Fatal(err)
	}
	got, err := dawRestoreRetakeIn(t.Context(), f.deps, replaceChapter, f.findingID)
	if err != nil || !got.Result.OK || len(f.mover.retakeRestored) != 1 {
		t.Fatalf("restore = %+v, %v", got.Result, err)
	}
}
