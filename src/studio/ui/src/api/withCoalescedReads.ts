import type { NarrationApi } from '../types';
import { trackHostCall } from './hostIdle';

/**
 * The host reads that may share one answer while it is on its way: each is a question about the project, the DAW or the settings that changes nothing a repeat would not (`pickupsList` flushes waiting marker states to the DAW and the list file, and `marksList` saves the one-time migration of old notes; both are idempotent and done by the first call), so two
 * identical calls made while the first is still unanswered get the first's answer (#3560). Measured on a 17 h book, 118 of the 505 host calls
 * of the eleven pages' cold loads were such repeats (the same read, the same arguments, issued by several components that mounted together).
 * The list is also what tells a read from a write: every call that is not on it may have changed the host's state, so it stops later reads joining one in
 * flight. A read left off it does that too, and the identical reads around it go to the host twice (#3715: the Proof and Pickups badges' count and the
 * recording check's state did on every page).
 * Only reads belong here: a method that changes anything a repeat would not, or whose answer must be as of the moment it is asked after another call, does not. Adding one is a deliberate edit of this list and of the test that pins it.
 * The invalidation by host events relies on the name: a handler is passed to a method named `subscribe…` (all of them are), so a new callback-taking method with another name would not move the epoch.
 */
export const COALESCED_READS: ReadonlySet<string> = new Set([
  'assetsList',
  'bookmarksList',
  'chapterSyncState',
  'chapterTrackMapList',
  'coverageState',
  'dawCapabilities',
  'dawChoice',
  'dawMeters',
  'deliveryProfiles',
  'exportState',
  'findingsList',
  'findingsSummary',
  'guideDialogueCues',
  'guideEntities',
  'guideTypes',
  'manuscriptChapters',
  'manuscriptParagraphIds',
  'manuscriptParagraphs',
  'marksList',
  'measureState',
  'packageMultiState',
  'packageState',
  'pickupsList',
  'pickupsOpenCount',
  'productionOverview',
  'productionPlan',
  'readAloudReaperState',
  'recorderState',
  'settingsForScope',
  'teleprompterState',
  'tracksList',
  'tracksStamp',
  'voiceTracksGet',
  'workspaceAlignment',
  'workspaceProjectFx',
]);

/**
 * The reads whose answer is kept after it arrives (#3658): data that changes only when this app writes it or the project changes, and that a page asks
 * for again on every mount (the settings: 3 to 8 identical calls on each page's cold load, 57 to 152 KB). A kept answer serves later reads at once
 * until something that may change it happens, then the next read goes to the host. Each is also in `COALESCED_READS`.
 *
 * Dropped by: `KEPT_WRITERS` (`saveSettings` and `creditsSetupSave`, which writes the narrator name, and the two that change the project; each when it starts and when it answers), an event of `KEPT_DROPPING_EVENTS` (project attach, project state, job end), the window being focused or shown
 * again, and `KEPT_MAX_AGE_MS` passing (a change this app did not see still shows up on the next read after that). A kept answer older than
 * `KEPT_REVALIDATE_MS` is served and then re-read in the background, so the next reader has the host's current answer (stale while revalidate).
 */
export const KEPT_READS: ReadonlySet<string> = new Set(['settingsForScope']);
/** The calls that change what a kept read answers. */
export const KEPT_WRITERS: ReadonlySet<string> = new Set(['saveSettings', 'creditsSetupSave', 'switchProject', 'createProject']);
/** The events that may mean the settings or the project changed under a page: the project attached or its state moved, or a job ended (conservative: no job writes a schema setting today). The DAW, recorder and teleprompter events say nothing about them. */
export const KEPT_DROPPING_EVENTS: ReadonlySet<string> = new Set(['subscribeProjectAttach', 'subscribeProjectState', 'subscribeJobEnded']);
export const KEPT_REVALIDATE_MS = 5_000;
export const KEPT_MAX_AGE_MS = 60_000;
type Kept = { answer: unknown; at: number; seq: number; keptEpoch: number; revalidating: number | false };

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof value === 'object' && value !== null && 'then' in value && typeof value.then === 'function';
}

type Joiner = { resolve: (answer: unknown) => void; reject: (reason: unknown) => void };
/** A read on its way: who joined it, and whether its answer has been handed out (a read asked after that is a fresh host call). */
type InFlight = { epoch: number; keptEpoch: number; at: number; joiners: Joiner[]; closed: boolean };

/** Whether value is plain JSON data whose text says exactly what it is: finite numbers, strings, booleans, null, and arrays and plain objects of those. */
function isPlainJson(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isPlainJson);
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) return Object.values(value).every(isPlainJson);
  return false;
}

