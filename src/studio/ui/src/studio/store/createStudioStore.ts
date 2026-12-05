// The read-model store. It holds what pages show, hydrated through an injected loader, parsed by `parseWire`
// and refreshed when the host says it changed or the window regains focus. It is a cache that can be thrown
// away: `reset()` empties it for a project switch. It never holds the book and exposes no `act` (the journal is separate).

import { folderKey } from '../../projectFolder';
import { parseWire } from '../../api/wire/parseWire';
import type { InferOutput, StandardSchemaV1 } from '../../api/wire/standardSchema';
import { windowFocusSource, type FocusSource } from './focusSource';
import { createKeyedCache, type KeyedCache, type KeyedConfig } from './keyedCache';

/** How a slot is read: exactly one of `load` and `read`, so a slot with neither or both does not type-check. */
type SlotReader =
  | {
      /** Reads the raw payload from the host through a port. The store parses it; a loader returns it unchecked. The value is held under the project the store believes it is on. */
      load: () => Promise<unknown>;
      read?: never;
    }
  | {
      /**
       * A stamped alternative to `load`: the host says which project it read the payload from (#4040), and the store holds the value under that project
       * instead of its own belief. The payload is parsed with the slot's schema like a `load`'s.
       */
      read: () => Promise<{ project: string; payload: unknown }>;
      load?: never;
    };

/** One cross-page read model: how to read it, how to check it, and what makes it stale. */
export type SlotConfig<S extends StandardSchemaV1 = StandardSchemaV1> = SlotReader & {
  schema: S;
  /** Host event names that make this slot stale. */
  events?: readonly string[];
  /**
   * In-app change topics that make this slot stale: a page that changed what this slot holds says so with `publish(topic)`, and every
   * other page learns through the slot instead of through a patch of its own. Unlike `events`, nothing subscribes to the host for them.
   */
  topics?: readonly string[];
  /** Reload when the window regains focus. */
  refreshOnFocus?: boolean;
};

export type SlotRegistry = Record<string, SlotConfig>;

export type StudioState<R extends SlotRegistry> = {
  /** A slot is absent until its first successful load. */
  readonly slots: { readonly [K in keyof R]?: InferOutput<R[K]['schema']> };
  /** The last failure of each slot's load; cleared by the next success. A failure never replaces a cached value. */
  readonly errors: { readonly [K in keyof R]?: Error };
};

export type StudioStoreOptions<R extends SlotRegistry> = {
  registry: R;
  /** Keyed read models held beside the slots (the text of each chapter): each is a budgeted cache with the slots' invalidators. */
  keyed?: Record<string, KeyedConfig>;
  /** The host's event bus: calls `handler` for each delivery of `event` and returns the unsubscribe. */
  subscribe: (event: string, handler: () => void) => () => void;
  /** Defaults to the window's focus and visibility. */
  subscribeFocus?: FocusSource;
  /** Hears every failed load, including the ones nobody awaits (events and focus). Defaults to `console.error`. */
  onError?: (slot: string, error: Error) => void;
  /** How many reads of a slot a gap read that has not answered is still waited for after the news (`GRACE_READS`, 0 by default); tests set it. */
  graceReads?: number;
};

/** What a reader tells the store about itself: `project` is the project folder the reader is on. A reader that names it is served and read for that project only. */
type ReadOptions = { project?: string };

/** What `load` takes besides `ReadOptions`: the call follows a write the caller made that no event or topic announced (a bookmark added), so it must never take a read that began before the call. */
type LoadOptions = ReadOptions & { afterWrite?: boolean };

/** What a reader that named a project is told when the app is on another one: the page is about to be drawn for the new project. */
export class ProjectChangedError extends Error {
  constructor() {
    super('The project changed while its chapters were being read.');
    this.name = 'ProjectChangedError';
  }
}

