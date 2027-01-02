package findings

import (
	"slices"

	"desktop/internal/persist"
)

// CarryReviews moves the narrator's review of a stored finding to the one in fresh that same says is it, for a change in
// how an analyzer writes a finding that changes its id or EvidenceVersion (#5200). The status, fix and note, the chosen
// type and the thread are written to the history under the new id, and a stored finding with another id is dropped so it
// is not listed beside its successor. A decision already made against other evidence stays so: its note is kept and the
// finding is unreviewed. Call it before SaveAnalyzerFindings.
func (s *Store) CarryReviews(analyzer, scope string, fresh []Finding, same func(prior, next Finding) bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	path, err := s.scopePath(analyzer, scope)
	if err != nil {
		return err
	}
	previous, err := s.readScope(path)
	if err != nil {
		return err
	}
	type pair struct{ prior, next Finding }
	var pairs []pair
	claimed := make([]bool, len(previous))
	for _, next := range fresh {
		for i, prior := range previous {
			if !claimed[i] && same(prior, next) {
				claimed[i] = true
				pairs = append(pairs, pair{prior, next})
				break
			}
		}
	}
	if len(pairs) == 0 {
		return nil
	}
	history, err := s.readHistory()
	if err != nil {
		return err
	}
	decisions, types := latestDecisions(history.Decisions), latestTypes(history.Types)
	var added reviewHistory
	dropped := map[string]bool{}
	for _, p := range pairs {
		// A history written for one of the new ids is the narrator's newer answer, never to be written over.
		answered := p.prior.ID != p.next.ID && (decisions[p.next.ID] != nil || types[p.next.ID] != nil)
		if p.prior.ID != p.next.ID {
			dropped[p.prior.ID] = true
		}
		if answered {
			continue
		}
		// version is what a choice made against the prior's evidence is now made against.
		version := func(chosen string) string {
			if chosen == p.prior.EvidenceVersion {
				return p.next.EvidenceVersion
			}
			return chosen
		}
		if d := decisions[p.prior.ID]; d != nil {
			moved := *d
			moved.FindingID, moved.EvidenceVersion = p.next.ID, version(d.EvidenceVersion)
			added.Decisions = append(added.Decisions, moved)
		}
		if c := types[p.prior.ID]; c != nil {
			moved := *c
			moved.FindingID, moved.EvidenceVersion = p.next.ID, version(c.EvidenceVersion)
			added.Types = append(added.Types, moved)
		}
		if p.prior.ID == p.next.ID {
			continue
		}
		for _, entry := range history.Thread {
			if entry.FindingID == p.prior.ID {
				entry.FindingID = p.next.ID
				added.Thread = append(added.Thread, entry)
			}
		}
	}
	if len(added.Decisions)+len(added.Types)+len(added.Thread) > 0 {
		if _, err := s.appendHistory(func(h *reviewHistory) {
			h.Decisions = append(h.Decisions, added.Decisions...)
			h.Types = append(h.Types, added.Types...)
			h.Thread = append(h.Thread, added.Thread...)
		}); err != nil {
			return err
		}
	}
	if len(dropped) == 0 {
		return nil
	}
	defer persist.Advance()
	return writeJSONFile(path, slices.DeleteFunc(slices.Clone(previous), func(f Finding) bool { return dropped[f.ID] }))
}
