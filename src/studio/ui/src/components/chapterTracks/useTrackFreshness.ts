import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePort } from '../../ports/usePort';
import type { TracksSource, TracksStamp } from '../../api/contracts/tracks';

/**
 * When the page may trust a copy of the project's tracks and links, and when it reads them in full (#4303). This is the one place that calls `tracksStamp`
 * (`useTrackFreshness.guard.test.ts`), and the table below is the whole rule:
 *
 * | Trigger                                                  | What it does                                                                     |
 * | -------------------------------------------------------- | -------------------------------------------------------------------------------- |
 * | mount, a screen starts watching                          | a stamp check; a full read when it says changed (or the screen needs items)      |
 * | window focus or visible, the timer (5 s, 30 s with a revision) | a stamp check; a full read only when it says changed                       |
 * | `chaptersync:state`, Production's focus and mount        | a stamp check of the links (`allowLinks`)                                        |
 * | `daw_tracks_changed`                                     | a full read of the tracks, then of the links, whatever the stamp says            |
 * | the launch check (5 s after the chapter list, 60 s at most), then every TRACKS_VERIFY_MS | a full read, stamps ignored: a lying stamp converges |
 * | Refresh, a toast's Retry, Check again, a change written here, the link dialog | a full read (`force`), stamps ignored                          |
 *
 * A stamp is one the host answered BEFORE the data call it describes was issued, and kept with the answer, so a change between the two costs one more read, never a false "unchanged"; a stamp that is slow (settles after the data call was issued) is not kept for that answer, and costs one more read at the next check, not one at every tick. A copy is
 * unchanged only when the files the host reads are the ones the stamp named and REAPER stands as it did: present with the same revision, or absent where the
 * answer was the saved file's. While REAPER's heartbeat is unknown the copy stays provisional (shown, not confirmed) until an event or the next tick. A stamp
 * that fails or hangs is never a message: the copy stays provisional and the next tick asks again.
 */

/** A full read, stamps ignored, every this long while a screen watches and the window is visible: the end of a lying stamp. */
export const TRACKS_VERIFY_MS = 300_000;
/** The launch check waits this long after the chapter list first answered (the page's busiest moment is over) ... */
export const LAUNCH_CHECK_DELAY_MS = 5_000;
/** ... and runs at the latest this long after the page mounted, answered or not. */
export const LAUNCH_CHECK_LATEST_MS = 60_000;
/** A stamp call unanswered after this long is given up for this check. */
export const STAMP_LIMIT_MS = 10_000;
/** An unforced read waits at most this long for the stamp to settle before it issues its data call, then goes without one. */
/** A stamp that settled this recently is the one a read about to start keeps: a check of the same tick (`allow`) has just asked, so the read does not ask again. */
export const STAMP_REUSE_MS = 100;
export const STAMP_SETTLE_MS = 300;
/** How often the full-read clock is looked at. */
const VERIFY_TICK_MS = 5_000;

export type Verdict = 'current' | 'changed' | 'provisional';

/** What a held answer was read against. `source` and `revision` are the tracks answer's own; links keep the stamp alone. */
export type Held = { stamp: TracksStamp | null; source?: TracksSource; revision?: string };
export type HeldParts = { tracks?: Held; links?: Held };

/** Whether the part held is still what the host would answer now: the table above, as a function. A part held with no stamp (an older host, a failed stamp) has no basis and is changed. */
export function verdictOf(part: 'tracks' | 'links', held: Held | undefined, now: TracksStamp): Verdict {
  if (!held?.stamp) return 'changed';
  if (held.stamp.saved !== now.saved) return 'changed';
  if (now.live === 'unknown') return 'provisional';
  if (part === 'tracks') {
    return now.live === 'present'
      ? held.source === 'live' && held.revision === now.revision
        ? 'current'
        : 'changed'
      : held.source === 'saved'
        ? 'current'
        : 'changed';
  }
  return now.live === 'present'
    ? held.stamp.live === 'present' && held.stamp.revision === now.revision
      ? 'current'
      : 'changed'
    : held.stamp.live === 'absent'
      ? 'current'
      : 'changed';
}

