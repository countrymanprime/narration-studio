package evidence

import (
	"crypto/sha256"
	"encoding/binary"
	"math"
	"sync"

	"desktop/internal/tracks"
)

// A chapter's fingerprint hashes every item a few times over and builds three maps, and every read of a checked book asks for every chapter's
// (the pickups badge does on each page change, #4352). It is a function of the items' own values and their sources' identities and of
// nothing else, so it is kept under a hash of exactly those: a change to either is another key, and there is nothing to invalidate.

// maxMemoItems bounds what the memo holds, counted in items: twice the largest measured book (30,000, at about 400 bytes each).
// shortcut: past it everything is dropped and built again, so a book with more items than this gains nothing; keep the latest used if one does.
const maxMemoItems = 1 << 16

var fingerprints = &fingerprintMemo{}

type fingerprintMemo struct {
	mu sync.Mutex
	// +checklocks:mu
	held map[[sha256.Size]byte]LedgerFingerprint
	// +checklocks:mu
	items int
}

// identified is an item that counts towards a fingerprint, with its active take's source identity.
type identified struct {
	item     tracks.Item
	identity SourceIdentity
}

// memoKey hashes what buildFingerprint reads of each item: changing what it reads means changing this.
func memoKey(items []identified) [sha256.Size]byte {
	encoded := make([]byte, 0, 256*len(items))
	text := func(s string) {
		encoded = binary.AppendUvarint(encoded, uint64(len(s)))
		encoded = append(encoded, s...)
	}
	number := func(f float64) { encoded = binary.LittleEndian.AppendUint64(encoded, math.Float64bits(f)) }
	for _, each := range items {
		item := each.item
		played := ItemPlayedRange(item)
		text(item.GUID)
		text(each.identity.Path)
		text(each.identity.PartialHash)
		encoded = binary.AppendVarint(encoded, each.identity.Size)
		encoded = binary.AppendVarint(encoded, int64(item.ActiveTake))
		number(played.Start)
		number(played.End)
		number(item.Active().PlayRate)
		number(item.Position)
		number(item.Length)
		encoded = append(encoded, formatBool(item.Muted)...)
	}
	return sha256.Sum256(encoded)
}

// of answers the fingerprint of items, building it when these values have not been asked before. The maps it answers are shared with every
// later answer: callers read them and never write into them.
func (m *fingerprintMemo) of(items []identified) LedgerFingerprint {
	key := memoKey(items)
	m.mu.Lock()
	held, ok := m.held[key]
	m.mu.Unlock()
	if ok {
		return held
	}
	// Built outside the lock: two callers that miss together build twice.
	built := buildFingerprint(items)
	if len(items) > maxMemoItems {
		return built
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.held[key]; !ok {
		if m.items+len(items) > maxMemoItems || m.held == nil {
			m.held, m.items = map[[sha256.Size]byte]LedgerFingerprint{}, 0
		}
		m.held[key] = built
		m.items += len(items)
	}
	return built
}