/** The key of a call, or undefined when its arguments are not plain JSON (`undefined`, `NaN`, a BigInt, a Map, a cycle: the text of those is not what they are), so such a call is never shared. */
function keyOf(property: string, args: unknown[]): string | undefined {
  try {
    return args.every(isPlainJson) ? `${property}\u0000${JSON.stringify(args)}` : undefined;
  } catch {
    return undefined; // a cycle or a throwing toJSON
  }
}

/** A copy of answer for an extra caller, or answer itself when it cannot be copied (a function or a symbol in it): the call answers either way. */
function copyOf(answer: unknown): unknown {
  try {
    return structuredClone(answer);
  } catch {
    return answer;
  }
}

/**
 * The api with identical in-flight reads (`COALESCED_READS`) answered once.
 *
 * What invalidates a shared answer is anything that may have changed the host's state: every call that is not one of these reads bumps an epoch when
 * it starts and again when it answers, and so does every event a `subscribe*` handler receives after it has subscribed (a host event is the host saying its state changed)
 * and the window being focused or shown again. A read joins only a read that began in the same epoch (a kept read: the same kept epoch, and one
 * out less than `KEPT_REVALIDATE_MS`), so a read asked after a write, an event or a return to the window goes to the host. Nothing is kept once the call answers, except what
 * `KEPT_READS` names: the next call is a fresh one. A kept read is the one exception to "a read asked after a write goes to the host": it is dropped by
 * the writers in `KEPT_WRITERS` only, so a call that changes settings and is not listed there would leave a kept answer in place (the host's other
 * writes of settings belong to tools `settingsForScope` does not answer, or happen as a project opens). Each extra caller gets its own copy of the answer, so one that sorts or edits its list does not change another's.
 * A failed call rejects every caller that joined it. Calls whose arguments are not plain JSON are never shared.
 */
/** Everything that wants to hear the window coming back (focus, visibility): one pair of listeners for the page, not one per wrapper. */
const windowWatchers = new Set<() => void>();
function watchTheWindow(move: () => void): void {
  if (typeof window === 'undefined') return;
  if (windowWatchers.size === 0) {
    const moved = () => windowWatchers.forEach((watcher) => watcher());
    window.addEventListener('focus', moved);
    document.addEventListener('visibilitychange', moved);
  }
  windowWatchers.add(move);
}

