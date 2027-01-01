import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cutHostWords } from '../chapterTracks/chapterLink';
import { apiErrorMessage } from '../../api/errorMessage';
import type { TracksLive, TracksProject, TracksSavedReason, TracksSource, TracksStamp } from '../../api/contracts/tracks';
import type { Stamper } from '../chapterTracks/useTrackFreshness';
import { usePort } from '../../ports/usePort';
import { overlay } from '../../overlay/overlayService';
import type { Notify } from '../primitives/Toast';
import { SAID_AFTER, useUnreadReport } from '../layout/useReadAgain';
import { withBalancedIsolates } from '../../visibleText';

/** How often the panel reads REAPER's tracks again while the window is visible and REAPER reports no track-list revision (an older bridge
 * script, REAPER not answering, the saved file's tracks). With a revision the track list changes only with `daw_tracks_changed`, and the timer reads every LIVE_TRACKS_SAVED_POLL_MS. */
export const LIVE_TRACKS_POLL_MS = 5_000;
/** While REAPER reports a revision the timer reads only this often: a save in REAPER changes what the list shows from the .rpp (items, colour, mute, solo) and sends no event. */
export const LIVE_TRACKS_SAVED_POLL_MS = 30_000;
/** The longest the timer waits between reads while REAPER does not answer: each failed automatic read doubles the wait (5 s, 10 s, 20 s, 40 s, then this), a good read ends it.
 * The wait is counted in timer ticks, so a clock set back or forward changes nothing, and it is about this long from the failure: the read's own time (up to
 * LIVE_TRACKS_ABANDON_MS) and the tick's phase come on top. */
export const LIVE_TRACKS_BACKOFF_MAX_MS = 60_000;

/** The wait after the n-th read in a row that failed or was given up: the poll doubled each time (5 s, 10 s, ...), up to LIVE_TRACKS_BACKOFF_MAX_MS. */
export const liveTracksBackoffMs = (n: number): number => Math.min(LIVE_TRACKS_POLL_MS * 2 ** Math.min(n - 1, 10), LIVE_TRACKS_BACKOFF_MAX_MS);
/** The topic of a tracks read's toast: a read's answer replaces the failure (or the earlier answer) it follows, so two opposite messages never stand together (#3339). */
export const TRACKS_READ_TOPIC = 'tracks-read';

/** How long one read may go unanswered before it is abandoned: not a failure and never a message, only a read that never returns (a lost binding)
 * giving up its place so the next one can run, on the backoff. A slow read is in flight, not an error (#4303): the host gives REAPER 7 s
 * (tracksLiveTimeout in tracks_live.go) and answers a silent REAPER as the saved project, so a read this late means the host was busy, and the page
 * keeps what it shows and waits. This must stay above that wait with room for the saved file's parse and the binding's own trip
 * (`useLiveTracks.guard.test.ts`). */
export const LIVE_TRACKS_ABANDON_MS = 60_000;

/**
 * What the shared state injects so a copy of the tracks can stand in for a read (#4303; `useTrackFreshness`): the automatic reads that come from the window or the timer
 * ask `allow` first; a press, a changed read key and `daw_tracks_changed` are never asked. `before` asks for the stamp before the read's data and gives what to call when the data answered (kept with the answer by
 * `answered`), and `heard` says an event arrived, so the links are read after it whatever their stamp says.
 */
export type LiveGate = {
  allow: () => Promise<boolean>;
  before: () => Stamper;
  /** Bounded wait for the stamp to settle: an unforced read awaits it before its data call is issued (a forced one never does). */
  settle: () => Promise<void>;
  answered: (answer: TracksLive, stamp: TracksStamp | null, at?: Stamper['at']) => void;
  heard: () => void;
};

