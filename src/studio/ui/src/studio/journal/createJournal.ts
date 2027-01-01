// The command journal. Every change a page makes goes through `act`, which runs a command and, when the host
// accepts it, records one entry: the label, the read-model keys it touched and how to take it back. `undo(id)` runs the
// entry's inverse unless a refusal rule applies, and shows the host's own sentence when the host refuses. Entries live in
// memory, the newest 40, and `clear()` empties them for a project switch. Redo is not built (rule 8).
//
// The journal never imports the store, the overlay or the DAW port: the DAW's name and its last-action check are injected, and
// an inverse is a closure the caller passes. The store composition (SNS-7) wires it to the project switch and the toasts.

import { createLeaveGuard, type LeaveGuardStore } from './leaveGuard';

/** Structural on purpose: the shared `Refusal` schema belongs to the contract kit, and the compositions unify the two. */
type Refusal = { code: string; reason: string };

/** Whether the project a change began in is still the open one; it waits, where needed, until the app has heard which project that is. */
export type StillOpen = () => boolean | Promise<boolean>;

export type Result<R> = { ok: true; value: R } | { ok: false; refusal: Refusal };

export type Command<R> = {
  /** The sentence the history list and the refusals show ("Added a bookmark"). */
  label: string;
  /** The fuller sentence, when `label` had to leave some of it out: the history row shows it in place of `label`. */
  detail?: string;
  /** Read-model keys the change touches, as `domain/id` or a whole `domain` (docs/architecture/ui-state-and-journal.md#the-journal-and-undo). */
  touches: string[];
  /** The change is made in the DAW too (rule 4). */
  daw?: boolean;
  /**
   * What the DAW's own undo history holds for this change, from what `run` returned: the kind of change and how many undo points it made. With it
   * the journal can ask the DAW whether the change is still its last action; without it the DAW cannot say and a DAW entry is refused (rule 4).
   */
  dawAction?(result: R): DawAction | undefined;
  /**
   * Answers true once the DAW half of the inverse is done and only the app's own records are left: a retried Undo then asks the DAW nothing,
   * since its last action is no longer this change.
   */
  dawSettled?(): boolean;
  /**
   * A command that writes a record, or asks the DAW again, after awaiting the DAW asks `stillOpen` first and answers `PROJECT_CHANGED` when it
   * says no (#4069).
   */
  run(stillOpen?: StillOpen): Promise<Result<R>>;
  /**
   * The inverse host command, given what `run` returned. It may answer a value the caller needs, such as a replacement id. It asks `stillOpen`
   * as `run` does.
   */
  undo?(result: R, stillOpen?: StillOpen): Promise<Result<unknown>>;
  /** What the app says it is doing when `run` takes a while (a slow link to the DAW), such as `Adding the effect`. */
  waiting?: string;
  /** Exactly what `run` sends (ids, ranges, settings): a second act with the same one, while the first runs, joins it, so the change is
   *  made once. A command with none never joins: a label alone does not tell two changes apart. */
  same?: string;
  /** Why a command with no `undo` has none (rule 7); a default sentence is used when it is left out. */
  notUndoableReason?: string;
};

/** The change a DAW entry made, as the DAW's undo history knows it: a kind the DAW port names and the undo points it left. */
export type DawAction = { kind: string; steps: number };

/** What the DAW says about the head of its own undo history: whether it is this action (`undefined` for an entry that named none), another, or cannot be told. */
export type DawLastAction = (action: DawAction | undefined) => Promise<'this' | 'other' | 'unknown'>;

export type JournalOptions = {
  /** The DAW's name as the narrator knows it, read when a sentence is built. */
  dawName: () => string;
  dawLastAction: DawLastAction;
  /** Called when an Undo of a DAW change has run for longer than `DAW_NOTICE_MS`; returns what takes the message down once it has finished. */
  onDawWait?: (label: string, id: number) => () => void;
  /** Called when a command with `waiting` has run for longer than `DAW_NOTICE_MS`; returns what takes the message down once it answers. */
  onActWait?: (doing: string) => () => void;
  /** Called as an Undo begins, before anything is asked. */
  onUndoStart?: (id: number) => void;
  /** Called as a change begins; what it returns says later whether the same project is still open. */
  projectMark?: () => StillOpen;
};

/** One history row. `refusal` is the sentence Undo would give right now, or null when Undo would go ahead. */
type HistoryRow = {
  id: number;
  label: string;
  detail?: string;
  /** When the change was made, in milliseconds since the epoch. */
  at: number;
  daw: boolean;
  touches: readonly string[];
  undoable: boolean;
  refusal: string | null;
  /** Its Undo is running. */
  running: boolean;
  /** The app can never undo it (its undo was not confirmed, or such a one was removed): the row can only be removed (`forget`). */
  removable: boolean;
};

