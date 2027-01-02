import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PickupItem, PickupList } from '../../../api/contracts/pickups';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useCommand } from '../../../input/useCommand';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { HELD_TOPIC } from '../record/useRecordControl';
import type { TakeChange } from '../record/takeMessage';
import { announcePickupListChanged, onPickupListChanged } from '../../pickups/pickupListChanged';
import { usePort } from '../../../ports/usePort';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import type { Result } from '../../../studio/journal/createJournal';
import type { BoothUnit } from '../reading/boothUnits';
import { nextLine, openCount, pickupBars, ranOver, sessionLines } from './pickupBars';
import { plural } from '../../../plural';
import { useToldRead } from '../../storybible/useToldRead';
import { useHeldInTake } from '../page/useHeldInTake';
import type { NotRead } from '../page/useBoothStoryBible';
import { useBoothReadAgain, type BoothReadAgain } from '../useBoothReadAgain';

export type PickupSessionOptions = {
  /** The pickups the narrator opened the Booth on, in order. Empty: no session, and nothing here draws or listens. */
  ids: readonly string[];
  /** The chapter on the page, and its sentences. */
  chapterId: string;
  units: readonly BoothUnit[];
  recording: boolean;
  /** A take runs or is starting: a list that was not read before it is drawn once it ends. */
  taking?: boolean;
  /** A take starts, runs or is being told: no new failed read is said until that is over. */
  hush?: boolean;
  /** The paragraph the reading is on. */
  reading: string | undefined;
  /** The reading first came on a line without a jump: the line, for the page to keep across chapters as it keeps a jump's. */
  onReached?: (id: string) => void;
  /** Takes the page to a line: its chapter (when another) and its place in the text. */
  onJump: (line: PickupItem) => void;
  /** True (having said why) while the reading may not move, a press being under way: nothing changes, the pickup card included. */
  blocked?: () => boolean;
  /** The line the session was on before the page changed chapter under it; left out: the first line. */
  initialAt?: string | null;
  /** Why a jump is refused while a take records (a take the DAW started is stopped there); absent, "Not while recording. Stop the take first.". */
  whileRecording?: string;
};

/**
 * Where a take began and stopped, as indices into the chapter's sentences. `quiet`: leaving the Booth, no error toast and, unless `survivesMoves` is set, no toast and no Undo.
 * `survivesMoves`: the stop is the narrator's Stop and leave, so the sentence that says the take is saved is still shown, with its Undo, and the move does not take it away (#3529). `undoTake` and
 * `entry`: the take's history entry, when a DAW stopped it; the toast's Undo takes the marks back and then the take in the DAW.
 */
export type StoppedTake = {
  began: number;
  stopped: number;
  quiet?: boolean;
  survivesMoves?: number;
  /** Stop and leave: the sentence is raised when the move happens (the page calls `raise` then), not here, so the passage map's run being written first does not use up its few seconds. */
  later?: (raise: () => void) => void;
  undoTake?: () => Promise<Result<unknown>>;
  entry?: number;
  /** The chapter's heading, so the message that takes the take back names it (#4777). */
  title?: string;
  /** The take was one the DAW started: the app did not save it, so the toast does not say "Take saved". */
  byDaw?: boolean;
};

export type PickupSessionModel = {
  active: boolean;
  lines: readonly PickupItem[];
  /** Why `lines` is empty without that meaning there are none left. */
  notRead?: NotRead;
  /** The list's part of the page's Retry. */
  again: BoothReadAgain;
  open: number;
  /** The line the reading is on, or null outside a session. */
  at: string | null;
  /** `BoothText`'s `pickupLines`: the bars in this chapter's text. */
  bars: ReadonlyArray<{ paragraphId: string; done: boolean }>;
  jump: (id: string) => void;
  step: (direction: 1 | -1) => void;
  /** The page has put the reading on this line itself, as it does on opening: the session is on it, whatever line the reading was on before. */
  startOn: (id: string) => void;
  /** Takes an automatic line (from the speech check) off the list; the host keeps it off. */
  dismiss: (id: string) => Promise<void>;
  /** Marks the lines the take read over as recorded, and says so with an Undo unless `quiet`. Answers how many. */
  /** Marks the lines the take ran over; answers the change it journalled, which the take's one message names (`sayTakeMessage`). */
  takeStopped: (take: StoppedTake) => Promise<TakeChange | undefined>;
};

/**
 * A pickup session in the Booth (the research mock's `jumpPick`, `nextPick` and the pickup branch of `stopTake`). The list is the
 * host's: reading it on open is what reconciles the Booth with the DAW's markers, and marking a line done goes through the
 * host to its marker, a refusal being the answer. `N` and `Shift+N` are registered only while a session runs.
 */
