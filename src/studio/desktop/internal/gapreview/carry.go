package gapreview

import (
	"math"
	"slices"

	"desktop/internal/compare"
	"desktop/internal/coverage"
)

// carry answers a chapter's current gaps with what the narrator said about the same gaps in a check an earlier version
// of the recording check made (#5200): an update makes every chapter be checked again, and a new check's gaps otherwise
// start unanswered. It must run before retention removes the superseded result, so Record calls it as a check ends.
func (s *Service) carry(chapterID string) error {
	if s.config.Previous == nil {
		return nil
	}
	unlock := lockFile(File(s.config.Project))
	defer unlock()
	file, err := s.read()
	if err != nil {
		return err
	}
	// Only the newest check the narrator answered is carried: answers are appended as they are given, so it is the last
	// entry's. Once carried, that is a check made by this version, and nothing older comes back.
	last := ""
	for _, review := range file.Reviews {
		if review.ChapterID == chapterID {
			last = review.EvidenceKey
		}
	}
	if last == "" {
		return nil
	}
	gaps, outdated := s.config.Previous(last)
	if !outdated {
		return nil
	}
	current, err := s.config.Current(chapterID)
	if err != nil {
		return nil // Record reads it again and says what is wrong
	}
	claimed := map[string]bool{}
	added := []entry{}
	for _, review := range file.Reviews {
		if review.ChapterID != chapterID || review.EvidenceKey != last || last == current.EvidenceKey {
			continue
		}
		old := slices.IndexFunc(gaps, func(g coverage.GapLine) bool { return g.ID == review.GapID })
		if old < 0 {
			continue
		}
		for _, gap := range current.Gaps {
			if claimed[gap.ID] || !sameGap(gaps[old], gap) {
				continue
			}
			claimed[gap.ID] = true
			if file.find(chapterID, current.EvidenceKey, gap.ID) == nil {
				added = append(added, entry{ChapterID: chapterID, EvidenceKey: current.EvidenceKey, GapID: gap.ID, Decision: review.Decision, At: review.At})
			}
			break
		}
	}
	if len(added) == 0 {
		return nil
	}
	file.Reviews = append(file.Reviews, added...)
	return s.write(file)
}

// sameGap reports whether two checks found one gap: the same kind in the same paragraph, the same words without their
// quote marks, and the same place in the audio where there is one.
func sameGap(old, now coverage.GapLine) bool {
	words := func(g coverage.GapLine) []string {
		text := ""
		if g.Text != nil {
			text = *g.Text
		}
		return slices.Concat(compare.CanonicalTokens(g.FirstWord), compare.CanonicalTokens(g.LastWord), compare.CanonicalTokens(text))
	}
	if old.Kind != now.Kind || !slices.Equal(old.ParagraphIDs, now.ParagraphIDs) || !slices.Equal(words(old), words(now)) {
		return false
	}
	if old.Position == nil || now.Position == nil {
		return old.Position == nil && now.Position == nil
	}
	return old.Position.ItemGUID == now.Position.ItemGUID && math.Abs(old.Position.SourceTime-now.Position.SourceTime) <= sameAudio
}