export type Journal = LeaveGuardStore & {
  /** A `StillOpen` for now, for a command run outside `act`. */
  mark(): StillOpen;
  /** Runs the command; a refusal is returned unchanged and journals nothing. Neither does one that finished after another project opened. */
  act<R>(command: Command<R>): Promise<Result<{ id: number; value: R }>>;
  /** `join`: a press that goes on to more work waits for an Undo of this entry already running, as a second press on a DAW change does (#3545). */
  undo(id: number, options?: { join?: boolean }): Promise<Result<unknown>>;
  undoLast(): Promise<Result<unknown>>;
  /** The change `undoLast` would take back now. Read without asking the DAW, so a key press can name it at once. */
  newest(): { id: number; label: string } | null;
  /** Newest first. Async because a DAW entry's refusal depends on what the DAW reports. */
  entries(): Promise<HistoryRow[]>;
  /** The rows as far as they are known without asking the DAW, to draw while `entries()` asks it. */
  shown(): HistoryRow[];
  /** Takes a `removable` row out of the history, changing nothing in the DAW. */
  forget(id: number): void;
  /** Whether the entry is still in the journal: false once it is undone (by any route), cleared or pushed out by newer ones. */
  has(id: number): boolean;
  /** What a change the journal holds is called, for the message that says it was undone. */
  labelOf(id: number): string | undefined;
  /** Empties the journal (a project switch). */
  clear(): void;
  /** Calls `listener` after the journal changes; returns the unsubscribe. */
  subscribe(listener: () => void): () => void;
};

/** docs/architecture/ui-state-and-journal.md#the-journal-and-undo. */
/** How many changes the journal keeps; the History panel says so when it is full. */
export const JOURNAL_LIMIT = 40;
/** How long the DAW's answer about its last action is waited for before the list goes on without it. */
export const DAW_SLOW_MS = 3_000;
/** How long an Undo of a DAW change runs before it says so: short, so a press is not left looking lost, and longer than a quick link takes. */
export const DAW_NOTICE_MS = 400;

type Entry = {
  id: number;
  label: string;
  detail?: string;
  at: number;
  daw: boolean;
  touches: readonly string[];
  /** What the DAW's undo history holds for it, when the command said. */
  dawAction: DawAction | undefined;
  dawSettled: () => boolean;
  /** Runs the inverse with the value `run` returned; absent when the command has none. */
  inverse: ((stillOpen: StillOpen) => Promise<Result<unknown>>) | null;
  notUndoableReason: string;
  /** Its undo went to the DAW and was not confirmed. */
  unconfirmed?: boolean;
  /** An unconfirmed change of its kind, made after it, was removed: the DAW cannot tell the two apart. */
  blind?: boolean;
};

const refusal = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });

/** An undo the DAW took and did not confirm: it may still land, so the journal does not send that entry's undo again. */
const UNCONFIRMED = 'daw-unconfirmed';

const stays: StillOpen = () => true;

/** What a command answers when `stillOpen` said no; the journal words it. */
export const PROJECT_CHANGED: Result<never> = refusal('project-changed', 'Another project opened before this change finished.');

/** What the narrator is told when a DAW edit outlived its project; said by `act`, and by a command run outside it. */
export const projectChangedInDaw = (name: string): string => `Another project opened before ${name} finished your edit. Check the earlier project in ${name}.`;

/** The code of an inverse whose thing is not there any more: it can never run, so the entry is dropped once the reason has been said (#4684). */
export const GONE_FOR_GOOD = 'gone-for-good';

/** How an inverse passes on the DAW's refusal of `undoLast`. */
export const dawUndoRefusal = (answer: { refused?: string; message: string; code?: string }): Result<never> =>
  refusal(answer.code === 'unconfirmed' ? UNCONFIRMED : 'daw_refused', answer.refused ?? answer.message);

/**
 * The Undo of `steps` undo points of one kind the command left on the DAW's history: its `dawAction`, `dawSettled` and `undo`, for a command
 * to spread in. `limit` is the most one `undo_last` call takes; a retried Undo asks only for what an earlier one did not take back. `after`
 * is the app's own part, run once the DAW's is done.
 */
