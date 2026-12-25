package evidence

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"testing"
	"unsafe"

	"desktop/internal/tracks"
)

// HashParts' digests are stored in the ledger: how it builds its input may change, what it hashes may not.
func TestHashPartsHashesEachPartBehindItsLength(t *testing.T) {
	for _, parts := range [][]string{{}, {""}, {"ab", "c"}, {"a", "bc"}, {"1.000000", "{GUID}", "0123456789abcdef", "é — 🎙"}} {
		old := sha256.New()
		for _, part := range parts {
			_, _ = fmt.Fprintf(old, "%d:%s", len(part), part)
		}
		if got, want := HashParts(parts...), hex.EncodeToString(old.Sum(nil)); got != want {
			t.Errorf("HashParts(%q) = %s, want %s", parts, got, want)
		}
	}
}

func memoItem() tracks.Item {
	return tracks.Item{GUID: "{A}", Position: 1, Length: 2, Supported: true, Takes: []tracks.Take{{SourceFile: "a.wav", PlayRate: 1}, {SourceFile: "a.wav", PlayRate: 1, SOFFS: 3}}}
}

// Every value a fingerprint is made from gives another answer when it changes: a kept answer is never one for other values.
func TestAKeptFingerprintIsNeverAnsweredForOtherValues(t *testing.T) {
	identity := SourceIdentity{Path: "a.wav", Size: 10, PartialHash: "h"}
	changes := map[string]func(*tracks.Item, *SourceIdentity){
		"nothing":      func(*tracks.Item, *SourceIdentity) {},
		"guid":         func(i *tracks.Item, _ *SourceIdentity) { i.GUID = "{B}" },
		"position":     func(i *tracks.Item, _ *SourceIdentity) { i.Position = 1.5 },
		"length":       func(i *tracks.Item, _ *SourceIdentity) { i.Length = 3 },
		"muted":        func(i *tracks.Item, _ *SourceIdentity) { i.Muted = true },
		"active take":  func(i *tracks.Item, _ *SourceIdentity) { i.ActiveTake = 1 },
		"offset":       func(i *tracks.Item, _ *SourceIdentity) { i.Takes[0].SOFFS = 0.5 },
		"section":      func(i *tracks.Item, _ *SourceIdentity) { i.Takes[0].Section = &tracks.SectionOffsets{StartPos: 0.75} },
		"play rate":    func(i *tracks.Item, _ *SourceIdentity) { i.Takes[0].PlayRate = 1.25 },
		"source path":  func(_ *tracks.Item, s *SourceIdentity) { s.Path = "b.wav" },
		"source size":  func(_ *tracks.Item, s *SourceIdentity) { s.Size = 11 },
		"source bytes": func(_ *tracks.Item, s *SourceIdentity) { s.PartialHash = "i" },
	}
	seen := map[string]string{}
	for name, change := range changes {
		item, source := memoItem(), identity
		change(&item, &source)
		identify := func(string) (SourceIdentity, error) { return source, nil }
		for ask := range 2 { // the first builds, the second is the kept one
			got, _ := ComputeChapterFingerprint([]tracks.Item{item}, identify)
			if want := buildFingerprint([]identified{{item: item, identity: source}}); !reflect.DeepEqual(got, want) {
				t.Errorf("%s, ask %d: %+v, want %+v", name, ask, got, want)
			}
		}
		got, _ := ComputeChapterFingerprint([]tracks.Item{item}, identify)
		printed := fmt.Sprint(got)
		if other, ok := seen[printed]; ok {
			t.Errorf("%s and %s answer the same fingerprint", name, other)
		}
		seen[printed] = name
	}
}

// A parsed GUID is a slice of the project file's whole text: a kept fingerprint that held it would hold every saved version of the file.
func TestAKeptFingerprintHoldsNoneOfTheProjectText(t *testing.T) {
	file := "IGUID {A} and the rest of a large project file"
	item := memoItem()
	item.GUID = file[6:9]
	got := buildFingerprint([]identified{{item: item}})
	if len(got.ItemFacts) != 1 {
		t.Fatalf("facts = %v", got.ItemFacts)
	}
	for _, keys := range [][]string{slices.Collect(maps.Keys(got.ItemFingerprints)), slices.Collect(maps.Keys(got.AnalysisKeys)), slices.Collect(maps.Keys(got.ItemFacts))} {
		if unsafe.StringData(keys[0]) == unsafe.StringData(item.GUID) {
			t.Fatal("a key is a slice of the project text")
		}
	}
}

func TestTheFingerprintMemoStaysInsideItsItemBound(t *testing.T) {
	memo := &fingerprintMemo{}
	for chapter := range 3 {
		items := make([]identified, maxMemoItems/2)
		for i := range items {
			items[i] = identified{item: tracks.Item{GUID: fmt.Sprintf("{%d-%d}", chapter, i), Takes: []tracks.Take{{}}}}
		}
		memo.of(items)
		if memo.items > maxMemoItems {
			t.Fatalf("holds %d items after chapter %d", memo.items, chapter)
		}
	}
	held := memo.items
	over := make([]identified, maxMemoItems+1)
	for i := range over {
		over[i] = identified{item: tracks.Item{GUID: fmt.Sprintf("{over-%d}", i), Takes: []tracks.Take{{}}}}
	}
	if memo.of(over); memo.items != held {
		t.Fatalf("a chapter past the bound was kept: %d items", memo.items)
	}
}
