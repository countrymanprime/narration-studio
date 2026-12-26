import { useCallback, useRef } from 'react';
import { apiErrorMessage } from '../../../api/errorMessage';
import { logUi } from '../../../api/uiLog';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { usePort } from '../../../ports/usePort';
import { decideLinked, restoreLinked, type LinkedChange } from '../../../studio/commands/reviewFinding';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import type { Result } from '../../../studio/journal/createJournal';
import { keptLines, suspectedLines, toFlagSave, type SuspectedFlag } from './suspectedLinesModel';
import { plural } from '../../../plural';
import { LEFT_LINES_NOT_ADDED, takeUndone, takeToastOpener } from '../record/takeWords';
import { sayTakeMessage, type TakeChange } from '../record/takeMessage';
import { announcePickupListChanged } from '../../pickups/pickupListChanged';

/**
 * A take that stopped: the paragraphs it read. `quiet`: the narrator is leaving, no toast unless `survivesMoves` is set (Stop and leave: the sentence and its Undo are shown, and the move does not take
 * them away, #3529). `before`: the pickups the same take marked; the take
 * has one message, raised here. `undoTake` and `entry`: the take's history entry when a DAW stopped it; the message's Undo takes the take
 * back in the DAW last.
 */
export type SuspectedTake = {
  paragraphIds: ReadonlySet<string>;
  /** Lines held from before the Booth was left with this take still recording (`leftTakeLines`); added whatever this page read. */
  left?: readonly SuspectedFlag[];
  quiet?: boolean;
  survivesMoves?: number;
  /** As on a pickup session's take: the sentence is raised when the move happens. */
  later?: (raise: () => void) => void;
  before?: TakeChange;
  undoTake?: () => Promise<Result<unknown>>;
  entry?: number;
  /** The chapter's heading, so the message that takes the take back names it (#4777). */
  title?: string;
  /** The take was one the DAW started: the app did not save it, so the toast does not say "Take saved". */
  byDaw?: boolean;
};

const lines = (n: number) => `${plural(n, 'suspected line')} added to Pickups`;

/**
 * Suspected lines become pickups (the research mock's `suspectedFrom` in `stopTake`, ruling BO-1 item 7). When a take stops, each line
 * the live speech check suspects in the paragraphs it read is put on the shared pickup list by accepting its finding: the host lists an
 * accepted finding as a pickup. One the narrator dismissed, or one already accepted, is left as it is, so reading a place
 * again adds it once. The take's message offers Undo, which puts the findings back to unreviewed and so takes them off the list. The lines come
 * from the speech check only; nothing here flags a line by hand.
 */
export function useSuspectedPickups({ chapterId, flags }: { chapterId: string; flags: readonly SuspectedFlag[] }) {
  const teleprompter = usePort('teleprompter');
  const findings = usePort('findings');
  const overlay = useOverlay();
  const journal = useJournalOrOwn();
  const latest = useRef({ chapterId, flags });
  latest.current = { chapterId, flags };

  const takeStopped = useCallback(
    async ({ paragraphIds, left = [], quiet = false, survivesMoves, later, before, undoTake, entry, title, byDaw = false }: SuspectedTake): Promise<number> => {
      const { chapterId: chapter, flags: all } = latest.current;
      // This page's own flag of a place comes first: a second listen may have cleared it since it was held.
      const read = keptLines(suspectedLines([...suspectedLines(all, paragraphIds), ...left]));
      const take = undoTake && entry !== undefined ? { entry, undo: undoTake, title } : undefined;
      // The take's one message: the pickups it marked and the lines added here, whichever it has.
      const sayTake = (change?: TakeChange) => {
        const changes = [before, change].filter((each) => each !== undefined);
        if (changes.length === 0 || (quiet && !survivesMoves)) return;
        const say = () => sayTakeMessage(overlay, journal, { opener: takeToastOpener(byDaw), changes, take, survivesMoves });
        if (quiet && later) later(say);
        else say();
      };
      if (read.length === 0) {
        sayTake();
        return 0;
      }
      let changed: LinkedChange[] = [];
      let journalEntry: number | undefined;
      let refused = '';
      try {
        // The host answers each line with its stored decision, so a dismissed or accepted line is known before anything changes.
        // Held lines can be another chapter's than this page's.
        const chapters = [...new Set(read.map((flag) => (left.length > 0 ? flag.chapterId : chapter)))];
        const stored = [];
        for (const id of chapters) {
          const mine = chapters.length === 1 ? read : read.filter((flag) => flag.chapterId === id);
          stored.push(
            ...(await teleprompter.teleprompterSaveFlags(
              id,
              mine.map((flag) => toFlagSave(flag, false)),
            )),
          );
        }
        const fresh = stored.filter((item) => item.review.status === 'unreviewed');
        if (fresh.length > 0) {
          // The accepted lines are one journal entry, so Ctrl+Z and History take them back with the toast's Undo; the first refusal stops it.
          const done = await journal.act<{ changed: LinkedChange[]; failed?: string }>({
            label: lines(fresh.length),
            touches: ['pickups', ...fresh.map((finding) => `proof/finding/${finding.id}`)],
            run: async () => {
              const result = await decideLinked(findings, fresh, 'accepted', { stopAtRefusal: true });
              announcePickupListChanged();
              if (result.changed.length === 0 && result.failed) return { ok: false, refusal: { code: 'host_refused', reason: result.failed } };
              return { ok: true, value: result };
            },
            undo: async (result) => {
              try {
                await restoreLinked(findings, result.changed);
                return { ok: true, value: result };
              } catch (reason) {
                return { ok: false, refusal: { code: 'host_refused', reason: apiErrorMessage(reason) } };
              } finally {
                announcePickupListChanged();
              }
            },
          });
          if (done.ok) {
            changed = done.value.value.changed;
            refused = done.value.value.failed ?? '';
            journalEntry = done.value.id;
          } else {
            refused = done.refusal.reason;
          }
        }
      } catch (reason) {
        refused = apiErrorMessage(reason);
      }
      // Held lines that did not go on say so in one sentence, which is this step's message (it still carries the take's Undo).
      const lost = left.length > 0 && changed.length === 0 && refused !== '';
      if (lost) logUi('ui.record', `The lines held from a left take were not added to Pickups: ${refused}`);
      else if (refused) overlay.toast(refused, { tone: 'error' });
      const spoken = lost ? read.length : changed.length;
      sayTake(changed.length > 0 && journalEntry !== undefined ? { kind: 'lines', entry: journalEntry, count: changed.length } : undefined);
      if (lost && !(quiet && !survivesMoves)) {
        // Beside the pickups' message, which carries the take's Undo, this one has none.
        const say = () =>
          take && !before
            ? overlay.toastUndo(LEFT_LINES_NOT_ADDED, take.undo, {
                tone: 'error',
                entry: take.entry,
                survivesMoves,
                undone: takeUndone(take.title),
                showUndone: true,
              })
            : overlay.toast(LEFT_LINES_NOT_ADDED, { tone: 'error' });
        if (quiet && later) later(say);
        else say();
      }
      return spoken;
    },
    [teleprompter, findings, overlay, journal],
  );

  return { takeStopped };
}