export function undoInDaw<V, K extends string>({
  kind,
  steps,
  limit,
  undoLast,
  after,
}: {
  kind: K;
  steps: (value: V) => number;
  limit: number;
  undoLast: (kind: K, steps: number) => Promise<{ ok: boolean; refused?: string; message: string; code?: string }>;
  after?: (value: V) => void | Promise<void>;
}) {
  let left: number | undefined;
  return {
    dawAction: (value: V) => (steps(value) >= 1 ? { kind, steps: Math.min(steps(value), limit) } : undefined),
    dawSettled: () => left === 0,
    async undo(value: V, stillOpen: StillOpen = () => true): Promise<Result<V>> {
      for (left ??= steps(value); left > 0;) {
        const now = Math.min(left, limit);
        // A call that fails here may still have run in the DAW, so it is not sent again (#4417).
        const res = await undoLast(kind, now).catch((e: unknown) => ({
          ok: false,
          refused: undefined,
          message: e instanceof Error ? e.message : String(e),
          code: 'unconfirmed',
        }));
        if (!res.ok) return dawUndoRefusal(res);
        left -= now;
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        await after?.(value);
      } catch (e) {
        return refusal('host_refused', e instanceof Error ? e.message : String(e));
      }
      return { ok: true, value };
    },
  };
}

/**
 * What a command answers when the DAW made a change and the app could not then record it (#4573, #5053): the app takes the change back
 * itself, by its own `undo_last`, and says so. The narrator is sent to the DAW only when it cannot: there was no undo point to ask for,
 * or the DAW refused. An undo the DAW took and did not confirm may still land, so it is said as the journal says it, never as not done
 * (#4417). With another project open nothing is asked for: the undo would reach that project (`stillOpen`).
 */
export async function takeBackUnsaved(
  ask: (() => Promise<{ ok: boolean; code?: string }>) | undefined,
  { what, why, dawName, stillOpen }: { what: string; why: string; dawName: string; stillOpen: StillOpen },
): Promise<{ takenBack: boolean; result: Result<never> }> {
  if (!(await stillOpen())) return { takenBack: false, result: PROJECT_CHANGED };
  const back = ask ? await ask().catch(() => ({ ok: false, code: 'unconfirmed' })) : { ok: false, code: undefined };
  // The result first and the host's reason last: a toast shows two lines.
  const reason = `${why.replace(/[.\s]+$/, '')}.`;
  const said = back.ok
    ? `${what} was taken back: it could not be saved. ${reason}`
    : back.code === 'unconfirmed'
      ? `${what} could not be saved: look in ${dawName} if it is still there. ${reason}`
      : `${what} could not be saved: undo it in ${dawName} (Edit > Undo). ${reason}`;
  return { takenBack: back.ok, result: refusal('record_failed', said) };
}

/** Two keys overlap when one is the other or a whole-segment prefix of it, so `bookmarks` covers `bookmarks/12` and `bookmarks/1` does not. */
const keysOverlap = (a: string, b: string): boolean => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
const entriesOverlap = (a: Entry, b: Entry): boolean => a.touches.some((p) => b.touches.some((q) => keysOverlap(p, q)));

/** The host's answer is shown as it comes, so anything that is not a well-formed `Result` is a failed undo. */
function isResult(answer: unknown): answer is Result<unknown> {
  if (typeof answer !== 'object' || answer === null) return false;
  const r = answer as { ok?: unknown; refusal?: { reason?: unknown } };
  return r.ok === true || (r.ok === false && typeof r.refusal?.reason === 'string');
}