export type LiveTracks = {
  /** What is shown is the saved project, painted on a first launch while the first live read is out (#4327): provisional, as a copy being checked is. */
  savedOnly?: true;
  /** The project's tracks from the last read that answered; undefined before the first. */
  project?: TracksProject;
  /** Where they came from: REAPER now, or the saved project file. */
  source?: TracksSource;
  /** Why they are the saved file's, and the host's sentence for it; empty for REAPER's own list. */
  reason: TracksSavedReason | '';
  message: string;
  /** When the last read answered (Unix ms); null before the first. */
  readAt: number | null;
  /** A read is in flight. */
  busy: boolean;
  /** No read has answered and one was given up (`LIVE_TRACKS_ABANDON_MS`): nothing is said of it, and no link is judged on it. */
  unanswered?: true;
  /** A read the narrator asked for (Refresh) is in flight; the timer's and focus's reads are not shown as busy. */
  refreshing: boolean;
  /** The last read carried REAPER's track-list revision, so a change arrives as `daw_tracks_changed` and a page that polls for the DAW's state may poll less. */
  following: boolean;
  /** The last read failed after a good one: the tracks shown are from `readAt` and may not be what REAPER has now. */
  stale: boolean;
  /** Why the last read failed; empty when it did not. */
  error: string;
  /** Reads the tracks now (the Refresh button, a toast's Retry). */
  refresh: () => void;
  /** Reads now like `refresh` and answers the project, or `failed` when the read failed (its own toast says so); neither when no live read applies (Audacity's project, or a newer read replaced this one). */
  recheck: () => Promise<{ project?: TracksProject; source?: TracksSource; failed: boolean }>;
  /** Reads the tracks now as the timer does: not a press, so no spinner, and a failure is the run's one toast (a changed read key). `answered` is told what `recheck` would answer, for a caller that must act when the read gave nothing. */
  reread: (answered?: (answer: { project?: TracksProject; source?: TracksSource; failed: boolean }) => void) => void;
  /** Reads the tracks unless a read is already in flight, which it then shares (the Link chapters dialog opening). */
  join: () => void;
  /** The tracks shown are a copy from an earlier run (`readAt` is null): when it was read, and when this run last proved it current (null: not yet, it is being checked). */
  copy?: { at: number; confirmedAt: number | null };
};

/** A read given up after LIVE_TRACKS_ABANDON_MS: the host's binding never returned. It is no failure the narrator is told about. */
export class AbandonedRead extends Error {}
/** An unforced read that was waiting for its stamp when nothing wanted the tracks any more: its data call is never issued, and it is no failure. */
export class LeftRead extends Error {}

/**
 * `read`, or an AbandonedRead once LIVE_TRACKS_ABANDON_MS passes with no answer; what the caller does with the late answer is its own (a reader keeps it unless a newer
 * read has answered). `stop` ends the wait for a caller that has gone (its effect cleaned up): the limit's timer is cleared and the race simply never settles.
 */
export function untilAbandoned<T>(read: Promise<T>, stop?: AbortSignal): Promise<T> {
  let timer = 0;
  const limit = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new AbandonedRead('The read took too long and was stopped.')), LIVE_TRACKS_ABANDON_MS);
    stop?.addEventListener('abort', () => window.clearTimeout(timer), { once: true });
  });
  return Promise.race([read, limit]).finally(() => window.clearTimeout(timer));
}

/**
 * The engine panel's one reader of the project's tracks (#2840): REAPER's track list now when REAPER has the linked project open, else the
 * saved .rpp with why (`TracksLive`). It reads when the panel opens and when `readKey` changes (the linked file, Check again), on window
 * focus, on `refresh`, and when REAPER's track list changes: on `daw_tracks_changed` while the last read carried a revision, else every
 * LIVE_TRACKS_POLL_MS while the window is visible (every LIVE_TRACKS_SAVED_POLL_MS with a revision, for a save in REAPER). A newer read always wins: an older one that answers late is
 * dropped, and an automatic read waits while one is in flight. A read still out is `busy`, never a failure; one unanswered after
 * LIVE_TRACKS_ABANDON_MS is given up silently (its answer, if it comes later, still counts until a newer read has answered) and the poll goes on, less often while it keeps not answering (LIVE_TRACKS_BACKOFF_MAX_MS). A failure (the read
 * rejected) of a press is said at once; an automatic one is read again by the timer, and said only once those reads have failed too (`useUnreadReport`). After a good read the
 * tracks are kept and marked stale. Disabled (an Audacity project, whose tracks come from its snapshot), it never reads.
 */
