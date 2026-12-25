package editing

import (
	"math"
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/findings"
)

// #3624: two items of one chapter that share an item GUID (a track copied in from another project) keep their own file, take and finding
// ids, so a finding never names its twin's audio. A twin is told apart by its order among the chapter's items (scopeKeys).

func liveFindings(t *testing.T, svc *testService, class string) []findings.Finding {
	t.Helper()
	all, err := svc.Candidates("chapter-1")
	if err != nil {
		t.Fatal(err)
	}
	var out []findings.Finding
	for _, f := range all {
		if f.Evidence["class"] == class && !f.NotInLatestRun {
			out = append(out, f)
		}
	}
	return out
}

func TestEmptySpaceFindingsNameEachTwinsOwnFile(t *testing.T) {
	svc := newTestService(t)
	// Each twin is a tone then a second of silence, so each has its own empty space.
	for _, name := range []string{"a.wav", "b.wav"} {
		samples := concatSamples(toneSamples(testRate, 1, 440, -6), silenceSamples(testRate, 1))
		if err := os.WriteFile(filepath.Join(svc.dir, "media", name), encodeWAV16(t, 1, testRate, samples), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	first, second := svc.track.Items[0], svc.track.Items[1]
	first.GUID, second.GUID = "dup", "dup"
	if err := os.WriteFile(svc.rppPath, []byte(itemsRPP(first, second)), 0o600); err != nil {
		t.Fatal(err)
	}
	svc.config.Policy = func() Policy { return Policy{MaxGapSeconds: sec(0.5), TailMaxSeconds: sec(0.5)} }
	scanChapterOne(t, svc)

	files := map[float64]string{}
	for _, f := range liveFindings(t, svc, "silence") {
		if f.Source.ItemGUID != "dup" {
			t.Fatalf("Source.ItemGUID = %q, want the item's own GUID", f.Source.ItemGUID)
		}
		files[math.Round(f.TimeRange.Start)] = filepath.Base(f.Source.File)
	}
	if len(files) != 2 || files[1] != "a.wav" || files[6] != "b.wav" {
		t.Fatalf("finding files by start = %v, want a.wav at 1 s and b.wav at 6 s", files)
	}
}

func TestTwoTwinsOnOneFileEachKeepTheirClickFinding(t *testing.T) {
	svc := newClickService(t)
	first := svc.track.Items[0]
	first.GUID = "dup"
	second := first
	second.Position = 5
	if err := os.WriteFile(svc.rppPath, []byte(itemsRPP(first, second)), 0o600); err != nil {
		t.Fatal(err)
	}
	scanChapterOne(t, svc)

	clicks := liveFindings(t, svc, "click")
	if len(clicks) != 2 || clicks[0].ID == clicks[1].ID {
		t.Fatalf("click findings = %+v, want one per twin with its own id", clicks)
	}
	if _, _, err := svc.findings.RecordDecision(clicks[0].ID, clicks[0].EvidenceVersion, findings.StatusDismissed, "", "2026-01-01T00:00:00Z"); err != nil {
		t.Fatal(err)
	}
	scanChapterOne(t, svc)
	dismissed := 0
	for _, f := range liveFindings(t, svc, "click") {
		if f.Review.Status == findings.StatusDismissed {
			dismissed++
		}
	}
	if dismissed != 1 {
		t.Fatalf("%d click findings dismissed, want only the one the narrator dismissed", dismissed)
	}
}

// Twins with the same pause at the same place in the same file differ only by name, so their empty-space ids must come from it.
func TestTwinsWithTheSamePauseEachKeepTheirEmptySpaceFinding(t *testing.T) {
	svc := newTestService(t)
	samples := concatSamples(toneSamples(testRate, 0.5, 440, -6), silenceSamples(testRate, 1), toneSamples(testRate, 0.5, 440, -6))
	if err := os.WriteFile(filepath.Join(svc.dir, "media", "a.wav"), encodeWAV16(t, 1, testRate, samples), 0o600); err != nil {
		t.Fatal(err)
	}
	first := svc.track.Items[0]
	first.GUID = "dup"
	second := first
	second.Position = 5
	if err := os.WriteFile(svc.rppPath, []byte(itemsRPP(first, second)), 0o600); err != nil {
		t.Fatal(err)
	}
	svc.config.Policy = func() Policy { return Policy{MaxGapSeconds: sec(0.5)} }
	scanChapterOne(t, svc)

	// The pause in each twin and the gap between them.
	if got := liveFindings(t, svc, "silence"); len(got) != 3 {
		t.Fatalf("%d empty-space findings, want 3: %+v", len(got), got)
	}
}

func TestACandidateThatSpansBothTwinsListsEach(t *testing.T) {
	first := ItemAudible{ItemGUID: "dup", Extent: TimelineInterval{Start: 0, End: 2}, Silences: []TimelineInterval{{Start: 1, End: 2}}}
	second := ItemAudible{ItemGUID: "dup", Key: "dup#2", Extent: TimelineInterval{Start: 2, End: 4}, Silences: []TimelineInterval{{Start: 2, End: 3}}}
	candidates, ok := ComposeEmptySpace([]ItemAudible{first, second}, Policy{MaxGapSeconds: sec(1)})
	if !ok || len(candidates) != 1 || len(candidates[0].ItemGUIDs) != 2 {
		t.Fatalf("candidates = %+v, want one that lists both twins", candidates)
	}
}
