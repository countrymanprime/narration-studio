package pickuplist

import (
	"testing"

	"desktop/internal/findings"
)

// #4445: the fix the narrator pressed wins over the note's kind, and a decision with none reads by its kind.
func TestFixKindFollowsTheChosenFix(t *testing.T) {
	misread := findings.Finding{Category: findings.CategoryTranscriptDiscrepancy}
	extra := findings.Finding{Category: findings.CategoryTranscriptDiscrepancy, Evidence: map[string]any{"kind": "EXTRA"}}
	for _, tc := range []struct {
		finding findings.Finding
		chosen  findings.Fix
		want    FixKindValue
	}{
		{misread, "", FixPickup}, {misread, findings.FixEdit, FixEdit}, {misread, findings.FixPickup, FixPickup},
		{extra, "", FixEdit}, {extra, findings.FixPickup, FixPickup}, {extra, findings.FixEdit, FixEdit},
	} {
		tc.finding.Review.Fix = tc.chosen
		if got := FixKind(tc.finding); got != tc.want {
			t.Errorf("FixKind(%v chosen %q) = %q, want %q", tc.finding.Evidence, tc.chosen, got, tc.want)
		}
	}
}