export function useLiveTracks({
  enabled,
  readKey,
  notify,
  gate,
  seedRevision = '',
}: {
  enabled: boolean;
  readKey: unknown;
  notify: Notify;
  gate?: LiveGate;
  /** The revision of the copy the page started from (`useTrackFreshness`): known, the timer asks only every LIVE_TRACKS_SAVED_POLL_MS until a read says otherwise. */
  seedRevision?: string;
}): LiveTracks {
  const tracks = usePort('tracks');
  const [state, setState] = useState<Omit<LiveTracks, 'refresh' | 'recheck' | 'reread' | 'join' | 'busy' | 'refreshing'>>({
    reason: '',
    message: '',
    readAt: null,
    stale: false,
    error: '',
    following: false,
  });
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // The newest read the narrator asked for, so its button stops spinning when that read ends.
  const pressedRead = useRef(0);
  // The newest read's number: an answer for any other is an older read answering late.
  const latest = useRef(0);
  // The newest read whose answer is shown: a given-up read that answers late is applied only while no newer read has answered.
  const appliedRead = useRef(0);
  // The newest read's answer: a press that a newer read took over resolves with it, so it still gets its answer (#3339).
  const newest = useRef<Promise<{ project?: TracksProject; source?: TracksSource; failed: boolean }>>(undefined);
  const inFlight = useRef(0);
  const mounted = useRef(true);
  // Whether the last read failed: the timer and the window then read without asking the gate, which holds only what an earlier read proved.
  const failing = useRef(false);
  // A press no read has answered yet: a newer read that takes it over and fails says so for it.
  const pressOwed = useRef(false);
  // Automatic reads that failed since the last good one: said once the app's own reads have failed too.
  const [failedReads, setFailedReads] = useState(0);
  // The message a failed press raised, until a read works: it stands for the failure, so the app does not say it a second time.
  const [pressSaid, setPressSaid] = useState('');
  const pressSaidRef = useRef('');
  pressSaidRef.current = pressSaid;
  // Consecutive automatic reads that failed, and the timer ticks still to let pass before it reads again (not focus, Refresh or a new read key): a
  // REAPER that is closed or stalled costs each read up to its limit, so the timer asks less often until it answers (#3647). A failed press does
  // not count: the narrator pressing Retry must not lengthen the wait for the first automatic read after REAPER is back.
  const failures = useRef(0);
  const skipTicks = useRef(0);
  const hasProject = useRef(false);
  // The track-list revision the list shown was read at; '' is none known (no read yet, a failed read, the saved file, an older script), and
  // the timer reads. `heard` is that an event arrived during a read: the read may have left before the change, so one more follows it.
  const revision = useRef(seedRevision);
  const heard = useRef(false);
  // Timer ticks since the last read while a revision is held (LIVE_TRACKS_SAVED_POLL_MS).
  const quiet = useRef(0);
  const readRef = useRef<() => void>(() => {});
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const refreshRef = useRef<() => void>(() => {});
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const read = useCallback(
    (force: boolean, pressed: boolean, settle = false): Promise<{ project?: TracksProject; source?: TracksSource; failed: boolean }> => {
      if (!enabled || (!force && inFlight.current > 0)) return Promise.resolve({ failed: false });
      const id = ++latest.current;
      inFlight.current += 1;
      setBusy(true);
      if (pressed) {
        pressOwed.current = true;
        pressedRead.current = id;
        setRefreshing(true);
        // A press answers the notice about the read before it: the failure's toast (or the last answer's) goes the moment the new read starts, as the toast's own Retry
        // does, so the status line's "Refreshing…" never stands beside a failure it has superseded. The read's own end says the next thing, on the same topic.
        overlay.dismissTopic(TRACKS_READ_TOPIC);
        setFailedReads(0);
      }
      // The stamp is asked for before the data it will describe, and kept with the answer when it comes in time: the data call never waits for it, so a
      // stamp that is slow or never answers delays no read (a press, an event), and a stamp is never newer than the answer it is kept with.
      const before = gateRef.current;
      // An unforced read (the launch, the window, the timer, a screen starting to watch) lets the stamp settle first (bounded), so the first read of a launch keeps one.
      let stampOf: Stamper | undefined;
      const issue = () => {
        stampOf = before?.before();
        return tracks.tracksLive();
      };
      // A forced read issues its data call at once, in the same turn.
      const issueIfWanted = () => {
        // The stamp's wait may outlast the screen that asked for the read: nothing is read for nobody.
        if (!enabledRef.current || !mounted.current) throw new LeftRead('Nothing wants the tracks any more.');
        return issue();
      };
      const asked = (settle && before ? before.settle().then(issueIfWanted) : issue()).then(async (answer) => ({
        answer,
        stamp: stampOf ? await stampOf() : null,
      }));
      const apply = ({ answer, stamp }: Awaited<typeof asked>) => {
        appliedRead.current = id;
        before?.answered(answer, stamp, stampOf?.at);
        failing.current = false;
        pressOwed.current = false;
        setFailedReads(0);
        if (pressSaidRef.current) {
          overlay
            .getSnapshot()
            .toasts.filter((toast) => toast.topic === TRACKS_READ_TOPIC && toast.text === pressSaidRef.current)
            .forEach((toast) => overlay.dismissToast(toast.id));
          setPressSaid('');
        }
        failures.current = 0;
        skipTicks.current = 0;
        hasProject.current = true;
        revision.current = answer.revision;
        quiet.current = 0;
        setState({
          project: answer.project,
          source: answer.source,
          reason: answer.reason,
          message: answer.message,
          readAt: Date.now(),
          stale: false,
          error: '',
          following: answer.revision !== '',
        });
        return { project: answer.project, source: answer.source, failed: false };
      };
      const run = untilAbandoned(asked)
        .then((answer) => {
          if (!mounted.current) return { failed: false };
          if (id !== latest.current) {
            // A read a newer one superseded answers for the moment it read: it is shown unless a newer read has answered, as a given-up read's late answer is.
            if (appliedRead.current < id) apply(answer);
            return newest.current ?? { failed: false };
          }
          return apply(answer);
        })
        .catch((reason: unknown) => {
          if (!mounted.current || reason instanceof LeftRead) return { failed: false };
          // A given-up read that answers late is still an answer: it is applied unless a newer read has answered (a host that is always a little over the limit converges).
          if (reason instanceof AbandonedRead)
            asked.then(
              (late) => {
                if (mounted.current && appliedRead.current < id) apply(late);
              },
              () => {},
            );
          if (id !== latest.current) return newest.current ?? { failed: false };
          // A read that never returned is given up quietly: no toast, no error line, the shown tracks stay as they are, and the timer tries again
          // on the backoff (a REAPER that does not answer costs each read its limit).
          if (reason instanceof AbandonedRead) {
            revision.current = '';
            if (!hasProject.current) setState((previous) => ({ ...previous, unanswered: true }));
            if (!pressed && !force) {
              failures.current += 1;
              skipTicks.current = liveTracksBackoffMs(failures.current) / LIVE_TRACKS_POLL_MS - 1;
            }
            return { failed: false };
          }
          if (pressOwed.current) {
            pressOwed.current = false;
            const text = `The tracks could not be read: ${cutHostWords(apiErrorMessage(reason))}`;
            setPressSaid(withBalancedIsolates(text));
            // No button: the timer and coming back to the window read again by themselves, and each page keeps its own Retry (#5046).
            notifyRef.current(text, 'error', undefined, undefined, undefined, TRACKS_READ_TOPIC);
          } else setFailedReads((count) => count + 1);
          failing.current = true;
          revision.current = '';
          if (!pressed && !force) {
            failures.current += 1;
            const ticks = liveTracksBackoffMs(failures.current) / LIVE_TRACKS_POLL_MS;
            skipTicks.current = ticks - 1;
          }
          setState((previous) => ({ ...previous, stale: hasProject.current, error: apiErrorMessage(reason), following: false }));
          return { failed: true };
        })
        .finally(() => {
          inFlight.current -= 1;
          if (!mounted.current) return;
          if (inFlight.current === 0) setBusy(false);
          if (id === pressedRead.current) setRefreshing(false);
          // The list changed while this read was out: read once more.
          if (inFlight.current > 0 || !heard.current) return;
          heard.current = false;
          readRef.current();
        });
      newest.current = run;
      return run;
    },
    [enabled, tracks],
  );

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // The ordinary reads: the window coming back and the timer ask the gate (a stamp check when a copy is held) before they read; an event reads at once.
  useEffect(() => {
    if (!enabled) return;
    const auto = (settle = false) => void read(false, false, settle);
    const checked = () => {
      const current = gateRef.current;
      if (!current || failing.current) return auto(true);
      void current.allow().then((due) => due && auto(true));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') checked();
    };
    // The timer keeps the backoff; coming back to the window (focus, visibility) is the narrator, and reads at once.
    const onTimer = () => {
      if (revision.current !== '') {
        quiet.current += 1;
        if (quiet.current < LIVE_TRACKS_SAVED_POLL_MS / LIVE_TRACKS_POLL_MS) return;
      }
      quiet.current = 0;
      if (skipTicks.current > 0) skipTicks.current -= 1;
      else onVisible();
    };
    const timer = window.setInterval(onTimer, LIVE_TRACKS_POLL_MS);
    readRef.current = () => auto(false);
    // REAPER's list changed, its revision became known or not known, or REAPER has another project with the same list: the host sends
    // the event only on a change, so each one reads. A hidden window reads when it is shown again. It is subscribed before the first stamp is read (the mount
    // read below), so a heartbeat that arrives while the stamp is out is not lost.
    const stop = tracks.subscribeTracksChanged(() => {
      gateRef.current?.heard();
      if (inFlight.current > 0) heard.current = true;
      else if (document.visibilityState === 'visible') auto(false);
    });
    window.addEventListener('focus', checked);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      stop();
      readRef.current = () => {};
      heard.current = false;
      window.removeEventListener('focus', checked);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, read, tracks]);

  // readKey has no meaning of its own: a change asks for a fresh read (another linked file, Check again). The first read, and the one when reading switches on, ask the gate.
  const lastKey = useRef(readKey);
  useEffect(() => {
    const changed = lastKey.current !== readKey;
    lastKey.current = readKey;
    const current = gateRef.current;
    if (!enabled || changed || !current) {
      void read(true, false);
      return;
    }
    let live = true;
    void current.allow().then((due) => {
      if (live && due) void read(true, false, true);
    });
    return () => {
      live = false;
    };
  }, [read, readKey, enabled]);

  // Switched off (the last watcher left): nothing hears the event any more, so the list does not claim to follow it when it is switched on again.
  useEffect(() => {
    if (enabled) return;
    setState((previous) => (previous.following ? { ...previous, following: false } : previous));
    setFailedReads(0);
    setPressSaid('');
  }, [enabled]);

  useUnreadReport(enabled && !pressSaid && failedReads > SAID_AFTER && 'the tracks', cutHostWords(state.error));

  const refresh = useCallback(() => void read(true, true), [read]);
  refreshRef.current = refresh;
  const recheck = useCallback(() => read(true, true), [read]);
  const reread = useCallback(
    (answered?: (answer: { project?: TracksProject; source?: TracksSource; failed: boolean }) => void) => void read(true, false).then(answered),
    [read],
  );
  const join = useCallback(() => void read(false, false, true), [read]);
  // One object while nothing changed, so a consumer that depends on it does not render on every render of this hook's owner.
  return useMemo(() => ({ ...state, busy, refreshing, refresh, recheck, reread, join }), [state, busy, refreshing, refresh, recheck, reread, join]);
}
