// Proof's resolution vocabulary (D85 #7 on #509: the approved mocks win, so mock 04's Pickup / Edit / Waived). The
// stored decision is still the finding's own review status (docs/architecture/findings-contract.md): accepted, dismissed,
// deferred or unreviewed. Only the words change. An accepted note reads Pickup or Edit by what it asks for, a
// re-record or a fix in the edit: the one the narrator pressed (`review.fix`, #4445), else what the note itself
// suggests (its category, or Transcript Compare's evidence kind). docs/guides/using-the-app/proof.md#a-note-and-your-decision records the mapping.
import { fixKindOf, type FixKind } from '../../studio/fixKind';
import type { Finding, FindingReviewStatus } from '../../types';
import type { FlagKind } from './flags';

export { fixKindOf, type FixKind };

/** The same question for a chapter-view flag: extra words and cleanup candidates are edits, the rest are pickups. */
export const flagFixKind = (kind: FlagKind): FixKind => (kind === 'extra' || kind === 'cleanup' ? 'edit' : 'pickup');

export function decisionLabel(status: FindingReviewStatus, fix: FixKind): string {
  switch (status) {
    case 'accepted':
      return fix === 'edit' ? 'Fix in edit' : 'Pickup';
    case 'dismissed':
      return 'Fine as read';
    case 'deferred':
      return 'Defer';
    default:
      return 'Reopen';
  }
}

export function savedMessage(status: FindingReviewStatus, fix: FixKind): string {
  switch (status) {
    case 'accepted':
      return fix === 'edit' ? 'Saved: fix in edit.' : 'Saved: needs a pickup.';
    case 'dismissed':
      return 'Saved: fine as read.';
    case 'deferred':
      return 'Saved: deferred.';
    default:
      return 'Put back in the queue.';
  }
}

export type ResolutionCounts = { pickup: number; edit: number; waived: number; toReview: number; deferred: number };

/** The notes header's chips (mock 04: "6 need pickup", "5 fix in edit", "3 waived"), counted from the notes themselves. */
export function resolutionCounts(findings: readonly Finding[]): ResolutionCounts {
  const counts: ResolutionCounts = { pickup: 0, edit: 0, waived: 0, toReview: 0, deferred: 0 };
  for (const finding of findings) {
    const status = finding.review.status;
    if (status === 'accepted') counts[fixKindOf(finding)] += 1;
    else if (status === 'dismissed') counts.waived += 1;
    else if (status === 'deferred') counts.deferred += 1;
    else counts.toReview += 1;
  }
  return counts;
}
