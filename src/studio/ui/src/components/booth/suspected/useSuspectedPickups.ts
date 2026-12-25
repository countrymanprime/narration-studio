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
import { LEFT_LINES_NOT_ADDED, TAKE_UNDONE, takeToastOpener } from '../record/takeWords';
import { linkTakeEntry, undoWithTake } from '../record/undoWithTake';
import { announcePickupListChanged } from '../../pickups/pickupListChanged';

/**
 * A take that stopped: the paragraphs it read. `quiet`: the narrator is leaving, no toast unless `survivesMoves` is set (Stop and leave: the sentence and its Undo are shown, and the move does not take
 * them away, #3529). `saidSaved`: another toast already said the take is
 * saved. `undoTake` and `entry`: the take's history entry when a DAW stopped it and this toast is the one that says so; its Undo takes the take
 * back in the DAW after the lines.
 */
export type SuspectedTake = {
  paragraphIds: ReadonlySet<string>;
  /** Lines held from before the Booth was left with this take still recording (`leftTakeLines`); added whatever this page read. */
  left?: readonly SuspectedFlag[];
  quiet?: boolean;
  survivesMoves?: number;
  /** As on a pickup session's take: the sentence is raised when the move happens. */
  later?: (raise: () => void) => void;
  saidSaved?: boolean;
  undoTake?: () => Promise<Result<unknown>>;
  entry?: number;
  /** The take was one the DAW started: the app did not save it, so the toast does not say "Take saved". */
  byDaw?: boolean;
};

const lines = (n: number) => `${plural(n, 'suspected line')} added to Pickups`;

/**
 * Suspected lines become pickups (the research mock's `suspectedFrom` in `stopTake`, ruling BO-1 item 7). When a take stops, each line
 * the live speech check suspects in the paragraphs it read is put on the shared pickup list by accepting its finding: the host lists an
 * accepted finding as a pickup. One the narrator dismissed, or one already accepted, is left as it is, so reading a place
 * again adds it once. The toast offers Undo, which puts the findings back to unreviewed and so takes them off the list. The lines come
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
    async ({
      paragraphIds,
      left = [],
      quiet = false,
      survivesMoves,
      later,
      saidSaved = false,
      undoTake,
      entry,
      byDaw = false,
    }: SuspectedTake): Promise<number> => {
      const { chapterId: chapter, flags: all } = latest.current;
      // This page's own flag of a place comes first: a second listen may have cleared it since it was held.
      const read = keptLines(suspectedLines([...suspectedLines(all, paragraphIds), ...left]));
      if (read.length === 0) return 0;
      // The pickup marks this same take has just journalled, when it marked any.
      const marks = saidSaved ? journal.newest()?.id : undefined;
      let changed: LinkedChange[] = [];
      let journalEntry = -1;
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
      if (spoken === 0 || (quiet && !survivesMoves)) return spoken;
      const withTake = saidSaved ? undefined : undoTake;
      if (lost) {
        const say = () =>
          withTake && entry !== undefined
            ? overlay.toastUndo(LEFT_LINES_NOT_ADDED, withTake, { tone: 'error', entry, survivesMoves, undone: TAKE_UNDONE, showUndone: true })
            : overlay.toast(LEFT_LINES_NOT_ADDED, { tone: 'error' });
        if (quiet && later) later(say);
        else say();
        return spoken;
      }
      const text = saidSaved ? lines(changed.length) : `${takeToastOpener(byDaw)} · ${lines(changed.length)}`;
      const reopened = `${plural(changed.length, 'suspected line')} removed from Pickups`;
      if (marks !== undefined) linkTakeEntry(journal, marks, { id: journalEntry, reopened });
      const say = () =>
        overlay.toastUndo(text, () => undoWithTake(journal, journalEntry, withTake, reopened), {
          entry: withTake && entry !== undefined ? entry : journalEntry,
          survivesMoves,
          undone: withTake ? `${TAKE_UNDONE} ${reopened}.` : `${reopened}.`,
          showUndone: true,
        });
      if (quiet && later) later(say);
      else say();
      return spoken;
    },
    [teleprompter, findings, overlay, journal],
  );

  return { takeStopped };
}