export type StudioStore<R extends SlotRegistry> = {
  getState(): StudioState<R>;
  subscribe(listener: () => void): () => void;
  /**
   * Reads one slot now: one host read per slot at a time (#4202), so a load that arrives while a read of the slot is out (a mount, an event, an `ensure`, another
   * load) waits for it and takes its answer; if something was announced since that read began (an event, a topic) the load reads once more and the loads after it
   * join that read, and a read out as long as the stuck age (5 s) without an answer is no longer waited for. `afterWrite` is for a load that follows
   * a write the caller made and nothing announced (the bookmark commands, a chapter's kind): it never takes a read that began before the call, it
   * starts a new one, and the loads after it join that. Rejects when the loader fails or the payload has the wrong shape; the failure is also
   * recorded. A read that a reset dropped
   * is read again, whatever the number of resets (each drops the read in flight and the caller reads once more), so the caller's answer is the
   * project it is on, never a dropped one; only an answer from another project counts against the reader, and three of them in all end it with the
   * slot empty. `project` is the folder the reader is on.
   */
  load(slot: keyof R & string, options?: LoadOptions): Promise<void>;
  /**
   * Makes sure one slot holds a value: resolves at once when it is loaded (what makes it stale refreshes it in the background), joins a load of it
   * already in flight, and otherwise reads it. A page that needs the list calls this on mount instead of `load`, so mounting does not read what is held.
   * Rejects when the read it started or joined fails. With `settled`, a value that is held while a read of it is in flight (an event made it stale) is not
   * served: the call waits for that read and rejects when it fails (a page that works on what it read shows the failure with its Retry, as it did before the
   * store, and the store keeps the held list for the pages that only show it). A read that a reset dropped is read again; a reader whose reads answer
   * another project three times in all (resets in between do not undo the count)
   * resolves with the slot still empty, so a caller that needs the value checks the state after it resolves.
   */
  ensure(slot: keyof R & string, options?: ReadOptions & { settled?: boolean }): Promise<void>;
  /** The keyed cache registered under `name` (the options' `keyed`); throws for a name nothing registered. */
  keyed(name: string): KeyedCache;
  /** Wires the host events and window focus to the slots; returns the stop function. */
  start(): () => void;
  /**
   * Says that something this app changed makes the slots listing `topic` stale, and reads each again now. A topic no slot lists does
   * nothing. It needs no `start()`; a failed read is recorded and reported like any other, never thrown.
   */
  publish(topic: string): void;
  /**
   * Empties every slot and drops loads still in flight (the host says a project was attached). The project is then unconfirmed until `setProject` hears
   * the host's answer, and a reader that names its project waits for that.
   */
  reset(): void;
  /**
   * Says which project the app is on, from the host's bootstrap. A different folder empties the store (what it holds is for the other project); the
   * same folder after a reset confirms the project. The reader of a held value asks for its own project (`ReadOptions`), and the store records the project
   * each value was read for: the host's stamp for a slot that has one (`SlotConfig.read`), so an answer read from a project the window has not heard of
   * is never held under the one it is on (#4040).
   */
  setProject(folder: string): void;
  /** The project the store was last told it is on (`setProject`, or the first reader that named one); undefined before. */
  project(): string | undefined;
  /** True from `reset()` until `setProject` answers, and while a stamped answer from a project the window has not heard of waits for it (up to 15 s): nothing a page shows or writes has a known project yet. */
  awaitingProject(): boolean;
  /** True from `reset()` until `setProject` answers: the host attached a project and the app has not heard which (unlike `awaitingProject`, a stamped answer from an unheard project does not count). */
  unheard(): boolean;
  /** The project the held value of `slot` was read for: the host's stamp, or for a slot without one the project the store believed it was on; undefined when nothing is held (or, without a stamp, when the store was never told a project). */
  projectOf(slot: keyof R & string): string | undefined;
  /** How many times the store was reset: a read made under an earlier number belongs to the project before the switch. Subscribers hear each reset. */
  generation(): number;
};

/** How long a stamped answer from a project the window has not heard of keeps `awaitingProject()` true with no `setProject` to end it. */
const AHEAD_GIVE_UP_MS = 15_000;

const toError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

/** How long a reader waits on one read before it fails with "The host did not answer." (the store joins a read for the stuck age, then starts another). A page that waits on the store for its project shows its own message after the same time (the Script page); the store's own refusal of such a reader comes sooner, after `STUCK_READ_MS`. */
export const READ_GIVES_UP_MS = 15_000;

/** What a reader that waits on the store for its project is told when the app has not named that project in time (after `STUCK_READ_MS`, 5 s); a page that waits `READ_GIVES_UP_MS` for it says it too. */
export const PROJECT_STILL_OPENING = 'The project is still being opened. Try again in a moment.';

/**
 * The owner's one-line choice (#4211): how long a gap read (one that began before the host's answer to an attach was heard) that has not answered is still
 * waited for after the news, in reads of the slot. 0 (the default): its readers are let go the moment the news is heard, so a host that never answers costs a
 * list about what it cost before (main: 1.4 s in the mock) and a read that is merely slower than the bootstrap is read twice (two reads per attach, as on main).
 * 2: twice what a read of the slot took last, at least `NEWS_GRACE_MS` (one read per same-project attach; a hung gap read costs a list 3.5 s in the mock).
 */
const GRACE_READS = 0;

/** The least a gap read that has not answered is still waited for after the news (a read that is only slower than the bootstrap answers in this time; one that never answers is read again). */
const NEWS_GRACE_MS = 1000;

/** What a read ended with: its failure, nothing, or `DISCARDED`: it began before the news of the project and what it learned is not for the project the news named. */
const DISCARDED = Symbol('discarded');
type Outcome = Error | undefined | typeof DISCARDED;
/** What a reader waiting on a read in flight gets when the read is as old as the stuck age without having answered. */
const STALE = Symbol('stale');

