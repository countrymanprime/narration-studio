import type { Journal, Result } from '../../../studio/journal/createJournal';

type Later = { id: number; reopened: string };
// One take can journal two entries, the pickup marks and then the suspected lines: the second is kept here against the first, whose toast takes both back.
const laterEntries = new WeakMap<Journal, Map<number, Later>>();

export function linkTakeEntry(journal: Journal, first: number, later: Later): void {
  const links = laterEntries.get(journal) ?? new Map<number, Later>();
  laterEntries.set(journal, links.set(first, later));
}

/**
 * The Undo of a toast for what a take left behind, newest first (the journal refuses a change under a newer one, #3545): a linked later
 * entry, then `left`, then the take. An entry may already be gone (Ctrl+Z, History). `reopened` says what `left` took back, for the
 * refusal of a take that then stays.
 */
export async function undoWithTake(
  journal: Journal,
  left: number,
  undoTake: (() => Promise<Result<unknown>>) | undefined,
  reopened: string,
): Promise<Result<unknown>> {
  const later = laterEntries.get(journal)?.get(left);
  const back = [`${reopened}.`];
  if (later && journal.has(later.id)) {
    const undone = await journal.undo(later.id, { join: true });
    if (!undone.ok) return undone;
    back.push(`${later.reopened}.`);
  }
  if (!undoTake) return journal.undo(left, { join: true });
  if (journal.has(left)) {
    const undone = await journal.undo(left, { join: true });
    if (!undone.ok) return undone;
  }
  const take = await undoTake();
  if (take.ok) return take;
  // What still needs doing first: the journal's own sentence, whole, then what was taken back.
  return { ok: false, refusal: { code: take.refusal.code, reason: `${take.refusal.reason} ${back.join(' ')}` } };
}
