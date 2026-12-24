package evidence

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

func TestOncePerPassReadsEachPathOnceAndRemembersAFailure(t *testing.T) {
	reads := map[string]int{}
	identify := OncePerPass("folder", func(path, projectFolder string) (SourceIdentity, error) {
		reads[path]++
		if path == "gone.wav" {
			return SourceIdentity{}, fs.ErrNotExist
		}
		return SourceIdentity{Path: projectFolder + "/" + path}, nil
	})
	for range 3 {
		if got, err := identify("a.wav"); err != nil || got.Path != "folder/a.wav" {
			t.Fatalf("a.wav: %+v, %v", got, err)
		}
		if _, err := identify("gone.wav"); !errors.Is(err, fs.ErrNotExist) {
			t.Fatalf("gone.wav: %v", err)
		}
	}
	if reads["a.wav"] != 1 || reads["gone.wav"] != 1 {
		t.Fatalf("reads: %v, want one of each", reads)
	}
}

// The content rule (#3863): a file rewritten with the size and modification time it had is another identity on the next pass.
func TestTheNextPassSeesASameSizeSameTimeRewrite(t *testing.T) {
	path := filepath.Join(t.TempDir(), "take.wav")
	written := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	identity := func() SourceIdentity {
		got, err := OncePerPass("", Identify)(path)
		if err != nil {
			t.Fatal(err)
		}
		return got
	}
	put := func(content string) {
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(path, written, written); err != nil {
			t.Fatal(err)
		}
	}
	put("first take")
	before := identity()
	put("other take")
	after := identity()
	if before.PartialHash == after.PartialHash || before.Size != after.Size || !before.ModTime.Equal(after.ModTime) {
		t.Fatalf("before %+v, after %+v: want another content hash at the same size and time", before, after)
	}
}

func TestOncePerPassIsSafeForConcurrentAsks(t *testing.T) {
	reads := 0
	identify := OncePerPass("", func(string, string) (SourceIdentity, error) {
		reads++ // under the pass's lock: -race fails this test if it is not
		return SourceIdentity{}, nil
	})
	var wg sync.WaitGroup
	for range 16 {
		wg.Go(func() { _, _ = identify("a.wav") })
	}
	wg.Wait()
	if reads != 1 {
		t.Fatalf("%d reads, want 1", reads)
	}
}