export function createStudioStore<R extends SlotRegistry>(options: StudioStoreOptions<R>): StudioStore<R> {
  const {
    registry,
    subscribe: subscribeEvent,
    subscribeFocus = windowFocusSource(),
    onError = (slot, e) => console.error(`studio slot ${slot}:`, e),
    graceReads = GRACE_READS,
  } = options;
  // A keyed read that starts while the host's answer to an attach is not heard may come from a project the window has not heard of, and the text has no stamp:
  // `setProject` empties the keyed caches when one started (#4085). Declared here so the wrapped loaders below can set it.
  let confirmed = true;
  // `reset()` was called and `setProject` has not answered, whether or not the store was ever told a project: what is read now has no known owner (#4085).
  let unheard = false;
  let keyedUnsure = false;
  const caches = new Map<string, KeyedCache>(
    Object.entries(options.keyed ?? {}).map(([name, config]) => [
      name,
      createKeyedCache(name, {
        ...config,
        load: (key) => {
          if (!confirmed || unheard) keyedUnsure = true;
          return config.load(key);
        },
      }),
    ]),
  );
  const keyedConfigs = Object.entries(options.keyed ?? {});
  const empty: StudioState<R> = { slots: {}, errors: {} };
  let state = empty;
  let epoch = 0;
  // The project the store holds values for, whether the host's answer to the last attach was heard, and the project each held value was read for.
  // Projects are held as `folderKey`: one folder spelled two ways is one project, so a switch to its other spelling empties nothing.
  const norm = (project: string | undefined): string | undefined => (project === undefined ? undefined : folderKey(project));
  let onProject: string | undefined;
  // The project a stamped answer named while the store was confirmed on another: the host attached a project the window has not heard of. Every reader waits
  // until `reset` or `setProject` clears it; `aheadSeq` counts the answers dropped this way so a reader whose read was dropped reads again (#4040).
  let ahead: string | undefined;
  let aheadSeq = 0;
  // Set by the timer below once `AHEAD_GIVE_UP_MS` passed with `ahead` still set: `awaitingProject()` then stops saying so, so a host that never sends the matching bootstrap cannot leave
  // the app waiting for ever. (Readers still wait for `ahead` to clear: only what waits on the project to be confirmed is let go.)
  let aheadGaveUp = false;
  // Tells the subscribers when that give-up passes (`awaitingProject()` reads the clock, so nothing else would): a write that waited for the project is applied then.
  let aheadTimer: ReturnType<typeof setTimeout> | undefined;
  const clearAheadTimer = () => {
    if (aheadTimer !== undefined) clearTimeout(aheadTimer);
    aheadTimer = undefined;
    aheadGaveUp = false;
  };
  const owners = new Map<string, string | undefined>();
  // Slots holding a value that was read without a stamp while unconfirmed (it may be another project's), and the reads in flight that started unconfirmed: a
  // `setProject` that confirms the project treats each like a held foreign value and empties the store (#4085).
  const unsure = new Set<string>();
  const unconfirmedReads = new Set<number>();
  let readSeq = 0;
  const waiters = new Set<() => void>();
  // Releases of the readers waiting on a read, called when a reset ends their epoch: a reader waiting on a read that was dropped, and may never answer, reads again.
  // A reader takes its release out when it settles; one joined to a read that never answers keeps it until the next reset (bounded by the readers).
  const releases = new Set<() => void>();
  const requests = new Map<string, number>();
  const listeners = new Set<() => void>();
  /** Runs `report` (a call into `onError`, or code that makes one): a reporter that throws has nobody left to tell but the console, and the caller goes on. */
  const tellReporter = (report: () => void) => {
    try {
      report();
    } catch (reporterError) {
      console.error('studio store: the error reporter threw:', reporterError);
    }
  };
  // A listener that throws must not stop the others, or the read that wrote the slot: it is reported like any failure the store hears.
  const emit = () =>
    listeners.forEach((listener) => {
      try {
        listener();
      } catch (e) {
        tellReporter(() => onError('store listener', toError(e)));
      }
    });

  const setSlot = (name: string, value: unknown) => {
    const errors = { ...state.errors } as Record<string, Error>;
    delete errors[name];
    state = { slots: { ...state.slots, [name]: value }, errors } as StudioState<R>;
    emit();
  };
  const setError = (name: string, error: Error) => {
    state = { ...state, errors: { ...state.errors, [name]: error } };
    emit();
  };

  // `attempt` reads one slot and settles with the failure, if any; the failure is recorded and reported by `reevaluate` once no other read of the slot is out to
  // answer (`runRead`). It does not reject for a host failure, so an event or focus reload with no caller to hear a rejection needs no catch.
  // The read in flight for each slot, whoever started it (a load, an event, an ensure): the record's lock, joined by `readOnce` instead of starting another.
  // A read out longer than `STUCK_READ_MS` is not joined and does not hold back the next one (a host call that never answers must not freeze the slot).
  const STUCK_READ_MS = 5000;
  /** Whether a read that started at `at` is still worth joining: not out longer than the stuck age (a clock set back counts as out too long). */
  const young = (at: number) => {
    const age = Date.now() - at;
    return age >= 0 && age < STUCK_READ_MS;
  };
  /** The newest read of each slot whose answer or failure was written: an older read that answers later writes nothing, a read that was merely slower than a newer one's start still does. */
  const applied = new Map<string, number>();
  type Flight = {
    promise: Promise<Outcome>;
    at: number;
    /** Whether the read began before the host's answer to an attach was heard. */ gap: boolean;
    /** The read that replaced this one for the callers that stopped waiting for it, so they share it. */ next?: Flight;
    /**
     * An `afterWrite` read still in the tick it began: no write can have completed since (a host answer takes a task of its own), so another `afterWrite`
     * load of the slot in this tick joins it, and a later one reads again. Cleared at the end of the tick, and by an event for the slot (`again`).
     */
    sameTick?: boolean;
  };
  /**
   * A read of a slot that has not settled yet (a reset forgets those of an earlier epoch): when it began, its request number, and whether the host
   * answered it (a good answer, even one a
   * reset dropped, teaches `graceOf`). A failure while a younger read of the same epoch is out is held back (`reevaluate`).
   */
  type Pending = { at: number; request: number; ok: boolean };
  const pendingReads = new Map<string, Set<Pending>>();
  /** A failure held back while a read of the slot younger than the stuck age is out to answer: recorded when that read settles or reaches the stuck age. (A read only starts when the one before it is stuck-age old or has settled, so the wait does not chain.) */
  type Held = { error: Error; request: number; epoch: number; goodAt: number; unconfirmedRead: boolean };
  const held = new Map<string, Held>();
  const holdTimers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Reads with a request number at or below this never write (a read after a write superseded them): not their answer, not their failure. */
  const floors = new Map<string, number>();
  /** Slots whose next read follows a write the caller made (`afterWrite`): it supersedes every read that began before it. */
  const afterWrites = new Set<string>();
  /** How many answers each slot has had written: a replacement read that fails after an older read answered meanwhile leaves the value alone. */
  const goodSeq = new Map<string, number>();
  /** Slots whose next read is one that replaces a read callers stopped waiting for (`readOnce`). */
  const replacements = new Set<string>();
  const flights = new Map<string, Flight>();
  // When the host's answer to the last attach was heard (`setProject`), cleared by `reset`; and the readers of a gap read waiting to hear it.
  let newsAt: number | undefined;
  /** The last time a read of each slot took to answer. */
  const tookMs = new Map<string, number>();
  /**
   * How long after the news a gap read is still waited for: twice what a read of the slot took last (the last one that answered, not an average; a
   * slow host's read is not read twice), at least
   * `NEWS_GRACE_MS`. No ceiling: a gap read is let go at the stuck age at the latest (its own timer fires first), so a longer grace is never reached.
   */
  const graceOf = (name: string) => (graceReads === 0 ? 0 : Math.max(NEWS_GRACE_MS, graceReads * (tookMs.get(name) ?? 0)));
  const newsWaiters = new Set<() => void>();
  // Slots an event arrived for while a read was in flight: read once more when that read ends (whoever started it), so what the event announced is read.
  const again = new Set<string>();
  function attempt(name: keyof R & string): Promise<Outcome> {
    // Events that came before this read starts are read by it.
    again.delete(name);
    const startedAt = Date.now();
    const mark: Pending = { at: startedAt, request: 0, ok: false };
    (pendingReads.get(name) ?? pendingReads.set(name, new Set()).get(name)!).add(mark);
    const flight = run(name, mark);
    flights.set(name, { promise: flight, at: startedAt, gap: !confirmed || unheard });
    const settled = (outcome: Outcome) => {
      pendingReads.get(name)?.delete(mark);
      // What a gap read is given after the news (`graceOf`) is what a read of this slot takes when the host answers, even when the answer comes after a reset
      // dropped it (a host whose reads are slower than the attaches would never teach it otherwise); a failure or a discarded read teaches nothing.
      if (mark.ok && outcome !== DISCARDED) tookMs.set(name, Date.now() - startedAt);
      guardedReevaluate(name);
      if (flights.get(name)?.promise !== flight) return;
      flights.delete(name);
      if (again.delete(name)) refresh(name);
    };
    // The read is released when it ends, whatever it ends with: `settled` does not throw (`guardedReevaluate`), and the second handler is defence for a read that
    // rejects (the callers still hear that).
    void flight.then(settled, () => settled(undefined));
    return flight;
  }

  /** `reevaluate` for the callers that must go on whatever the reporter does: a throwing `onError` leaves the failure recorded and the read released. */
  function guardedReevaluate(name: string) {
    tellReporter(() => reevaluate(name));
  }

  /**
   * Records a failure held back (`runRead`) once it is the slot's last word: no read of the current epoch that can still answer is out, a read that can is one
   * younger than the stuck age (older ones may still answer, and their answer is applied when it comes, but they do not hold the failure back), and
   * by the time the last such read is stuck-age old. A good answer since, a newer write to the slot, or a reset drops it. Reads of an earlier epoch never hold it back.
   */
  function reevaluate(name: string) {
    const failure = held.get(name);
    if (!failure) return;
    clearTimeout(holdTimers.get(name));
    holdTimers.delete(name);
    const floor = floors.get(name) ?? 0;
    if (failure.epoch !== epoch || (goodSeq.get(name) ?? 0) !== failure.goodAt || failure.request <= (applied.get(name) ?? 0) || failure.request <= floor) {
      held.delete(name);
      return;
    }
    const now = Date.now();
    const others = [...(pendingReads.get(name) ?? [])].filter((other) => other.request !== failure.request && other.request > floor);
    const holders = others.filter((other) => now - other.at < STUCK_READ_MS);
    if (holders.length > 0) {
      const wait = Math.min(...holders.map((other) => other.at + STUCK_READ_MS - now));
      holdTimers.set(
        name,
        setTimeout(() => guardedReevaluate(name), Math.max(0, wait) + 1),
      );
      return;
    }
    held.delete(name);
    // A read that may still answer (one older than the stuck age) keeps the right to: the request is marked applied only when none is left.
    if (others.length === 0) applied.set(name, failure.request);
    setError(name, failure.error);
    // A failure read while unconfirmed may be the other project's: the news that the project is A empties it with the rest (#4085).
    if (failure.unconfirmedRead) unsure.add(name);
    onError(name, failure.error);
  }

  async function run(name: keyof R & string, mark: Pending): Promise<Outcome> {
    readSeq += 1;
    const seq = readSeq;
    try {
      return await runRead(name, seq, mark);
    } finally {
      unconfirmedReads.delete(seq);
    }
  }

  async function runRead(name: keyof R & string, seq: number, mark: Pending): Promise<Outcome> {
    // The flags `readOnce` set for this read are consumed first: an unknown slot name must not leave them for the next read.
    const replacement = replacements.delete(name);
    const afterWrite = afterWrites.delete(name);
    const config = Object.hasOwn(registry, name) ? registry[name] : undefined;
    if (!config) return new Error(`studio: no slot named ${name}`);
    const { load, read } = config;
    const myEpoch = epoch;
    const goodAtStart = goodSeq.get(name) ?? 0;
    // A value read while the host's answer to an attach is not heard belongs to no known project: named readers read again for theirs.
    const owner = confirmed ? onProject : undefined;
    const unconfirmedRead = !confirmed || unheard;
    // A stamped read is judged on its answer, so the news does not drop it; one without a stamp may be another project's and `setProject` drops it (#4085).
    if (unconfirmedRead && !read) unconfirmedReads.add(seq);
    const request = (requests.get(name) ?? 0) + 1;
    requests.set(name, request);
    mark.request = request;
    // A read after a write supersedes every read that began before it: what they answer, or fail with, is never written, whatever becomes of this one.
    if (afterWrite) floors.set(name, request - 1);
    // A reset, a newer load of the same slot or a write after this read began makes this answer stale: it writes nothing, not even its failure.
    const current = () => myEpoch === epoch && request > (applied.get(name) ?? 0) && request > (floors.get(name) ?? 0);
    let value: unknown;
    let stamp: string | undefined;
    try {
      let payload: unknown;
      if (read) {
        const answer = await read();
        stamp = norm(answer.project);
        payload = answer.payload;
      } else payload = await load();
      value = parseWire(config.schema, payload, { boundary: 'studio store', payload: name });
      mark.ok = true;
    } catch (e) {
      if (!current()) return undefined;
      // A stamped read that began before the news and fails after it may be the other project's failure: it is not A's to show. The readers that joined it
      // read again (`readOnce`), and that read, which began after the news, is judged as any failure is.
      if (read && unconfirmedRead && confirmed && !unheard) return DISCARDED;
      const error = toError(e);
      // A replacement that fails after an older read answered meanwhile leaves that value alone and says nothing.
      if (replacement && (goodSeq.get(name) ?? 0) !== goodAtStart) return undefined;
      // Not the slot's last word while another read of it is out to answer (`reevaluate` records it when that read settles or ages out, at the latest at the give-up time).
      held.set(name, { error, request, epoch: myEpoch, goodAt: goodSeq.get(name) ?? 0, unconfirmedRead });
      guardedReevaluate(name);
      return error;
    }
    if (current()) {
      // A read that began before the news and answered from another project than the news named: the host was on it in the gap and says nothing about the
      // host now. It is dropped, writes nothing, and its readers read again (`readOnce`); if the host is on that project still, that read sets `ahead`.
      if (read && unconfirmedRead && confirmed && !unheard && stamp !== undefined && onProject !== undefined && onProject !== stamp) return DISCARDED;
      applied.set(name, request);
      if (stamp !== undefined && confirmed && onProject !== undefined && onProject !== stamp) {
        // The host answered from a project the window has not heard of (its folder changed before `system:attached`): holding it under the project the
        // store is on would serve it to that project's readers. The slot keeps what it holds, which is that project's, and every reader waits for the news.
        ahead = stamp;
        aheadGaveUp = false;
        clearAheadTimer();
        aheadTimer = setTimeout(() => {
          aheadTimer = undefined;
          aheadGaveUp = true;
          emit();
        }, AHEAD_GIVE_UP_MS);
        aheadSeq += 1;
        return undefined;
      }
      owners.set(name, stamp ?? owner);
      // A value read without a stamp while unconfirmed is marked until `setProject` empties it. A stamped answer is judged by its stamp, so a stamped read that
      // succeeds after one that failed while unconfirmed (which marked the slot) clears the marker, or the next `setProject` would empty a list that is A's.
      if (stamp === undefined && unconfirmedRead) unsure.add(name);
      else if (stamp !== undefined) unsure.delete(name);
      setSlot(name, value);
      goodSeq.set(name, (goodSeq.get(name) ?? 0) + 1);
      held.delete(name);
    }
    return undefined;
  }

  const wake = () => [...waiters].forEach((w) => w());
  /**
   * A reader that names its project may read once the store is on that project and the host's answer to the last attach was heard: the host changes its
   * project, unlocks and only then emits `system:attached`, so a bootstrap can name the new folder before the event, or the event can come before the
   * bootstrap does (desktop/attach_order_test.go). Every reader, named or not, also waits while `ahead` is set: a stamped answer showed that the host is on a
   * project the window has not heard of. The wait ends when `setProject` answers: the reader's project (go on), another (the project changed); a reset
   * ends the wait of a reader that named none; and after the stuck age with no answer the read is refused.
   */
  function gate(project: string | undefined): Promise<void> | undefined {
    if (project === undefined) {
      if (ahead === undefined) return undefined;
    } else {
      if (onProject === undefined) {
        onProject = project;
        return undefined;
      }
      if (confirmed && onProject === project && ahead === undefined) return undefined;
    }
    return new Promise<void>((resolve, reject) => {
      const done = (settle: () => void) => {
        clearTimeout(timer);
        waiters.delete(check);
        settle();
      };
      const check = () => {
        if (project === undefined) {
          if (ahead === undefined) done(resolve);
          return;
        }
        if (!confirmed || ahead !== undefined) return;
        if (onProject === project) done(resolve);
        else done(() => reject(new ProjectChangedError()));
      };
      // A reader ahead of the store (its folder is the new one, the app's effect has not told the store yet) is answered by `setProject` in the same commit.
      const timer = setTimeout(() => done(() => reject(new Error(PROJECT_STILL_OPENING))), STUCK_READ_MS);
      waiters.add(check);
    });
  }

  /** Whether `name` holds a value a reader on `project` may be served: one read for that project (any, when the reader named none). */
  const holds = (name: keyof R & string, project: string | undefined) =>
    Object.hasOwn(state.slots, name) && state.slots[name] !== undefined && (project === undefined || owners.get(name) === project);

  // A read dropped by a reset (it answered after the project changed, or the same project was attached again) wrote nothing: the reader is on a project
  // that is still the store's, so it is read again for it; only an answer from another project counts against the reader, three of them in all (a reset between them does not reset the count); a drop by an attach event uses no round and the host-did-not-answer time ends a reader the host leaves hanging.
  function readUntilKept(name: keyof R & string, options: ReadOptions & { afterWrite?: boolean }, once: () => Promise<void>, round = 0): Promise<void> {
    const start = () => {
      const before = epoch;
      const goodBefore = goodSeq.get(name) ?? 0;
      const aheadBefore = aheadSeq;
      let release = () => {};
      const dropped = new Promise<void>((resolve) => releases.add((release = resolve)));
      // A host that never answers gives way after a while (a skeleton with no way out is no state): the reader fails and its Retry reads again.
      let timer: ReturnType<typeof setTimeout> | undefined;
      const silent = new Promise<never>(
        (_, reject) =>
          (timer = setTimeout(() => {
            const error = new Error('The host did not answer.');
            // A read after a write floored every read before it, so a slot that nothing has filled since is left empty and silent when this read never answers: the
            // give-up is the slot's failure too (a late answer still fills it and clears the error).
            if (options.afterWrite && epoch === before && (goodSeq.get(name) ?? 0) === goodBefore && state.errors[name] === undefined) {
              tellReporter(() => {
                setError(name, error);
                onError(name, error);
              });
            }
            reject(error);
          }, READ_GIVES_UP_MS)),
      );
      return Promise.race([once(), dropped, silent])
        .finally(() => {
          releases.delete(release);
          clearTimeout(timer);
        })
        .then(() => {
          if ((epoch === before && aheadSeq === aheadBefore) || holds(name, norm(options.project))) return;
          // Dropped by a reset and the store has since heard it is on another project (`reset()` and `setProject(other)` in the same turn): the gate's waiter
          // would register after the wake and wait the stuck age for an answer that came already, so the reader is told now (#4085).
          const named = norm(options.project);
          if (named !== undefined && confirmed && ahead === undefined && onProject !== undefined && onProject !== named) throw new ProjectChangedError();
          // A drop by a reset or `setProject` is the attach's, bounded by the host's events, not by anything the reader got wrong: it uses no round. A round
          // counts only when the host answered and the answer was another project's (`ahead`), the thing the cap bounds. Each read has its own host-did-not-answer time (above) and
          // its own 5 s wait at the gate, and each attach or confirmed retry starts a new read, so a reader is bounded from the last such event (about 20 s when no news
          // comes), not from its start. With foreign answers the rounds add up (three of them) and then it resolves with nothing held (#4085).
          const answeredForeign = epoch === before;
          if (answeredForeign && round >= 2) return;
          return readUntilKept(name, options, once, answeredForeign ? round + 1 : round);
        });
    };
    // A reader that waits for nothing starts its read in the same turn, as every reader did before the gate.
    const waiting = gate(norm(options.project));
    return waiting ? waiting.then(start) : start();
  }

  /**
   * One read of a slot for a caller, single-flight (#4202): the read in flight is the record's lock, and a caller that arrives while it is out waits for it
   * and takes its answer, failure included. The lock ends with the read. Every caller, the one that started the read too, stops waiting for it once it is as
   * old as the stuck age without an answer, and the callers that stopped share one read that replaces it (the older read stays in the race, so a slow read
   * that answers first still serves them): a host that never answers does not wedge the next read, and a read another caller's replacement filled is
   * everyone's answer. A gap read (one that began before the host's answer to an attach was heard) is let go sooner: `graceOf` (twice what a read of
   * the slot took last, at least a second) after the news is
   * heard, so its readers are not held for the stuck age by a read that will never answer. A `fresh` caller (a `load`: it wants what the host holds now) does
   * not take a read that began before a change was announced (`again`): it reads once more, and callers after it join that one. An `afterWrite` caller
   * (a write the caller made and nothing announced) never takes a read that began before the call at all, except an `afterWrite` read begun in the same tick (`Flight.sameTick`: no write can have completed between the two calls, so they make one read). A read that was `DISCARDED` is read again. A reset
   * ends the call (the caller reads again for the project it is on), and so does the give-up time. A read that a newer read superseded (a reset, or a read after a
   * write) resolves its callers with success and the slot holds what the newer read writes: that is intended, the callers read the state after the call.
   */
  async function readOnce(name: keyof R & string, fresh: boolean, afterWrite = false): Promise<Error | undefined> {
    const mine = epoch;
    const giveUp = Date.now() + READ_GIVES_UP_MS;
    const begin = (replacing = false, after = false): Flight => {
      if (replacing) replacements.add(name);
      if (after) afterWrites.add(name);
      void attempt(name);
      const flight = flights.get(name)!;
      if (after) {
        flight.sameTick = true;
        setTimeout(() => {
          flight.sameTick = false;
        }, 0);
      }
      return flight;
    };
    const joinableAfterWrite = (): Flight | undefined => {
      const flight = flights.get(name);
      return flight?.sameTick && young(flight.at) && !again.has(name) ? flight : undefined;
    };
    const joinable = (): Flight | undefined => {
      const flight = flights.get(name);
      return flight && young(flight.at) && !(fresh && again.has(name)) ? flight : undefined;
    };
    // The reads this caller waits for, newest last: a read it stopped waiting for stays in the race (a read slower than the stuck age is not lost), and one that
    // fails while another is out is not the answer (the first good answer wins; the caller fails with the last failure when none is left).
    let waiting: Flight[] = [afterWrite ? (joinableAfterWrite() ?? begin(false, true)) : (joinable() ?? begin())];
    for (;;) {
      const stops: Array<() => void> = [];
      const latest = waiting[waiting.length - 1]!;
      const stale = new Promise<typeof STALE>((resolve) => {
        if (latest.next) return; // already replaced: waited for as long as the give-up time
        const timer = setTimeout(() => resolve(STALE), Math.max(0, STUCK_READ_MS - (Date.now() - latest.at)));
        stops.push(() => clearTimeout(timer));
        if (!latest.gap) return;
        const arm = () => {
          const timer2 = setTimeout(() => resolve(STALE), Math.max(0, graceOf(name) - (Date.now() - (newsAt ?? Date.now()))));
          stops.push(() => clearTimeout(timer2));
        };
        if (newsAt !== undefined) arm();
        else {
          newsWaiters.add(arm);
          stops.push(() => void newsWaiters.delete(arm));
        }
      });
      const answered = await Promise.race([...waiting.map((flight) => flight.promise.then((outcome) => ({ flight, outcome }))), stale]);
      stops.forEach((stop) => stop());
      if (epoch !== mine) return undefined;
      if (Date.now() >= giveUp) return new Error('The host did not answer.');
      if (answered === STALE) {
        const newer = flights.get(name);
        latest.next ??= newer && newer !== latest && young(newer.at) ? newer : begin(true);
        waiting = [...waiting, latest.next];
        continue;
      }
      const { flight, outcome } = answered;
      if (outcome === DISCARDED) waiting = [joinable() ?? begin()];
      else if (outcome instanceof Error && waiting.length > 1) waiting = waiting.filter((other) => other !== flight);
      else return outcome as Error | undefined; // not discarded here
    }
  }

  function load(name: keyof R & string, options: LoadOptions = {}): Promise<void> {
    return readUntilKept(name, options, async () => {
      const error = await readOnce(name, true, options.afterWrite);
      if (error) throw error;
    });
  }

  // A burst of events (a sync that updates many times, a write and the event it raises) is one read in flight and at most one trailing read: what the slot
  // holds is read after the last of them, and the ones between add nothing. A read that is out longer than the stuck age does not hold the next one back.
  function refresh(name: keyof R & string): void {
    const flight = flights.get(name);
    if (flight && young(flight.at)) {
      again.add(name);
      return;
    }
    void attempt(name);
  }

  // The reads of a slot that a settled `ensure` waits for: the one in flight and the read an event queued behind it (`again`), each for at most as long as the
  // store would still join it (`STUCK_READ_MS` from its start), so a read that never answers does not hold the caller. The last one's failure is the caller's.
  async function waitForReads(name: keyof R & string): Promise<void> {
    let failed: Error | undefined;
    for (let reads = 0; reads < 3; reads += 1) {
      const flight = flights.get(name);
      if (!flight || !young(flight.at)) break;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const left = new Promise<undefined>((resolve) => (timer = setTimeout(() => resolve(undefined), Math.max(0, STUCK_READ_MS - (Date.now() - flight.at)))));
      const outcome = await Promise.race([flight.promise, left]);
      // A discarded read answers nothing for this caller; its readers read again, and the next ensure or event reads that one (this caller does not wait for it).
      failed = outcome === DISCARDED ? undefined : outcome;
      clearTimeout(timer);
      // The read an event queued behind this one starts as this one ends.
      await Promise.resolve();
    }
    if (failed) throw failed;
  }

  // An `ensure` is `readOnce` unless the slot holds a value for the reader: callers that mount together share the one read in flight there.
  function ensureOnce(name: keyof R & string, options: ReadOptions & { settled?: boolean }): Promise<void> {
    if (holds(name, norm(options.project))) return options.settled ? waitForReads(name) : Promise.resolve();
    return readOnce(name, false).then((error) => {
      if (error) throw error;
    });
  }
  const ensure = (name: keyof R & string, options: ReadOptions & { settled?: boolean } = {}) => readUntilKept(name, options, () => ensureOnce(name, options));

  /** Empties what is held and drops the reads in flight. */
  function clearHeld() {
    epoch += 1;
    releases.forEach((release) => release());
    releases.clear();
    applied.clear();
    flights.clear();
    again.clear();
    pendingReads.clear();
    held.clear();
    // `floors`, `goodSeq` and `requests` are kept on purpose: they are counters that a read outliving the reset compares itself against, and the epoch already drops it.
    holdTimers.forEach((timer) => clearTimeout(timer));
    holdTimers.clear();
    owners.clear();
    unsure.clear();
    unconfirmedReads.clear();
    keyedUnsure = false;
    caches.forEach((cache) => cache.clear());
    state = empty;
    emit();
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    ensure,
    keyed(name) {
      const cache = caches.get(name);
      if (!cache) throw new Error(`studio: no keyed cache named ${name}`);
      return cache;
    },
    publish(topic) {
      for (const name of Object.keys(registry) as Array<keyof R & string>) if (registry[name]!.topics?.includes(topic)) refresh(name);
      for (const [name, config] of keyedConfigs) if (config.topics?.includes(topic)) caches.get(name)!.invalidate();
    },
    start() {
      const byEvent = new Map<string, Array<keyof R & string>>();
      const onFocus: Array<keyof R & string> = [];
      for (const name of Object.keys(registry) as Array<keyof R & string>) {
        const config = registry[name]!;
        for (const event of config.events ?? []) byEvent.set(event, [...(byEvent.get(event) ?? []), name]);
        if (config.refreshOnFocus) onFocus.push(name);
      }
      // A keyed cache listens for the same events, topics and focus as a slot, and marks what it holds stale (the next ensure reads it again behind it).
      const keyedByEvent = new Map<string, string[]>();
      const keyedOnFocus: string[] = [];
      for (const [name, config] of keyedConfigs) {
        for (const event of config.events ?? []) keyedByEvent.set(event, [...(keyedByEvent.get(event) ?? []), name]);
        if (config.refreshOnFocus) keyedOnFocus.push(name);
      }
      const stops = [...byEvent].map(([event, names]) => subscribeEvent(event, () => names.forEach(refresh)));
      for (const [event, names] of keyedByEvent) stops.push(subscribeEvent(event, () => names.forEach((name) => caches.get(name)!.invalidate())));
      if (onFocus.length > 0) stops.push(subscribeFocus(() => onFocus.forEach(refresh)));
      if (keyedOnFocus.length > 0) stops.push(subscribeFocus(() => keyedOnFocus.forEach((name) => caches.get(name)!.invalidate())));
      return () => {
        stops.forEach((stop) => stop());
        clearAheadTimer();
      };
    },
    generation: () => epoch,
    reset() {
      clearHeld();
      ahead = undefined;
      clearAheadTimer();
      // The host attached a project and has not said which: readers that name theirs wait for `setProject`.
      if (onProject !== undefined) confirmed = false;
      unheard = true;
      newsAt = undefined;
      wake();
    },
    setProject(raw) {
      const folder = folderKey(raw);
      // Ending the wait for the host's answer is itself news (a write that waited for the project is applied then), even when nothing held has to be dropped.
      const wasAwaiting = unheard || ahead !== undefined;
      const changed = onProject !== undefined && onProject !== folder;
      onProject = folder;
      confirmed = true;
      unheard = false;
      ahead = undefined;
      clearAheadTimer();
      // What is held for a project other than `folder` is not served under it, whatever the store believed before: a list read from B and held while the
      // store was unconfirmed (or never told a project) stays only when the store turns out to be on B.
      const foreign = [...owners.values()].some((owner) => owner !== undefined && owner !== folder);
      // So is a value read without a stamp while unconfirmed, a read in flight that started unconfirmed, and text read then: each may be another project's (#4085).
      const doubtful = unsure.size > 0 || unconfirmedReads.size > 0 || keyedUnsure;
      if (changed || foreign || doubtful) clearHeld();
      else if (wasAwaiting) emit();
      newsAt = Date.now();
      [...newsWaiters].forEach((heard) => heard());
      wake();
    },
    project: () => onProject,
    awaitingProject: () => unheard || (ahead !== undefined && !aheadGaveUp),
    unheard: () => unheard,
    projectOf: (name) => (holds(name, undefined) ? owners.get(name) : undefined),
  };
}
