package editing

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"desktop/internal/evidence"
	"desktop/internal/stages"
	"desktop/internal/tracks"
)

// countReads makes the service count the source files it identifies, by file name.
func countReads(svc *testService) map[string]int {
	reads := map[string]int{}
	svc.identify = func(path, projectFolder string) (evidence.SourceIdentity, error) {
		reads[filepath.Base(path)]++
		return evidence.Identify(path, projectFolder)
	}
	return reads
}

func runScan(t *testing.T, svc *testService) State {
	t.Helper()
	if _, err := svc.Start(context.Background(), Request{DocumentID: "doc-1", ChapterID: "chapter-1", ChapterTitle: "Chapter One"}); err != nil {
		t.Fatalf("Start() error = %v", err)
	}
	svc.Wait()
	return svc.State()
}

// Issue 3273: a run read every take up to three times, and one evaluation of the three editing signals read it three times.
func TestAScanAndAnEvaluationReadEachTakeOnce(t *testing.T) {
	svc := newTestService(t)
	reads := countReads(svc)
	// A decoded take is read again just before and after its decode; one answered from the cache is read once.
	for _, run := range []struct {
		name string
		want int
	}{{"first", 3}, {"repeat", 1}} {
		clear(reads)
		runScan(t, svc)
		if reads["a.wav"] != run.want || reads["b.wav"] != run.want {
			t.Fatalf("the %s run read %v, want each take %d time(s)", run.name, reads, run.want)
		}
	}
	clear(reads)
	if _, err := NewSignalProvider(svc.Service).Signals(context.Background(), chapterContext(), evidenceView(svc)); err != nil {
		t.Fatal(err)
	}
	if reads["a.wav"] != 1 || reads["b.wav"] != 1 {
		t.Fatalf("one evaluation read %v, want each take once", reads)
	}
}

// The content rule (issue 3863): a take rewritten keeping its size and modification time is checked again, and the signals see it.
func TestATakeRewrittenAtTheSameSizeAndTimeIsCheckedAgain(t *testing.T) {
	svc := newTestService(t)
	runScan(t, svc)
	path := filepath.Join(svc.dir, "media", "a.wav")
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, encodeWAV16(t, 1, testRate, toneSamples(testRate, 2, 880, -6)), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatal(err)
	}
	if after, err := os.Stat(path); err != nil || after.Size() != info.Size() || !after.ModTime().Equal(info.ModTime()) {
		t.Fatalf("the rewrite must keep size and time: %v %v", after, err)
	}
	coverage, _, _, err := svc.gatherCoverage(chapterContext(), withIdentify(svc), AnalyzerSilence, AnalyzerVersion)
	if err != nil {
		t.Fatal(err)
	}
	if got := coverage.Items[0].State; got != evidence.StateStale {
		t.Fatalf("the rewritten take reads %q, want stale", got)
	}
	if state := runScan(t, svc); state.Decoded != 1 || state.CacheHits != 1 {
		t.Fatalf("after the rewrite: decoded %d, cached %d, want 1 and 1", state.Decoded, state.CacheHits)
	}
}

func withIdentify(svc *testService) stages.EvidenceView {
	view := evidenceView(svc)
	view.Identify = evidence.OncePerPass(svc.dir, evidence.Identify)
	return view
}

// A take replaced while it is decoded gets no cache entry or ledger record, so the old bytes coming back are decoded, not answered from
// an entry another file's audio was written under.
func TestATakeReplacedDuringItsDecodeIsNotCachedOrRecorded(t *testing.T) {
	svc := newTestService(t)
	path := filepath.Join(svc.dir, "media", "a.wav")
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	replaced := false
	svc.identify = func(file, projectFolder string) (evidence.SourceIdentity, error) {
		identity, err := evidence.Identify(file, projectFolder)
		if file == path && !replaced { // right after the run's read of the take, before its decode
			replaced = true
			if err := os.WriteFile(path, encodeWAV16(t, 1, testRate, toneSamples(testRate, 2, 880, -6)), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		return identity, err
	}
	runScan(t, svc)
	if err := os.WriteFile(path, original, 0o600); err != nil {
		t.Fatal(err)
	}
	if state := runScan(t, svc); state.Decoded != 1 || state.CacheHits != 1 {
		t.Fatalf("after the old bytes came back: decoded %d, cached %d, want 1 and 1", state.Decoded, state.CacheHits)
	}
}

// Items cut from one recording are one file to read, not one an item.
func TestACheckReadsARecordingSharedByItsItemsOnce(t *testing.T) {
	svc := newTestService(t)
	var cut []tracks.Item
	for i := range 6 {
		item := svc.track.Items[0]
		item.GUID, item.Position = fmt.Sprintf("item-%d", i), float64(5*i)
		cut = append(cut, item)
	}
	if err := os.WriteFile(svc.rppPath, []byte(itemsRPP(cut...)), 0o600); err != nil {
		t.Fatal(err)
	}
	reads := countReads(svc)
	runScan(t, svc)
	clear(reads)
	if state := runScan(t, svc); state.CacheHits != 6 || reads["a.wav"] != 1 {
		t.Fatalf("a repeat check of 6 cuts: %d from the cache, %d reads, want 6 and 1", state.CacheHits, reads["a.wav"])
	}
}

// The run's one read of a shared file can be long before an item's decode. A take swapped after it and put back before the decode ends
// must not leave the other audio's scan under the take's own bytes.
func TestATakeSwappedAndPutBackDuringARunIsNotCachedAsTheOtherAudio(t *testing.T) {
	svc := newTestService(t)
	path := filepath.Join(svc.dir, "media", "a.wav")
	original, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	identity, err := evidence.Identify(path, svc.dir)
	if err != nil {
		t.Fatal(err)
	}
	write := func(content []byte) {
		if err := os.WriteFile(path, content, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	calls := 0
	svc.identify = func(file, projectFolder string) (evidence.SourceIdentity, error) {
		if file != path {
			return evidence.Identify(file, projectFolder)
		}
		calls++
		if calls == 2 { // the first read after the run's own: put the take back just before it
			write(original)
		}
		got, err := evidence.Identify(file, projectFolder)
		if calls == 1 { // swapped for silence right after the run's read
			write(encodeWAV16(t, 1, testRate, toneSamples(testRate, 2, 440, -200)))
		}
		return got, err
	}
	runScan(t, svc)
	key := CacheKey(identity, scanCacheVersion, scanParamHash(svc.scanOptions()), evidence.PlayedRange{Start: 0, End: 2})
	if scan, ok := ReadScan(svc.cache, key); ok && len(scan.Silences) != 0 {
		t.Fatalf("the tone's entry holds the silent file's scan: %+v", scan.Silences)
	}
}