export function usePickupSession(options: PickupSessionOptions): PickupSessionModel {
  const { ids, chapterId, units, recording, onJump, blocked, initialAt = null, whileRecording } = options;
  const { taking = recording, hush = taking, reading, onReached } = options;
  const pickups = usePort('pickups');
  const overlay = useOverlay();
  const journal = useJournalOrOwn();
  const active = ids.length > 0;
  const key = ids.join('\n');
  const [list, setList] = useState<readonly PickupItem[]>();
  const [picked, setPicked] = useState<string | null>(initialAt);

  const {
    read,
    changed,
    again: listRead,
  } = useToldRead({
    what: 'The pickups',
    of: key,
    ask: () => pickups.pickupsList(),
    show: (answer) => setList(answer.pickups),
  });
  const again = useBoothReadAgain(listRead.unread, listRead.run, { name: 'the pickups', why: listRead.failure?.why, hush });

  // Opening the Booth on a session reads the list again, so a pickup done in the DAW is done here and a reopened one is open here. An Undo can come
  // from the toast of a session already left ("Stop and open"): this one reads the list again when it changes.
  useEffect(() => {
    if (!active) return undefined;
    void read();
    return onPickupListChanged(() => void read());
  }, [active, key, pickups, read]);

  // Held only while there was none: a line dismissed during a take still goes at once.
  const unreadInTake = useHeldInTake(taking, list === undefined);
  const drawn = unreadInTake ? undefined : list;
  const lines = useMemo(() => (active ? sessionLines(drawn ?? [], ids) : []), [active, drawn, ids]);
  const failed = useHeldInTake(taking, listRead.unread);
  const notRead: NotRead = !active || drawn ? undefined : failed ? 'failed' : 'reading';
  const at = active ? (lines.find((item) => item.id === picked)?.id ?? lines[0]?.id ?? null) : null;
  const bars = useMemo(() => pickupBars(lines, chapterId), [lines, chapterId]);

  // What a stopped take marks: a list read while it ran counts, drawn or not.
  const sessionList = useMemo(() => (active ? sessionLines(list ?? [], ids) : []), [active, list, ids]);
  const known = useRef(sessionList);
  known.current = sessionList;
  // Until a jump, the session is on the line the reading first comes on; before that it is on none, and the first line is only marked.
  const reached = picked === null && reading ? sessionList.find((item) => item.chapterId === chapterId && item.paragraphId === reading)?.id : undefined;
  // The line reached is where the session is at once, so N goes on from it; the effect below keeps it, one step after the list is drawn.
  const latest = useRef({ lines, at, picked, units, chapterId, recording, onJump, onReached, blocked, whileRecording });
  latest.current = { lines, at: reached ?? at, picked: picked ?? reached ?? null, units, chapterId, recording, onJump, onReached, blocked, whileRecording };
  useEffect(() => {
    // A jump made in that step has moved on: it is not written over.
    if (!reached || latest.current.picked !== reached) return;
    setPicked(reached);
    latest.current.onReached?.(reached);
  }, [reached]);

  // A mark or a dismissal answers with the whole list, so it is as good as a read of it.
  const take = useCallback(
    (answer: PickupList) => {
      changed(true);
      setList(answer.pickups);
    },
    [changed],
  );

  const jumpTo = useCallback(
    (line: PickupItem | undefined) => {
      const now = latest.current;
      if (!line) return;
      if (now.recording) {
        overlay.toast(now.whileRecording ?? NOT_WHILE_RECORDING, { topic: HELD_TOPIC });
        return;
      }
      if (now.blocked?.()) return;
      // Written here too, for a press that comes before the next draw.
      now.picked = now.at = line.id;
      setPicked(line.id);
      now.onJump(line);
    },
    [overlay],
  );

  const jump = useCallback((id: string) => jumpTo(latest.current.lines.find((item) => item.id === id)), [jumpTo]);
  // With the reading on no line yet, Next goes to the marked one and Previous to the last. A line with no place in the text cannot be gone to, so it counts as reached.
  const step = useCallback(
    (direction: 1 | -1) => {
      const { lines: all, at: marked, picked: on, chapterId: here } = latest.current;
      const first = all.find((item) => item.id === marked);
      const none = on === null && !!first && (first.chapterId !== here || first.paragraphId !== null);
      jumpTo(nextLine(all, none ? null : marked, direction));
    },
    [jumpTo],
  );
  useCommand('booth.pickup.next', () => step(1), active);
  useCommand('booth.pickup.prev', () => step(-1), active);

  /** Marks each id done or open through the host, one at a time; the first refusal stops it and is answered. */
  const setDone = useCallback(
    async (targets: readonly string[], done: boolean): Promise<string | null> => {
      try {
        for (const id of targets) take(await pickups.pickupsSetDone(id, done));
        return null;
      } catch (reason) {
        return apiErrorMessage(reason);
      } finally {
        // The rail counts the list, and an Undo may be pressed on any page.
        announcePickupListChanged();
      }
    },
    [pickups, take],
  );

  const takeStopped = useCallback(
    async ({ began, stopped, quiet = false }: StoppedTake): Promise<TakeChange | undefined> => {
      const now = latest.current;
      const targets = ranOver(known.current, now.chapterId, now.units, began, stopped);
      if (targets.length === 0) return undefined;
      // The marks are one journal entry, so Ctrl+Z and History take them back as the toast's Undo does.
      const marked = await journal.act<null>({
        label: `${plural(targets.length, 'pickup')} marked recorded`,
        touches: ['pickups'],
        run: async () => {
          const refused = await setDone(targets, true);
          return refused ? { ok: false, refusal: { code: 'host_refused', reason: refused } } : { ok: true, value: null };
        },
        undo: async () => {
          const failed = await setDone(targets, false);
          return failed ? { ok: false, refusal: { code: 'host_refused', reason: failed } } : { ok: true, value: null };
        },
      });
      if (!marked.ok) {
        if (!quiet) overlay.toast(marked.refusal.reason, { tone: 'error' });
        return undefined;
      }
      return { kind: 'pickups', entry: marked.value.id, count: targets.length };
    },
    [overlay, setDone, journal],
  );

  const dismiss = useCallback(
    async (id: string) => {
      try {
        take(await pickups.pickupsRemove(id));
        overlay.toast('Dismissed.');
      } catch (reason) {
        overlay.toast(apiErrorMessage(reason), { tone: 'error' });
      }
    },
    [pickups, overlay, take],
  );

  return { active, lines, notRead, again, open: openCount(lines), at, bars, jump, step, startOn: setPicked, dismiss, takeStopped };
}
