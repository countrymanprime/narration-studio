package findings

import (
	"cmp"
	"fmt"
	"slices"

	"desktop/internal/persist"
)

// Carry says which findings an analyzer wrote before a change in how it writes them are which of the ones it writes now.
type Carry struct {
	// Written reports whether a stored finding is written the old way. A scope with none is left alone.
	Written func(stored Finding) bool
	// Match reports whether next is prior, and how far apart they are: the closest pair is taken first.
	Match func(prior, next Finding) (apart float64, ok bool)
}

// CarryReviews moves the narrator's review of each stored finding to the one in fresh that is it, for a change in how an
// analyzer writes a finding that changes its id or EvidenceVersion (#5200). The status, fix and note, the chosen type and
// the thread are written to the history under the new id, and a stored finding with another id is dropped so it is not
// listed beside its successor. An id can pass from one finding to another (equal words are numbered), so what the history
// holds for it from the old owner is cleared first. A decision already made against other evidence stays so: its note is
// kept and the finding is unreviewed. Call it before SaveAnalyzerFindings.
func (s *Store) CarryReviews(analyzer, scope string, fresh []Finding, carry Carry) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := s.scopePath(analyzer, scope)
	if err != nil {
		return err
	}
	previous, err := s.readScope(path)
	if err != nil || !slices.ContainsFunc(previous, carry.Written) {
		return err
	}
	pairs := pairUp(previous, fresh, carry.Match)
	history, err := s.readHistory()
	if err != nil {
		return err
	}
	// The history is written before the findings. Should that second write fail, the same findings are read again, and
	// their ids by then hold what was moved onto them: moving it a second time would put answers on the wrong flags
	// (#5205). So the history names the set it moved, in the same write, and it is not moved again.
	from := storedSet(analyzer, previous)
	added := moveReviews(history, previous, fresh, pairs)
	if !slices.Contains(history.Carried, from) && len(added.Decisions)+len(added.Types)+len(added.Thread) > 0 {
		if _, err := s.appendHistory(func(h *reviewHistory) {
			h.Decisions = append(h.Decisions, added.Decisions...)
			h.Types = append(h.Types, added.Types...)
			h.Thread = append(h.Thread, added.Thread...)
			h.Carried = append(h.Carried, from)
		}); err != nil {
			return err
		}
	}
	dropped := map[string]bool{}
	for next, prior := range pairs {
		if previous[prior].ID != fresh[next].ID {
			dropped[previous[prior].ID] = true
		}
	}
	if len(dropped) == 0 {
		return nil
	}
	defer persist.Advance()
	return writeJSONFile(path, slices.DeleteFunc(slices.Clone(previous), func(f Finding) bool { return dropped[f.ID] }))
}

// storedSet names stored findings by their ids and evidence.
func storedSet(analyzer string, stored []Finding) string {
	parts := make([]string, 0, 2*len(stored))
	for _, f := range stored {
		parts = append(parts, f.ID, f.EvidenceVersion)
	}
	return StableID(analyzer+"-carried", parts...)
}

// pairUp answers, for each index of fresh that has one, the index of the stored finding it is. The closest pairs are
// taken first, and of two as close the one that keeps its id.
func pairUp(previous, fresh []Finding, match func(prior, next Finding) (float64, bool)) map[int]int {
	type candidate struct {
		prior, next int
		apart       float64
		moved       int
	}
	var candidates []candidate
	for n, next := range fresh {
		for p, prior := range previous {
			if apart, ok := match(prior, next); ok {
				moved := 0
				if prior.ID != next.ID {
					moved = 1
				}
				candidates = append(candidates, candidate{p, n, apart, moved})
			}
		}
	}
	slices.SortStableFunc(candidates, func(a, b candidate) int {
		return cmp.Or(cmp.Compare(a.apart, b.apart), cmp.Compare(a.moved, b.moved))
	})
	pairs, claimed := map[int]int{}, map[int]bool{}
	for _, c := range candidates {
		if _, taken := pairs[c.next]; !taken && !claimed[c.prior] {
			pairs[c.next], claimed[c.prior] = c.prior, true
		}
	}
	return pairs
}

// moveReviews is the history entries that give each paired finding in fresh its stored finding's review. Every entry is
// read from history as it was, so ids passing along a chain do not see each other's.
func moveReviews(history reviewHistory, previous, fresh []Finding, pairs map[int]int) reviewHistory {
	decisions, types, threads := latestDecisions(history.Decisions), latestTypes(history.Types), foldThreads(history.Thread)
	paired := map[string]bool{} // the stored ids whose review goes with their finding
	for _, prior := range pairs {
		paired[previous[prior].ID] = true
	}
	var added reviewHistory
	for n, next := range fresh {
		p, ok := pairs[n]
		var prior Finding
		if ok {
			prior = previous[p]
			if prior.ID == next.ID && prior.EvidenceVersion == next.EvidenceVersion {
				continue
			}
		}
		// The history under next's id is another finding's when that finding's review goes elsewhere.
		foreign := paired[next.ID] && prior.ID != next.ID
		if !ok && !foreign {
			continue
		}
		var decision *Decision
		var choice *TypeChoice
		if ok {
			decision, choice = decisions[prior.ID], types[prior.ID]
		}
		switch {
		case decision != nil:
			moved := *decision
			moved.FindingID, moved.EvidenceVersion = next.ID, movedVersion(moved.EvidenceVersion, prior, next)
			added.Decisions = append(added.Decisions, moved)
		case foreign && decisions[next.ID] != nil:
			added.Decisions = append(added.Decisions, Decision{FindingID: next.ID, EvidenceVersion: next.EvidenceVersion, Status: StatusUnreviewed})
		}
		switch {
		case choice != nil:
			moved := *choice
			moved.FindingID, moved.EvidenceVersion = next.ID, movedVersion(moved.EvidenceVersion, prior, next)
			added.Types = append(added.Types, moved)
		case foreign && types[next.ID] != nil:
			added.Types = append(added.Types, TypeChoice{FindingID: next.ID, EvidenceVersion: next.EvidenceVersion})
		}
		if ok && prior.ID == next.ID {
			continue
		}
		if foreign {
			for _, state := range threads[next.ID] {
				if !state.deleted {
					added.Thread = append(added.Thread, ThreadEntry{FindingID: next.ID, Op: ThreadDelete, MessageID: state.message.ID})
				}
			}
		}
		if ok {
			added.Thread = append(added.Thread, movedThread(history.Thread, prior.ID, next.ID, len(threads[next.ID]))...)
		}
	}
	return added
}

// movedVersion is what a choice made against chosen is made against now: next's evidence if it was prior's.
func movedVersion(chosen string, prior, next Finding) string {
	if chosen == prior.EvidenceVersion {
		return next.EvidenceVersion
	}
	return chosen
}

// movedThread is from's thread entries written for to, whose thread already holds held notes: each note takes the next
// free message id there.
func movedThread(history []ThreadEntry, from, to string, held int) []ThreadEntry {
	var moved []ThreadEntry
	ids := map[string]string{}
	for _, entry := range history {
		if entry.FindingID != from {
			continue
		}
		if entry.Op == ThreadAdd {
			held++
			ids[entry.MessageID] = fmt.Sprintf("m%d", held)
		}
		entry.FindingID, entry.MessageID = to, ids[entry.MessageID]
		moved = append(moved, entry)
	}
	return moved
}