/** The stamp, or null when the host has no such binding (an older host), it failed or it did not answer in STAMP_LIMIT_MS. */
function readStamp(call: () => Promise<TracksStamp>, settled: { stamp?: TracksStamp | null }): Promise<TracksStamp | null> {
  let timer = 0;
  const limit = new Promise<null>((resolve) => {
    timer = window.setTimeout(() => resolve(null), STAMP_LIMIT_MS);
  });
  let asked: Promise<TracksStamp | null>;
  try {
    // The settle is noted the moment the host's own answer comes, ahead of the limit's race, so its order against the data's answer is the host's.
    asked = call().then(
      (stamp) => (settled.stamp = stamp),
      () => (settled.stamp = null),
    );
  } catch {
    settled.stamp = null;
    asked = Promise.resolve(null);
  }
  return Promise.race([asked, limit]).finally(() => window.clearTimeout(timer));
}

/** What `startStamp` gives: call it when the data answered for the stamp; `at` is how many times each part had been doubted when the read started (pass it to `read`). */
export type Stamper = (() => Promise<TracksStamp | null>) & { at: { tracks: number; links: number } };

export type Freshness = {
  /** The stamp to keep with the answer of the read about to start, or null (never an error). */
  takeStamp: () => Promise<TracksStamp | null>;
  /**
   * Called when a read's data call is issued: the stamp to keep with its answer is the newest the host had answered BEFORE that moment (null when it had answered none), and a
   * new stamp is asked now for the read after. Returns what the caller calls when the data answered. The data call never waits for a stamp here: an unforced read awaits `settle` before calling this.
   */
  startStamp: () => Stamper;
  /**
   * Resolves when the stamp call in flight (or a fresh one) has settled, or after STAMP_SETTLE_MS, whichever is first; never rejects. An UNFORCED read (launch, focus, timer,
   * a screen starting to watch) awaits it before it issues its data call, so the stamp it keeps settled before that call; a forced read (a press, an event, a write) never calls it.
   */
  settle: () => Promise<void>;
  /** Keeps what an answer was read against. */
  hold: (part: 'tracks' | 'links', held: Held) => void;
  /** Whether an automatic read of the part is due: true with nothing held (or held with no stamp) and when the stamp says changed; false when it says current or cannot say. */
  allow: (part: 'tracks' | 'links') => Promise<boolean>;
  /** Whether the links held are what a read taken at `stamp` would give (the tracks just answered at it): a links read after the tracks is needed only when not. */
  linksCurrentAt: (stamp: TracksStamp | null) => boolean;
  /** Something happened that may have changed the part (a track-list event) and its read has not answered: it is no longer proved current. */
  doubt: (part: 'tracks' | 'links') => void;
  /**
   * A read of the part answered in full: that part is confirmed now, and the full-read clock restarts. A read that started before the part was last doubted (`at`, from its
   * `startStamp`) does not confirm: the event that doubted it came after what that read saw.
   */
  read: (part: 'tracks' | 'links', at?: Stamper['at']) => void;
};

/**
 * The stamp, the held answers and the two full-read timers of the shared chapter-track state. `watching` is that a screen asks for the state and the window is
 * visible; `chaptersAnswered` is that the chapter list answered (the launch check waits for it); `launchCheck` is whether a copy is waiting to be proved,
 * and `verify` the full read both timers call.
 */
