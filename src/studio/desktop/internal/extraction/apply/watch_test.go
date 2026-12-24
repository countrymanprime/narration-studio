package apply

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"desktop/internal/extraction"
	"desktop/internal/extraction/store"
)

// preparingBible records what Prepare was asked for.
type preparingBible struct {
	*FakeBible
	prepared [][]string
}

func (b *preparingBible) Prepare(_ context.Context, names []string, _ func(done, total int)) error {
	b.prepared = append(b.prepared, names)
	return nil
}

func offered(t *testing.T, h *harness, payloads ...store.Payload) {
	t.Helper()
	raws := make([]store.Raw, len(payloads))
	for i, p := range payloads {
		raws[i] = store.Raw{Payload: p, Confidence: conf(0.9)}
	}
	if _, err := h.store.Ingest(store.SourceGLiNER, raws, store.Context{Bible: storeBible(h.bible.Entities), At: time.Unix(0, 0).UTC()}); err != nil {
		t.Fatal(err)
	}
}

func entryNamed(name string, aliases ...string) store.Payload {
	return store.Payload{Kind: extraction.KindEntry, Name: name, Type: "Character", Aliases: aliases}
}

func TestSettleAsksForTheNewNamesOnceBeforeAddingThem(t *testing.T) {
	h := newHarness(t, wren)
	offered(t, h, entryNamed("Brook", "Brooky"), entryNamed("Cole"), entryNamed("Wren"),
		store.Payload{Kind: extraction.KindAlias, Entry: "Wren", Alias: "Little Wren"})
	bible := &preparingBible{FakeBible: h.bible}
	var progress [][2]int
	_, err := New(h.store, bible).Watched(context.Background(), Watch{Applied: func(done, total int) { progress = append(progress, [2]int{done, total}) }}).Settle()
	if err != nil {
		t.Fatal(err)
	}
	// Wren is an entry already, so nothing is asked about that name.
	if want := []string{"Brook", "Brooky", "Cole", "Little Wren"}; len(bible.prepared) != 1 || !slices.Equal(bible.prepared[0], want) {
		t.Fatalf("prepared %q", bible.prepared)
	}
	if want := [][2]int{{0, 4}, {1, 4}, {2, 4}, {3, 4}, {4, 4}}; !slices.Equal(progress, want) {
		t.Fatalf("progress %v", progress)
	}
}

func TestStoppedSettleHoldsWhatItHadNotAddedAndTheNextOneAddsIt(t *testing.T) {
	h := newHarness(t)
	offered(t, h, entryNamed("Brook"), entryNamed("Cole"), entryNamed("Dara"))
	ctx, cancel := context.WithCancel(context.Background())
	_, err := h.app.Watched(ctx, Watch{Applied: func(done, _ int) {
		if done == 1 {
			cancel()
		}
	}}).Settle()
	if !errors.Is(err, context.Canceled) {
		t.Fatalf("err %v", err)
	}
	if len(h.bible.Entities) != 1 {
		t.Fatalf("entries %+v", h.bible.Entities)
	}
	all, _ := h.store.List()
	for _, s := range all {
		added := s.Payload.Name == "Brook"
		if added != (s.Applied != nil) {
			t.Fatalf("%s applied %+v", s.Payload.Name, s.Applied)
		}
		if !added && (s.Status != extraction.StatusNeedsVerification || s.Reason != store.ReasonStopped) {
			t.Fatalf("%s is listed as %s %q", s.Payload.Name, s.Status, s.Reason)
		}
	}
	if err := h.store.Resume(storeBible(h.bible.Entities)); err != nil {
		t.Fatal(err)
	}
	if _, err := h.app.Settle(); err != nil {
		t.Fatal(err)
	}
	if len(h.bible.Entities) != 3 {
		t.Fatalf("after Resume the rest is added: %+v", h.bible.Entities)
	}
}

// Going through the waiting suggestions after a stop must not add the others: the first click would undo the Cancel, and
// do the whole slow adding with nothing on screen (#3660).
func TestADecisionAfterAStopAddsOnlyWhatWasDecided(t *testing.T) {
	for name, decide := range map[string]struct {
		do      func(a *Applier, id string) (Result, error)
		entries int
	}{
		"reject": {func(a *Applier, id string) (Result, error) { return a.Reject(id) }, 0},
		"accept": {func(a *Applier, id string) (Result, error) { return a.Accept(id, nil) }, 1},
	} {
		h := newHarness(t)
		offered(t, h, entryNamed("Brook"), entryNamed("Cole"), entryNamed("Dara"))
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if _, err := h.app.Watched(ctx, Watch{}).Settle(); !errors.Is(err, context.Canceled) {
			t.Fatalf("%s: %v", name, err)
		}
		all, _ := h.store.List()
		if _, err := decide.do(h.app, all[1].ID); err != nil {
			t.Fatal(err)
		}
		if len(h.bible.Entities) != decide.entries {
			t.Fatalf("%s added %+v", name, h.bible.Entities)
		}
		for _, s := range []store.Suggestion{h.get(all[0].ID), h.get(all[2].ID)} {
			if s.Applied != nil || s.Reason != store.ReasonStopped {
				t.Fatalf("%s: %s is %s %q", name, s.Payload.Name, s.Status, s.Reason)
			}
		}
	}
}
