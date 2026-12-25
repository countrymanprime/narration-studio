// Which fix a note asks for. It lives under studio/ because the decision commands read it too, and they may not import components.
import type { Finding } from '../types';

export type FixKind = 'pickup' | 'edit';

// The categories fixed in the edit rather than re-recorded: mock 04's REPEAT ("Edit · cut"), PACING ("Edit · tighten"),
// MOUTH and PLOSIVE ("Edit · de-click"), and the audio and delivery checks, which a narrator fixes in REAPER or at
// mastering. Everything else, and any category a newer host adds, is a pickup, the safer fix.
const EDIT_CATEGORIES: ReadonlySet<string> = new Set([
  'duplicate_read',
  'take_comparison',
  'pacing',
  'audio_quality',
  'silence_cleanup',
  'level_consistency',
  'delivery_qc',
]);

/** Whether a note asks for a pickup or an edit: as the narrator decided it, else by its kind (extra words heard, Transcript Compare's EXTRA, are cut in the edit). */
export function fixKindOf(finding: Finding): FixKind {
  if (finding.review.fix) return finding.review.fix;
  if (finding.evidence?.kind === 'EXTRA') return 'edit';
  return EDIT_CATEGORIES.has(finding.category) ? 'edit' : 'pickup';
}