export function useTrackFreshness({
  initial,
  watching,
  chaptersAnswered,
  launchCheck,
  verify,
  onLinksChanged,
}: {
  initial: HeldParts;
  watching: boolean;
  chaptersAnswered: boolean;
  launchCheck: boolean;
  verify: () => void;
  /** The stamp that proved the tracks current says the links held changed: the links are read now (the tracks check is the only one a quiet page runs). */
  onLinksChanged?: () => void;
}): { freshness: Freshness; confirmedAt: number | null } {
  const tracks = usePort('tracks');
  const held = useRef<HeldParts>(initial);
  // Confirmation is per part: the copy reads as confirmed only when every part it holds has been proved current or read again this run, so a links answer never
  // vouches for tracks that were judged changed and are not read yet. A later check that says changed or provisional takes the part's confirmation back.
  const required = useRef<('tracks' | 'links')[]>((['tracks', 'links'] as const).filter((part) => !!initial[part]));
  const [confirmed, setConfirmed] = useState<{ tracks: number | null; links: number | null }>({ tracks: null, links: null });
  const confirmedAt = useMemo(() => {
    const parts = required.current.length > 0 ? required.current : (['tracks', 'links'] as const);
    const times = parts.map((part) => confirmed[part]);
    return times.every((time) => time !== null) ? Math.max(...(times as number[])) : null;
  }, [confirmed]);
  const setPart = useCallback(
    (part: 'tracks' | 'links', at: number | null) => setConfirmed((previous) => (previous[part] === at ? previous : { ...previous, [part]: at })),
    [],
  );
  // The monotonic time (performance.now, which a clock set back or forward does not move) of the last full read of the TRACKS asked for, answered or not. The links have no
  // clock of their own: a forced read of the links alone (a press on another screen, a change written) must not push the tracks' verify back.
  const lastFull = useRef(performance.now());
  const onLinksChangedRef = useRef(onLinksChanged);
  onLinksChangedRef.current = onLinksChanged;
  // The newest check of each part: an older one that answers late leaves the answer to it.
  const latest = useRef({ tracks: 0, links: 0 });

  // One stamp call is out at a time: a host that does not answer one is not asked another by every read, and each caller shares the answer (or the limit) of the one in flight.
  const stampOut = useRef<{ promise: Promise<TracksStamp | null>; settled: { stamp?: TracksStamp | null } } | null>(null);
  // The newest stamp the host has answered, whenever it did. It is what a read that starts now may keep with its answer: it settled before the read's data call was issued.
  const lastStamp = useRef<TracksStamp | null>(null);
  const lastStampAt = useRef(-Infinity);
  const verifyRef = useRef(verify);
  verifyRef.current = verify;
  // How many times each part was doubted (a track-list event): a read that started before the last one, and a check still waiting for its stamp, do not confirm it.
  const doubts = useRef({ tracks: 0, links: 0 });
  const takeStamp = useCallback(() => {
    if (!stampOut.current) {
      const settled: { stamp?: TracksStamp | null } = {};
      const promise = readStamp(() => tracks.tracksStamp(), settled);
      const entry = { promise, settled };
      stampOut.current = entry;
      void promise.then((stamp) => {
        if (stampOut.current === entry) stampOut.current = null;
        if (!stamp) return;
        lastStamp.current = stamp;
        lastStampAt.current = performance.now();
      });
    }
    return stampOut.current.promise;
  }, [tracks]);
  const settle = useCallback(
    () =>
      new Promise<void>((resolve) => {
        // A stamp the check of this same tick just got settled before the data call is issued: it is the one to keep, with nothing to wait for.
        if (lastStamp.current && performance.now() - lastStampAt.current < STAMP_REUSE_MS) return resolve();
        const timer = window.setTimeout(resolve, STAMP_SETTLE_MS);
        void takeStamp().then(() => {
          window.clearTimeout(timer);
          resolve();
        });
      }),
    [takeStamp],
  );
  const startStamp = useCallback(() => {
    // Only a stamp that settled BEFORE the data call is issued is a lower bound of what the data shows (the host's state at the stamp is never newer than the data's, so a change between
    // the two shows as "changed" at the next check). One that settles while the data is out may have been taken after the data was, and would vouch for a state the data does not
    // show, however many equal stamps follow it: it is not kept. The read costs one more check, never a false "unchanged". A new stamp is asked now for the read after this one.
    const before = lastStamp.current;
    void takeStamp();
    return Object.assign(() => Promise.resolve(before), { at: { ...doubts.current } });
  }, [takeStamp]);
  const hold = useCallback((part: 'tracks' | 'links', value: Held) => {
    held.current = { ...held.current, [part]: value };
  }, []);
  const doubt = useCallback(
    (part: 'tracks' | 'links') => {
      doubts.current[part] += 1;
      // A check of the part that is waiting for its stamp is the newest no more: it must not confirm what the event doubted.
      latest.current[part] += 1;
      setPart(part, null);
    },
    [setPart],
  );
  const read = useCallback(
    (part: 'tracks' | 'links', at?: { tracks: number; links: number }) => {
      if (part === 'tracks') lastFull.current = performance.now();
      if (at && at[part] !== doubts.current[part]) return;
      setPart(part, Date.now());
    },
    [setPart],
  );
  const allow = useCallback(
    async (part: 'tracks' | 'links') => {
      const mine = held.current[part];
      // Nothing held, or held with no stamp (an older host): the read of stage A, as before there was a copy.
      if (!mine?.stamp) return true;
      const check = ++latest.current[part];
      const now = await takeStamp();
      // The stamp could not be read: the held answer stays provisional and the next tick asks again.
      if (!now || check !== latest.current[part]) return false;
      const verdict = verdictOf(part, held.current[part], now);
      setPart(part, verdict === 'current' ? Date.now() : null);
      // The tracks proved current at this stamp prove the links too when they are held and say so (a part left provisional while REAPER's heartbeat was unknown would
      // otherwise wait for the launch check), and a links part that changed is read now.
      if (part === 'tracks' && verdict === 'current' && held.current.links?.stamp) {
        const linksVerdict = verdictOf('links', held.current.links, now);
        if (linksVerdict === 'current') setPart('links', Date.now());
        else if (linksVerdict === 'changed') onLinksChangedRef.current?.();
      }
      return verdict === 'changed';
    },
    [takeStamp, setPart],
  );
  const linksCurrentAt = useCallback((stamp: TracksStamp | null) => !!stamp && verdictOf('links', held.current.links, stamp) === 'current', []);

  // The launch check: once, 5 s after the chapter list answered and at most 60 s after mount, while a screen watches and the window is visible. Both waits are counted
  // on the monotonic clock: a system clock set back after mount must not push the check out to the next verify.
  const launched = useRef(false);
  const mountedAt = useRef(performance.now());
  const answeredAt = useRef<number | null>(null);
  if (chaptersAnswered && answeredAt.current === null) answeredAt.current = performance.now();
  useEffect(() => {
    if (!watching || !launchCheck || launched.current) return;
    const due = Math.min((answeredAt.current ?? Infinity) + LAUNCH_CHECK_DELAY_MS, mountedAt.current + LAUNCH_CHECK_LATEST_MS);
    let timer = 0;
    const run = () => {
      if (launched.current || document.visibilityState !== 'visible') return;
      // A timer can fire a moment before the deadline on the monotonic clock: the deadline is looked at again, never taken from the one timeout.
      if (performance.now() < due) {
        window.clearTimeout(timer);
        timer = window.setTimeout(run, Math.max(1, Math.ceil(due - performance.now())));
        return;
      }
      launched.current = true;
      lastFull.current = performance.now();
      verifyRef.current();
    };
    // A hidden window runs it when it is shown again.
    timer = window.setTimeout(run, Math.max(0, due - performance.now()));
    document.addEventListener('visibilitychange', run);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', run);
    };
  }, [watching, launchCheck, chaptersAnswered]);
  // A full read at least every TRACKS_VERIFY_MS of the time since the last one asked for, while a screen watches and the window is visible: the clock is the last full read's,
  // so a screen leaving and coming back (`watching` flipping) does not start the wait again.
  useEffect(() => {
    if (!watching) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || performance.now() - lastFull.current < TRACKS_VERIFY_MS) return;
      lastFull.current = performance.now();
      verifyRef.current();
    }, VERIFY_TICK_MS);
    return () => window.clearInterval(timer);
  }, [watching]);

  const freshness = useMemo(
    () => ({ takeStamp, startStamp, settle, hold, allow, linksCurrentAt, read, doubt }),
    [takeStamp, startStamp, settle, hold, allow, linksCurrentAt, read, doubt],
  );
  // When this run last proved what is held current, or a real read answered (Unix ms); null before either. A state of its own, so a check that finds nothing changed
  // does not make the stable `freshness` a new object.
  return { freshness, confirmedAt };
}
