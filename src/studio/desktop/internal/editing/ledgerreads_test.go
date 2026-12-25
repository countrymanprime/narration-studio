package editing

import (
	"fmt"
	"os"
	"testing"

	"desktop/internal/persist"
	"desktop/internal/tracks"
)

// Issue 3361: a check asked the ledger store once an item, and every ask lists the folder and reads every record file, so a check of a
// book's chapter cost its items times the book's records. The folders a repeat check lists must not grow with the items.
func TestACheckListsTheLedgerOnceHoweverManyItems(t *testing.T) {
	listings := func(items int) int64 {
		svc := newTestService(t)
		var cut []tracks.Item
		for i := range items {
			item := svc.track.Items[0]
			item.GUID, item.Position = fmt.Sprintf("item-%d", i), float64(5*i)
			cut = append(cut, item)
		}
		if err := os.WriteFile(svc.rppPath, []byte(itemsRPP(cut...)), 0o600); err != nil {
			t.Fatal(err)
		}
		runScan(t, svc)
		_, before := persist.Work()
		if state := runScan(t, svc); state.CacheHits != items {
			t.Fatalf("the repeat check of %d items answered %d from the cache", items, state.CacheHits)
		}
		_, after := persist.Work()
		return after - before
	}
	if two, eight := listings(2), listings(8); eight != two {
		t.Fatalf("a repeat check listed %d folders for 2 items and %d for 8, want the same", two, eight)
	}
}