export function withCoalescedReads(api: NarrationApi): NarrationApi {
  const inFlight = new Map<string, InFlight>();
  let epoch = 0;
  // What a kept read last answered, and the epoch that drops it (see KEPT_READS); it moves on the window coming back, on `KEPT_WRITERS` and on `KEPT_DROPPING_EVENTS`, not on every call as `epoch` does.
  let keptEpoch = 0;
  // Calls of `KEPT_WRITERS` started and not yet answered: a read that overlaps one may answer the value from before it commits, so it is not kept.
  let pendingKeptWrites = 0;
  // The order host reads were started in, so an older read that answers late cannot replace the kept answer of one that started after it.
  let readSeq = 0;
  const kept = new Map<string, Kept>();
  // One wrapper per method, as `withTracing` keeps: a hook that lists a method in an effect's dependencies must see the same function on every read (#3272).
  const wrappers = new Map<string, unknown>();
  watchTheWindow(() => {
    epoch += 1;
    keptEpoch += 1;
  });
  return new Proxy(api, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || typeof value !== 'function') return value;
      const cached = wrappers.get(property);
      if (cached) return cached;
      if (property.startsWith('subscribe')) {
        // The same handler gets the same wrapper, so a host that de-duplicates its listeners by identity still does.
        const wrappedHandlers = new WeakMap<object, unknown>();
        // A handler called before its subscribe call returns is handed the state as it stands (the mock does this), not told of a change.
        let replaying = false;
        const subscribing = (...args: unknown[]) => {
          const handlers = args.map((arg) => {
            if (typeof arg !== 'function') return arg;
            const known = wrappedHandlers.get(arg);
            if (known) return known;
            const guarded = (...event: unknown[]) => {
              if (!replaying) {
                epoch += 1;
                if (KEPT_DROPPING_EVENTS.has(property)) keptEpoch += 1;
              }
              return Reflect.apply(arg, undefined, event);
            };
            wrappedHandlers.set(arg, guarded);
            return guarded;
          });
          replaying = true;
          try {
            return Reflect.apply(value, target, handlers);
          } finally {
            replaying = false;
          }
        };
        wrappers.set(property, subscribing);
        return subscribing;
      }
      const read = COALESCED_READS.has(property);
      const answer = (...args: unknown[]): unknown => {
        if (!read) {
          // A write moves the epoch when it starts and again when it answers: a read that began while it ran may have been answered before it
          // committed, so one asked after it answered must not join that read.
          epoch += 1;
          const writesKept = KEPT_WRITERS.has(property);
          if (writesKept) {
            keptEpoch += 1;
            pendingKeptWrites += 1;
          }
          const finished = () => {
            epoch += 1;
            if (writesKept) {
              keptEpoch += 1;
              pendingKeptWrites -= 1;
            }
          };
          let outcome: unknown;
          try {
            outcome = Reflect.apply(value, target, args);
          } catch (failure) {
            finished(); // a write that throws at once is over
            throw failure;
          }
          // The call's own thenable, so this runs before the caller's continuation, whatever promise class it is.
          if (isThenable(outcome)) outcome.then(finished, finished);
          else finished();
          return outcome;
        }
        const key = keyOf(property, args);
        if (key === undefined) return Reflect.apply(value, target, args);
        const keeps = KEPT_READS.has(property);
        // The host read: it joins a read of the same epoch still in flight, and its answer is kept if it is a kept read and nothing that drops it happened meanwhile.
        const fresh = (): unknown => {
          const joined = inFlight.get(key);
          // A kept read joins a read of the same kept epoch (what drops a kept answer is what separates two reads), unless that read has been out longer
          // than the revalidate age: it may never answer. Any other read joins one of the same epoch.
          if (
            joined &&
            !joined.closed &&
            (keeps ? joined.keptEpoch === keptEpoch : joined.epoch === epoch) &&
            Date.now() - joined.at >= 0 &&
            Date.now() - joined.at < KEPT_REVALIDATE_MS
          ) {
            return new Promise((resolve, reject) => joined.joiners.push({ resolve, reject }));
          }
          const result: unknown = Reflect.apply(value, target, args);
          if (!isThenable(result)) return result;
          const entry: InFlight = { epoch, keptEpoch, at: Date.now(), joiners: [], closed: false };
          inFlight.set(key, entry);
          // The joiners' copies are made here, as the answer arrives and before the first caller's continuation runs: that caller gets the original,
          // so an edit it makes in place (a sort, a splice) cannot reach a copy made after it.
          const startedAt = Date.now();
          const startedKeptEpoch = keptEpoch;
          const startedDuringWrite = pendingKeptWrites > 0;
          const seq = (readSeq += 1);
          const promise = Promise.resolve(result).then(
            (answer) => {
              entry.closed = true;
              // Kept only if nothing that drops it happened while the read was on its way, and only a copy that can be made (the first caller gets the original).
              if (keeps && startedKeptEpoch === keptEpoch && !startedDuringWrite && pendingKeptWrites === 0 && (kept.get(key)?.seq ?? 0) < seq) {
                try {
                  kept.set(key, { answer: structuredClone(answer), at: startedAt, seq, keptEpoch, revalidating: false });
                } catch {
                  kept.delete(key); // an answer that cannot be copied is never shared
                }
              }
              for (const joiner of entry.joiners) joiner.resolve(copyOf(answer));
              return answer;
            },
            (failure: unknown) => {
              entry.closed = true;
              for (const joiner of entry.joiners) joiner.reject(failure);
              throw failure;
            },
          );
          const done = () => {
            if (inFlight.get(key) === entry) inFlight.delete(key);
          };
          promise.then(done, done);
          return promise;
        };
        const held = keeps ? kept.get(key) : undefined;
        const age = held ? Date.now() - held.at : 0;
        // A clock set back (a negative age) is an expired answer, not one that never ages.
        if (held && held.keptEpoch === keptEpoch && age >= 0 && age < KEPT_MAX_AGE_MS) {
          if (age >= KEPT_REVALIDATE_MS && (held.revalidating === false || Date.now() - held.revalidating >= KEPT_REVALIDATE_MS)) {
            // Serve the kept answer now and read again for the next reader. The re-read never rejects or throws into a reader, and one that does not answer
            // leaves the kept answer serving until it expires.
            held.revalidating = Date.now();
            const retry = () => {
              held.revalidating = false; // the next reader asks again
            };
            try {
              const reread = fresh();
              trackHostCall(reread);
              Promise.resolve(reread).then(undefined, retry);
            } catch {
              retry();
            }
          }
          return Promise.resolve(copyOf(held.answer));
        }
        return fresh();
      };
      const wrapper = (...args: unknown[]) => {
        const outcome = answer(...args);
        trackHostCall(outcome);
        return outcome;
      };
      wrappers.set(property, wrapper);
      return wrapper;
    },
  });
}