export function createJournal(options: JournalOptions): Journal {
  const { dawName, dawLastAction, onDawWait, onUndoStart, onActWait, projectMark = () => stays } = options;
  const leaveGuard = createLeaveGuard();
  let entries: Entry[] = [];
  let nextId = 0;
  // The Undos that are running, so none runs twice. A second press on a DAW change joins the first (it can take most of a minute, and
  // being slow is not an error); a second one on an app change is told it is already undone.
  const undoing = new Map<number, Promise<Result<unknown>>>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  const notUndoableSentence = (command: Command<unknown>): string =>
    command.notUndoableReason ??
    (command.daw
      ? `This change was made in ${dawName()} and the app cannot undo it. Use Edit > Undo in ${dawName()}.`
      : 'This change cannot be undone in the app.');

  // Every refusal that does not need to ask the DAW, in the order docs/architecture/ui-state-and-journal.md#the-journal-and-undo gives them.
  function staticRefusal(entry: Entry): Refusal | null {
    if (!entry.inverse) return { code: 'not-undoable', reason: entry.notUndoableReason };
    // Sending it again could take back the change before this one: the DAW answers by the kind of change, not which one (#4417).
    // `daw-unchecked`, so that Restore still offers to forget the record once the narrator has looked.
    if (entry.unconfirmed) {
      const name = dawName();
      return { code: 'daw-unchecked', reason: `${name} did not confirm this undo. Look in ${name}, and use Edit > Undo there if it is still needed.` };
    }
    const later = entries.slice(entries.findIndex((e) => e.id === entry.id) + 1);
    const newest = later[later.length - 1];
    // The DAW names its last action by kind: if the removed change is still on top, this undo would take that one back (#4417).
    if (entry.blind) {
      const name = dawName();
      return { code: 'daw-unchecked', reason: `${name} cannot tell this change from the one removed from the history. Use Edit > Undo in ${name}.` };
    }
    if (entry.daw && !entry.dawSettled() && newest) return { code: 'daw-came-after', reason: `Undo '${newest.label}' first. It came after this.` };
    return null;
  }

  const sameThing = (entry: Entry): Refusal | null => {
    const later = entries.slice(entries.findIndex((e) => e.id === entry.id) + 1);
    const blocker = later.filter((e) => entriesOverlap(e, entry)).pop();
    return blocker ? { code: 'same-thing', reason: `Undo '${blocker.label}' first. It changed the same thing.` } : null;
  };

  async function dawRefusal(entry: Entry): Promise<Refusal | null> {
    if (!entry.daw || entry.dawSettled()) return null;
    const answer = await dawLastAction(entry.dawAction).catch(() => 'unknown' as const);
    if (answer === 'this') return null;
    const name = dawName();
    // No answer is not an answer about some other action, which is what a slow link would otherwise be told (#3752).
    const why =
      answer === 'unknown' && entry.dawAction
        ? `The app could not check ${name}'s last action, so nothing was undone. Try again, or use Edit > Undo in ${name}.`
        : `${name}'s last action is not this one, so it was left alone. Use Edit > Undo in ${name}.`;
    return { code: answer === 'unknown' && entry.dawAction ? 'daw-unchecked' : 'daw-last-action', reason: why };
  }

  // A row's refusal for the list: a DAW still answering leaves the row's Undo offered, and the press asks again and waits.
  async function listedRefusal(entry: Entry): Promise<Refusal | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const slow = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), DAW_SLOW_MS)));
    try {
      return staticRefusal(entry) ?? (await Promise.race([dawRefusal(entry), slow])) ?? sameThing(entry);
    } finally {
      clearTimeout(timer);
    }
  }

  // For an Undo: the whole answer is waited for, and what the journal holds is read again after it (#3752).
  async function refusalFor(entry: Entry): Promise<Refusal | null> {
    const before = staticRefusal(entry);
    if (before) return before;
    const daw = await dawRefusal(entry);
    // A project switch empties the journal, and a change made while the DAW was asked is now the newer one.
    // Its own codes, apart from `daw-last-action`: the Restore offer to forget a cut must not follow an answer that never came.
    if (!entries.includes(entry)) return { code: 'gone', reason: 'That change is no longer in the history, so nothing was undone.' };
    return daw ?? staticRefusal(entry) ?? sameThing(entry);
  }

  // The commands with `same` that are running, by it.
  const acting = new Map<string, Promise<Result<{ id: number; value: unknown }>>>();

  function act<R>(command: Command<R>): Promise<Result<{ id: number; value: R }>> {
    const { waiting, same } = command;
    const running = same === undefined ? undefined : (acting.get(same) as Promise<Result<{ id: number; value: R }>> | undefined);
    if (running) return running;
    let settle: (() => void) | undefined;
    const timer = waiting && onActWait ? setTimeout(() => (settle = onActWait(waiting)), DAW_NOTICE_MS) : undefined;
    const run = runAct(command).finally(() => {
      clearTimeout(timer);
      settle?.();
      // Not a run a project switch has since forgotten.
      if (same !== undefined && acting.get(same) === run) acting.delete(same);
    });
    if (same !== undefined) acting.set(same, run);
    return run;
  }

  async function runAct<R>(command: Command<R>): Promise<Result<{ id: number; value: R }>> {
    const stillOpen = projectMark();
    const result = await command.run(stillOpen);
    const stopped = !result.ok && result.refusal.code === 'project-changed';
    if (!result.ok && !stopped) return result;
    // Another project is on screen: no entry, so no Undo there for a change that was not made in it (#4069).
    const same = !stopped && stillOpen();
    if (same !== true && !(await same)) {
      return refusal(
        'project-changed',
        command.daw ? projectChangedInDaw(dawName()) : 'Another project opened. Your change was made, but it cannot be undone here.',
      );
    }
    if (!result.ok) return result;
    const { undo } = command;
    const entry: Entry = {
      id: ++nextId,
      // Read from the command each time: a name still being read when the change is recorded takes its place once it lands (#4777).
      get label() {
        return command.label;
      },
      get detail() {
        return command.detail;
      },
      at: Date.now(),
      daw: command.daw === true,
      touches: [...command.touches],
      dawAction: command.dawAction?.(result.value),
      dawSettled: () => command.dawSettled?.() === true,
      inverse: undo ? (still) => undo.call(command, result.value, still) : null,
      notUndoableReason: undo ? '' : notUndoableSentence(command),
    };
    entries = [...entries, entry].slice(-JOURNAL_LIMIT);
    emit();
    return { ok: true, value: { id: entry.id, value: result.value } };
  }

  function undo(id: number, { join = false } = {}): Promise<Result<unknown>> {
    const entry = entries.find((e) => e.id === id);
    const running = undoing.get(id);
    if (running && (join || entry?.daw)) return running;
    if (!entry || running) return Promise.resolve(refusal('already-undone', 'Already undone.'));
    onUndoStart?.(entry.id);
    const run = runUndo(entry).finally(() => {
      undoing.delete(id);
      // Still in the history: it was refused or failed, and its row is no longer busy.
      if (entries.includes(entry)) emit();
    });
    undoing.set(id, run);
    emit();
    return run;
  }

  async function runUndo(entry: Entry): Promise<Result<unknown>> {
    let settle: (() => void) | undefined;
    const timer = entry.daw && onDawWait ? setTimeout(() => (settle = onDawWait(entry.label, entry.id)), DAW_NOTICE_MS) : undefined;
    try {
      const blocked = await refusalFor(entry);
      if (blocked) return { ok: false, refusal: blocked };
      let answer: unknown;
      try {
        answer = await entry.inverse!(projectMark());
      } catch {
        return refusal('undo-failed', 'That change could not be undone.');
      }
      if (!isResult(answer)) return refusal('undo-failed', 'That change could not be undone.');
      if (!answer.ok && answer.refusal.code === 'project-changed') {
        const name = dawName();
        return refusal('project-changed', `Another project opened before ${name} finished the undo. Check the earlier project in ${name}.`);
      }
      if (!answer.ok && answer.refusal.code === UNCONFIRMED) {
        entry.unconfirmed = true;
        emit();
      }
      if (answer.ok || answer.refusal.code === GONE_FOR_GOOD) {
        entries = entries.filter((e) => e.id !== entry.id);
        emit();
      }
      return answer;
    } finally {
      clearTimeout(timer);
      settle?.();
    }
  }

  const rowOf = (entry: Entry, blocked: Refusal | null): HistoryRow => ({
    id: entry.id,
    label: entry.label,
    detail: entry.detail,
    at: entry.at,
    daw: entry.daw,
    touches: entry.touches,
    undoable: entry.inverse !== null,
    refusal: blocked?.reason ?? null,
    running: undoing.has(entry.id),
    removable: entry.unconfirmed === true || entry.blind === true,
  });

  return {
    ...leaveGuard,
    mark: () => projectMark(),
    act,
    undo,
    undoLast: async () => {
      const last = entries[entries.length - 1];
      return last ? undo(last.id) : refusal('nothing-to-undo', 'Nothing to undo');
    },
    newest: () => {
      const last = entries[entries.length - 1];
      return last ? { id: last.id, label: last.label } : null;
    },
    entries: async () => {
      const snapshot = [...entries];
      const rows = await Promise.all(
        snapshot.map(async (entry): Promise<HistoryRow> => {
          // A row whose Undo is running is busy, and the DAW is already being asked about it.
          const blocked = entries.some((e) => e.id === entry.id) && !undoing.has(entry.id) ? await listedRefusal(entry) : null;
          return rowOf(entry, blocked);
        }),
      );
      return rows.reverse();
    },
    shown: () => entries.map((entry) => rowOf(entry, staticRefusal(entry) ?? sameThing(entry))).reverse(),
    forget: (id) => {
      const gone = entries.find((e) => e.id === id);
      if (!gone || (!gone.unconfirmed && !gone.blind)) return;
      for (const older of entries.slice(0, entries.indexOf(gone))) {
        if (older.daw && older.dawAction?.kind === gone.dawAction?.kind) older.blind = true;
      }
      entries = entries.filter((e) => e !== gone);
      emit();
    },
    has: (id) => entries.some((e) => e.id === id),
    labelOf: (id) => entries.find((e) => e.id === id)?.label,
    clear: () => {
      entries = [];
      // A change still running belongs to the project left: an identical one in the next project is its own.
      acting.clear();
      emit();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
