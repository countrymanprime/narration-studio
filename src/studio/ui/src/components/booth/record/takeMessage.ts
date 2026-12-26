import { UNDO_ANSWER_TOPIC, type OverlayService } from '../../../overlay/overlayService';
import { plural } from '../../../plural';
import type { Journal, Result } from '../../../studio/journal/createJournal';
import { RECORDED_STALE_TOPIC, takeUndone } from './takeWords';

/** One journal entry a stopped take left behind: the pickups it marked recorded, or the suspected lines it added to Pickups. */
export type TakeChange = { kind: 'pickups' | 'lines'; entry: number; count: number };

/** A take's messages share one topic: one at a time, the newest (#4455). */
export const TAKE_MESSAGE_TOPIC = 'booth-take-message';

const added = ({ kind, count }: TakeChange) =>
  kind === 'pickups' ? `${plural(count, 'pickup')} marked recorded` : `${plural(count, 'suspected line')} added to Pickups`;
const back = ({ kind, count }: TakeChange) =>
  kind === 'pickups' ? `${plural(count, 'pickup')} ${count === 1 ? 'is' : 'are'} open again` : `${plural(count, 'suspected line')} removed from Pickups`;
/** All that was taken back, as one sentence. */
const allBack = (changes: readonly TakeChange[]) =>
  `${changes
    .map((change, i) =>
      i > 0 && change.kind === 'lines' ? `${plural(change.count, 'suspected line')} ${change.count === 1 ? 'was' : 'were'} removed from Pickups` : back(change),
    )
    .join(' and ')}.`;

/**
 * The one message for a stopped take that left changes behind, with one Undo for all of it, newest first (the journal refuses a change
 * under a newer one, #3545): each change, then the take. Each entry also says what is left once Ctrl+Z or History takes it back alone.
 */
export function sayTakeMessage(
  overlay: Pick<OverlayService, 'toast' | 'toastUndo' | 'undoSays'>,
  journal: Pick<Journal, 'has' | 'undo'>,
  {
    opener,
    changes,
    take,
    survivesMoves,
  }: {
    opener: string;
    /** Oldest first. */
    changes: readonly TakeChange[];
    /** The take's history entry, when a DAW stopped it. */
    take?: { entry: number; undo: () => Promise<Result<unknown>>; title?: string };
    survivesMoves?: number;
  },
): void {
  const newest = changes[changes.length - 1];
  if (!newest) return;
  const topic = TAKE_MESSAGE_TOPIC;
  const undoAll = async (): Promise<Result<unknown>> => {
    // An entry may already be gone (Ctrl+Z, History).
    for (const change of [...changes].reverse()) {
      if (!journal.has(change.entry)) continue;
      const undone = await journal.undo(change.entry, { join: true });
      if (!undone.ok) return undone;
    }
    if (!take) return { ok: true, value: null };
    const undone = await take.undo();
    if (undone.ok) return undone;
    // What still needs doing first: the journal's own sentence, whole, then what was taken back.
    return { ok: false, refusal: { code: undone.refusal.code, reason: `${undone.refusal.reason} ${allBack(changes)}` } };
  };
  overlay.toastUndo([opener, ...changes.map(added)].join(' · '), undoAll, {
    entry: newest.entry,
    topic,
    survivesMoves,
    clears: [RECORDED_STALE_TOPIC],
    undone: take ? `${takeUndone(take.title)} ${allBack(changes)}` : allBack(changes),
    showUndone: true,
  });
  // What an undo by key or History leaves standing is its answer, so it takes the one place for those (#4694).
  for (const change of changes) {
    overlay.undoSays(change.entry, () => {
      const text = `${back(change)}. The take is kept.`;
      if (change.kind === 'pickups' && take)
        overlay.toastUndo(text, take.undo, {
          entry: take.entry,
          label: 'Remove the take',
          topic: UNDO_ANSWER_TOPIC,
          clears: [RECORDED_STALE_TOPIC],
          undone: takeUndone(take.title),
          showUndone: true,
        });
      else overlay.toast(text, { topic: UNDO_ANSWER_TOPIC });
    });
  }
  if (take) overlay.undoSays(take.entry, () => overlay.toast(takeUndone(take.title), { topic: UNDO_ANSWER_TOPIC }));
}
