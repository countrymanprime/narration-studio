import type { Journal, Result } from '../../../studio/journal/createJournal';

/**
 * The Undo of a toast for what a take left behind: first the newer journal entry `left` (the journal refuses a DAW take under a newer change,
 * #3545), then the take. `left` may already be gone (Ctrl+Z, History): then only the take is left to remove. `reopened` says what `left` took
 * back, for the refusal of a take that then stays.
 */
export async function undoWithTake(
  journal: Journal,
  left: number,
  undoTake: (() => Promise<Result<unknown>>) | undefined,
  reopened: string,
): Promise<Result<unknown>> {
  if (!undoTake) return journal.undo(left);
  if (journal.has(left)) {
    const undone = await journal.undo(left);
    if (!undone.ok) return undone;
  }
  const take = await undoTake();
  if (take.ok) return take;
  const { code, reason } = take.refusal;
  // An undo the DAW did not confirm may still land, so nothing is said of the take beyond the journal's own sentence.
  const kept = code === 'daw-unconfirmed' ? '.' : ', but the take was not removed.';
  return { ok: false, refusal: { code, reason: `${reopened}${kept} ${reason}` } };
}
