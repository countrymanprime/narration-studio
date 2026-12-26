import { useCallback, useEffect, useRef, useState } from 'react';
import type { DawCapabilities, DawPosition } from '../../../api/contracts/daw';
import { dawPlayOwner } from '../../../playback/dawPlayOwner';
import { stopAndSay, stopFailedToast } from '../../../playback/stopAndSay';
import { usePort } from '../../../ports/usePort';
import { dawNameOf } from '../../engine/ShowInDaw';
import { useEditingPage } from '../script/EditingPageState';
import { EchoGuard } from './echoGuard';
import type { WordClock } from './wordClock';
import { useVisible } from './useDawPlayPosition';

/** How often the watch lease is renewed. The host asks for a lease of 6 s (transportsync.Lease), so one renewal can be lost and the stream goes on. */
export const LEASE_RENEW_MS = 3000;
/** How long a play the app started may go without a position from the DAW before the page stops and says so. */
export const SILENT_MS = 3000;
/** How long a play may be unanswered with the lease held before silence counts: past the host's own wait for it (3 s and 20 s more), so
 * only a call that never comes back ends here. */
export const ANSWER_OWED_MS = 26_000;
/** How often the DAW's play head is carried on between two of its readings, so the lit word advances word by word and does not wait for the next reading. */
export const EXTRAPOLATE_MS = 50;
/** How long a play asked before the watch lease was answered may go without a position before the page stops it and the DAW. */
const UNWATCHED_MS = 10_000;
/** The most a reading is carried on: a DAW that has gone quiet is not followed past this, the silent timer stops the page's play. */
const MAX_EXTRAPOLATE_SECONDS = 0.6;
/** A run of cursor moves in the page is written to the DAW once, this long after the last. */
const WRITE_DEBOUNCE_MS = 80;
/** How long after the page stops a play it gave up (the late answer is stopped) the DAW's "playing" readings are not taken as a play the narrator started in the DAW. */
const STALE_PLAY_MS = 2000;
/** How long after a play is answered ok a Stop heard while it was asked stands as the narrator's, when no "playing" reading follows (REAPER sends one every 0.25 s while it plays). */
const STOP_HEARD_WINDOW_MS = 600;
/** How long an ask the page gave up on may still be answered: its "playing" readings are not a play the narrator started. After this a Play pressed in the DAW is followed. */
const ABANDONED_ASK_MS = 10_000;

const LOST = 'The DAW stopped answering, so playback stopped.';
/** A play asked before the watch lease was answered that no position ever followed: the page could not follow it, so it stopped it. */
const UNFOLLOWED = 'The app could not follow the DAW, so the play was stopped.';
/** Seconds past a stretch's length before a play with no position stream is taken to have ended by itself. */
const UNWATCHED_GRACE_S = 1.5;
/** A DAW that stopped within this many seconds before the end of the stretch it was asked to play stopped itself there: its play head is read about four
 * times a second, so the last reading can be a quarter second short of the end. */
const END_SLACK_SECONDS = 0.4;

/**
 * What `useScriptPlayback` asks of the DAW's transport. `refusal` is a plain read: null when the DAW can be asked to play the second, `pending`
 * until the watch lease is first answered, `not_ready` while it is refused (another project open, a recording; `refusedWith` is the DAW's sentence),
 * `not_placed` when the second has no project time. `start` resolves null when the DAW took the play and the DAW's sentence when it did not
 * (nothing was left running); given the document second the play ends at, it asks the DAW to play that stretch and stop itself at its end
 * (docs/design/play-a-range-in-the-daw.md), so the end does not wait on the position stream and a stop round trip. `stop` stops a DAW play the
 * app started or the DAW's own that the page is showing.
 */
export interface RemotePlayer {
  refusal(docT: number): 'not_ready' | 'not_placed' | null;
  refusedWith(): string | null;
  /** The narrator's words for why `refusal` said `not_placed` for this second: which check failed. */
  notPlacedWhy(docT: number, daw: string): string;
  start(docT: number, endDocT?: number): Promise<string | null>;
  /** Whether the last refusal `start` returned was because the DAW is recording: nothing may play then, in the DAW or the app. */
  refusedForRecording(): boolean;
  stop(): void;
}

export interface DawTransportSyncOptions {
  /** Where each word plays in the project (the host's word table), or null while there is none: every second is then not placed. */
  clock: WordClock | null;
  /** The host has not answered for the word table yet: `refusal` says `pending` rather than `not_placed`. */
  clockPending: boolean;
  caps: DawCapabilities | null;
  /** The chapter the page edits: the DAW plays that chapter's linked track alone, whatever track is selected in it. Empty plays the project as it is. */
  chapterId?: string;
  /** The DAW's play head while the app's play is the DAW's: a document second (null in a gap) and whether it passed the chapter's end. */
  onHead(docT: number | null, ended: boolean): void;
  /** The narrator stopped the DAW while the app's play was the DAW's. */
  onStopped(): void;
  /** The DAW stopped answering during the app's play; `message` is what to say (the page offers Retry with it). */
  onLost(message: string): void;
  /** The DAW started playing by itself: the text follows it, as it does the app's own play. */
  onDawPlay(): void;
  notify(text: string): void;
}

export interface DawTransportSync {
  /** The DAW answers and its `transport_sync` capability is usable: the page syncs, and the heartbeat follow (`useDawPlayPosition`) stands down. */
  active: boolean;
  remote: RemotePlayer;
}

/**
 * Keeps the Editing page and the DAW's transport in step (docs/design/editing-daw-transport-sync.md). While the DAW answers, `transport_sync` is
 * usable and the window is visible, it holds a watch lease and hears the DAW's cursor and play head about four times a second while the DAW plays:
 * a cursor the narrator moves in the DAW puts the page's cursor on that word, and a play head lights the word it is on. A cursor the page lands on
 * is written to the DAW. `remote` lets the page's Play drive the DAW's transport instead of its own audio.
 *
 * Two clocks are never both trusted: while the DAW plays, the page's playhead is the DAW's reading and the app's audio is silent; the DAW's cursor
 * wins over a write that is still on its way (EchoGuard). A DAW that has another project open, or that does not answer, is left alone.
 */
export function useDawTransportSync(options: DawTransportSyncOptions): DawTransportSync {
  const { caps } = options;
  const sync = usePort('dawTransportSync');
  const { doc, state, dispatch } = useEditingPage();
  const visible = useVisible();
  const active = !!caps?.reachable && !!caps.capabilities['transport_sync']?.available;
  // The watch lease: not answered since the page started watching, answered, or refused with the DAW's sentence.
  const [lease, setLease] = useState<{ state: 'pending' | 'ready' | 'refused'; why: string | null }>({ state: 'pending', why: null });
  const ready = lease.state === 'ready';
  const guard = useRef(new EchoGuard()).current;
  const live = useRef({ ...options, doc, state, dispatch, lease });
  useEffect(() => {
    live.current = { ...options, doc, state, dispatch, lease };
  });
  /** The page's play is the DAW's: the app started it and has not stopped it. */
  const owns = useRef(false);
  /** The DAW's last reading said it plays. */
  const dawPlaying = useRef(false);
  /** The playhead this hook put there from a DAW play it does not own, so a playhead it did not put is the app's own audio. */
  const mine = useRef<number | null>(null);
  /** The cursor key this hook placed from the DAW, so the page's cursor effect does not write it back. */
  const fromDaw = useRef<string | null>(null);
  const lastHeard = useRef(0);
  /** The play (its `epoch`) whose answer the DAW still owes. */
  const unanswered = useRef<number | null>(null);
  /** The stretch the DAW was asked to play and stop itself at: the document second the page's play ends at and the project second the DAW's does, and the
   * last play head heard while it played. */
  const range = useRef<{ docEnd: number; projectEnd: number; head: number; startedAt: number; length: number } | null>(null);
  const epoch = useRef(0);
  /** Plays asked of the DAW whose answer has not come: a "stopped" reading heard meanwhile is the page's own earlier stop, not the narrator's. */
  const asking = useRef(0);
  /** A "stopped" reading was heard while a play of the page was being asked, and no "playing" reading has come since: the page's own earlier stop, or the narrator's. */
  const stopHeard = useRef(false);
  /** The DAW's last refusal of a play was for a recording. */
  const recordingRefusal = useRef(false);
  /** The timer that ends the page's play as the narrator's stop when none of its "playing" readings follows its answer. */
  const stopWindow = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(stopWindow.current), []);

  // The lease: taken now and renewed while the window is visible. A refusal (another project open, a recording, the capability off) is not ready.
  useEffect(() => {
    if (!active || !visible) return;
    let alive = true;
    // A renewal that answers as the last one did changes nothing, so the page does not render every 3 s.
    const answer = (next: typeof lease): void => setLease((was) => (was.state === next.state && was.why === next.why ? was : next));
    // On a slow link renewals overlap, so one answered after a newer one says nothing: a lost renewal is refused long after the
    // ones behind it were answered (#3752).
    let sent = 0;
    let heard = 0;
    const renew = (): void => {
      const mine = ++sent;
      const newest = (next: typeof lease): void => {
        if (!alive || mine < heard) return;
        heard = mine;
        answer(next);
      };
      sync.dawTransportSync('watch', 0).then(
        (result) => newest(result.ok ? { state: 'ready', why: null } : { state: 'refused', why: result.message || null }),
        () => newest({ state: 'refused', why: null }),
      );
    };
    renew();
    const timer = setInterval(renew, LEASE_RENEW_MS);
    return () => {
      alive = false;
      clearInterval(timer);
      setLease({ state: 'pending', why: null });
    };
  }, [sync, active, visible]);

  // A DAW heard again after a gap starts afresh: its first cursor is adopted, and no play is the app's.
  useEffect(() => {
    if (ready) return;
    guard.reset();
    dawPlaying.current = false;
    // The DAW stopped answering while the page showed a play of it: no reading will come to end that play, so it ends here and the bar goes back
    // to Play, behind the connection dialog and after the heartbeat returns.
    const l = live.current;
    if (owns.current) {
      owns.current = false;
      range.current = null;
      epoch.current += 1;
      dawPlayOwner.giveUp();
      l.onLost(LOST);
    } else if (mine.current != null && l.state.playT === mine.current) {
      mine.current = null;
      l.dispatch({ type: 'play', t: null });
    }
  }, [ready, guard]);

  // A play the page had given up, or left, may have been followed as it started (#4142, #4654): its word goes out with it. A word the
  // narrator stopped on before is kept. The word is the one lit when the DAW answers, not when it was asked: it is carried on meanwhile.
  useEffect(
    () =>
      dawPlayOwner.onLateStop(() => {
        const l = live.current;
        if (mine.current != null && l.state.playT === mine.current && l.state.held) return undefined;
        return () => {
          const lit = mine.current;
          if (owns.current || lit == null || live.current.state.playT !== lit) return;
          mine.current = null;
          dawPlaying.current = false;
          live.current.dispatch({ type: 'play', t: null });
        };
      }),
    [],
  );

  const stopDaw = useCallback((): void => {
    void stopAndSay(dawNameOf(live.current.caps), stopFailedToast, () =>
      // Until the DAW answers the stop, what it reports playing is the play being stopped (#4141).
      dawPlayOwner.whileStopping(() => sync.dawTransportSync('stop', 0)).then((result) => (result.ok ? null : result.message)),
    );
  }, [sync]);

  /** Stops the app's own play only, answering whether it did: a play the narrator pressed in the DAW since is left (#4655). It answers when the
   * DAW does, also after `stopAndSay` has said the DAW is slow: a stop that lands late has still stopped the play. */
  const stopOwnDaw = useCallback(
    (): Promise<boolean> =>
      new Promise((answered) => {
        void stopAndSay(dawNameOf(live.current.caps), stopFailedToast, () =>
          dawPlayOwner
            .whileStopping(() => sync.dawTransportSync('stopOwn', 0))
            .then(
              (result) => {
                const stopped = result.ok && result.changed;
                // Readings of the play just stopped may still be on their way. With nothing stopped, the narrator's play is followed on at once.
                if (stopped) dawPlayOwner.linger(STALE_PLAY_MS);
                answered(stopped);
                return result.ok ? null : result.message;
              },
              (error: unknown) => {
                answered(false);
                throw error;
              },
            ),
        );
      }),
    [sync],
  );

  /** The DAW stopped the page's play (the stretch ended, or the narrator stopped it): a stretch the DAW stopped itself at the end of is the end of the page's play, as the page's own
   * stop at a time is; a DAW the narrator stopped short of it is the narrator's stop. */
  const endOwnPlay = useCallback((): void => {
    const l = live.current;
    owns.current = false;
    dawPlaying.current = false;
    stopHeard.current = false;
    const done = range.current && range.current.head >= range.current.projectEnd - END_SLACK_SECONDS ? range.current.docEnd : null;
    range.current = null;
    if (done !== null) l.onHead(done, false);
    else l.onStopped();
  }, []);

  // The DAW's position. Heard whenever the page watches, not only once the lease is answered: the opening position comes with the answer.
  useEffect(() => {
    if (!active || !visible) return;
    /** The last reading of a play and when it was heard, carried on between readings. */
    let heard: { at: number; position: number } | null = null;
    /** Lights the word at project second `projectT`: the DAW's reading or that reading carried on. A second between two words lights nothing new. */
    const head = (projectT: number, ended: boolean): void => {
      const l = live.current;
      const at = l.clock?.wordAt(projectT) ?? null;
      if (owns.current) {
        l.onHead(at?.t ?? null, ended);
        return;
      }
      if (l.state.playT != null && l.state.playT !== mine.current) return; // the app's own audio is playing: it wins
      if (at === null) return;
      mine.current = at.t;
      if (l.state.playT === at.t && !l.state.held) return;
      l.dispatch({ type: 'play', t: at.t });
      // A stop heard before the page draws again must find this playhead (#4141).
      live.current = { ...l, state: { ...l.state, playT: at.t, held: false } };
    };
    const carry = setInterval(() => {
      if (!heard || !dawPlaying.current) return;
      const l = live.current;
      if (l.state.playT != null && !owns.current && l.state.playT !== mine.current) return;
      head(heard.position + Math.min((Date.now() - heard.at) / 1000, MAX_EXTRAPOLATE_SECONDS), false);
    }, EXTRAPOLATE_MS);
    const unsubscribe = sync.subscribeDawPosition((pos: DawPosition) => {
      const l = live.current;
      if (!pos.sameProject) return;
      lastHeard.current = Date.now();
      const playing = pos.playing && !pos.recording;
      const moved = guard.heard(pos.editCursor) === 'moved';
      if (moved && !playing && !owns.current) {
        const key = l.clock?.wordAt(pos.editCursor)?.key ?? null;
        // A DAW sent to the chapter as it opened reports its first word: that does not take the narrator from the word they left it on.
        const opening = l.state.restored ? l.doc.items.find((item) => item.t0 != null)?.key : undefined;
        if (key && key !== l.state.cursor && key !== opening) {
          fromDaw.current = key;
          l.dispatch({ type: 'place', key });
        }
      }
      if (playing) {
        if (owns.current) stopHeard.current = false;
        // A play the app let go of (still being asked, or being stopped, or stopped a moment ago): the DAW's play is that one.
        if (!owns.current && dawPlayOwner.stale(ABANDONED_ASK_MS)) return;
        const started = !dawPlaying.current;
        dawPlaying.current = true;
        heard = { at: Date.now(), position: pos.playPosition };
        if (range.current) range.current.head = pos.playPosition;
        if (!owns.current && !(l.state.playT != null && l.state.playT !== mine.current) && started) l.onDawPlay();
        const end = l.clock?.end() ?? null;
        head(pos.playPosition, owns.current && end !== null && pos.playPosition >= end);
        return;
      }
      heard = null;
      // A DAW that jumps to the end of its stretch and stops between two readings is heard stopping there: its play position is kept while stopped.
      if (range.current && owns.current && pos.playPosition > range.current.head) range.current.head = pos.playPosition;
      if (dawPlaying.current) {
        // A play of the page is still being asked: a stop heard now may be the one the page sent before it, which that play follows. It is remembered:
        // the play's answer ends the play as the narrator's stop unless a "playing" reading follows (`STOP_HEARD_WINDOW_MS`).
        if (owns.current && asking.current > 0) {
          stopHeard.current = true;
          return;
        }
        dawPlaying.current = false;
        if (owns.current) {
          endOwnPlay();
        } else if (mine.current != null && l.state.playT === mine.current) {
          // The DAW's own play stopped: its last word stays lit, but nothing plays, so the bar reads Play.
          l.dispatch({ type: 'hold' });
        }
      }
    });
    return () => {
      clearInterval(carry);
      unsubscribe();
    };
  }, [sync, active, visible, guard, endOwnPlay]);

  // After the DAW's own play stops, the word it reached stays lit until the cursor or the selection moves.
  const { cursor, sel } = state;
  useEffect(() => {
    if (dawPlaying.current || owns.current || mine.current == null || live.current.state.playT !== mine.current) return;
    mine.current = null;
    live.current.dispatch({ type: 'play', t: null });
  }, [cursor, sel]);

  // The page's cursor, written to the DAW once it settles.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    // A word left lit after a stop is not a play, unless the DAW plays again (at a second no word covers, so nothing cleared the hold).
    if (!ready || (state.playT != null && !(state.held && !dawPlaying.current)) || owns.current) return;
    // A word the page only opened on is not a move: it is written once the narrator places the cursor, on it or elsewhere.
    if (state.restored) return;
    if (cursor === fromDaw.current) {
      fromDaw.current = null;
      return;
    }
    fromDaw.current = null;
    const item = cursor ? doc.items[doc.index.get(cursor) ?? -1] : undefined;
    if (!item || item.t0 == null) return;
    const project = live.current.clock?.projectAt(item.t0) ?? null;
    if (project === null) return;
    const timer = setTimeout(() => {
      const generation = guard.write(project);
      sync.dawTransportSync('cursor', project).then(
        (result) => {
          guard.settled(generation, result.ok);
          if (!result.ok) live.current.notify(result.message);
        },
        () => {
          guard.settled(generation, false);
          live.current.notify('The DAW could not be moved. Move it there.');
        },
      );
    }, WRITE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // The cursor is the trigger; the rest is read from the latest render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, state.restored]);

  // A play the app started stops being the DAW's if the DAW goes quiet. A play asked before the watch lease was answered (a click does not wait for it) is
  // given longer to be heard, and when it is not, the DAW is stopped too: no position will come to follow it.
  useEffect(() => {
    const timer = setInterval(() => {
      if (!owns.current) return;
      const leased = live.current.lease.state === 'ready';
      const r = range.current;
      // A stretch played with no position stream ends by itself in the DAW: the page's play ends where the stretch does, it is not lost.
      const followed = dawPlaying.current && Date.now() - lastHeard.current < SILENT_MS;
      if (!leased && r && !followed && Date.now() - r.startedAt > (r.length + UNWATCHED_GRACE_S) * 1000) {
        owns.current = false;
        dawPlaying.current = false;
        range.current = null;
        // The stretch ended by itself in the DAW: nobody owns its play now.
        dawPlayOwner.release();
        live.current.onHead(r.docEnd, false);
        return;
      }
      if (Date.now() - lastHeard.current <= (leased ? SILENT_MS : UNWATCHED_MS)) return;
      if (!leased && r) return;
      // A play the DAW has not answered yet has no position to send: on a slow link that is not a DAW gone quiet (#3752). The host
      // bounds the answer, and the silence counts from it.
      if (leased && unanswered.current === epoch.current && Date.now() - lastHeard.current <= ANSWER_OWED_MS) return;
      owns.current = false;
      dawPlaying.current = false;
      epoch.current += 1;
      dawPlayOwner.giveUp();
      // The page gave the play up: it owns nothing in the DAW, and a stale answer parked behind it is stopped.
      dawPlayOwner.release();
      live.current.onLost(leased ? LOST : UNFOLLOWED);
      if (!leased) stopDaw();
    }, 1000);
    return () => clearInterval(timer);
  }, [stopDaw]);

  const remote: RemotePlayer = useRef<RemotePlayer>({
    refusal: (docT) => {
      const l = live.current;
      // A watch lease not yet answered does not hold a play back: the play asks the DAW itself and its answer is the truth (a refusal is said then).
      if (l.lease.state === 'refused') return 'not_ready';
      // A word table not yet read places nothing: the play goes to the app at once and says so (a click never waits for the table).
      return (l.clock?.projectAt(docT) ?? null) === null ? 'not_placed' : null;
    },
    refusedWith: () => live.current.lease.why,
    refusedForRecording: () => recordingRefusal.current,
    notPlacedWhy: (docT, daw) =>
      live.current.clock?.whyNotPlaced(docT, daw) ??
      (live.current.clockPending ? `${daw} has not yet said where the words sit in its project.` : null) ??
      (live.current.caps ? null : `${daw} has not answered yet, so the app cannot tell where the words sit in its project.`) ??
      `${daw} has not told the app where the words sit in its project; check that it is open on this book with the chapter's track linked.`,
    start: async (docT, endDocT) => {
      const l = live.current;
      const project = l.clock?.projectAt(docT) ?? null;
      if (project === null) return 'That part has no place in the DAW project.';
      // A stretch that ends where nothing is known to play (or before it starts) is played open, and the page stops it as it always did.
      const projectEnd = endDocT === undefined ? null : (l.clock?.projectEndAt(endDocT) ?? null);
      const stretch = endDocT !== undefined && projectEnd !== null && projectEnd > project ? { docEnd: endDocT, projectEnd } : null;
      range.current = stretch ? { ...stretch, head: project, startedAt: Number.POSITIVE_INFINITY, length: stretch.projectEnd - project } : null;
      const mineEpoch = ++epoch.current;
      const token = dawPlayOwner.begin();
      owns.current = true;
      lastHeard.current = Date.now();
      const generation = guard.write(project);
      let ok = false;
      let why: string;
      recordingRefusal.current = false;
      asking.current += 1;
      const answered = dawPlayOwner.asked();
      unanswered.current = mineEpoch;
      try {
        dawPlayOwner.claim(token);
        const result = stretch
          ? await sync.dawTransportSync('playRange', project, stretch.projectEnd, l.chapterId ?? '')
          : await sync.dawTransportSync('play', project, 0, l.chapterId ?? '');
        ok = result.ok;
        why = result.message;
        recordingRefusal.current = !result.ok && result.code === 'recording';
      } catch {
        why = 'The DAW could not be asked to play.';
      } finally {
        asking.current -= 1;
        answered();
        if (unanswered.current === mineEpoch) unanswered.current = null;
      }
      guard.settled(generation, ok);
      // The stretch's clock runs from the DAW accepting the play, not from asking: a REAPER busy with another command answers late.
      if (ok && epoch.current === mineEpoch) {
        lastHeard.current = Date.now();
        if (range.current) range.current.startedAt = Date.now();
      }
      if (!ok) {
        if (epoch.current === mineEpoch) {
          owns.current = false;
          range.current = null;
          // Nothing plays for the page now: a reading it swallowed, or the older play's playing state, is not the DAW's.
          dawPlaying.current = false;
          stopHeard.current = false;
        }
        dawPlayOwner.release(token);
        return why || 'The DAW did not play it.';
      }
      // Stopped (or given up) while the DAW was being asked: its answer stops the DAW again.
      // A newer play of the page that is still being asked owns the DAW: this answer is stopped if that play fails (nothing then plays in the DAW), and dropped if
      // it settles (the DAW's one play is then the newer one).
      if (epoch.current !== mineEpoch) {
        dawPlayOwner.stopOrOrphan(token, () => dawPlayOwner.lateStop(stopOwnDaw));
        return null;
      }
      dawPlayOwner.settle(token, stopDaw);
      // A Stop was heard while this play was asked and no "playing" reading has followed: the narrator stopped it (the page's own earlier stop is followed by
      // this play's playing reading within a reading or two).
      if (stopHeard.current) {
        window.clearTimeout(stopWindow.current);
        stopWindow.current = window.setTimeout(() => {
          if (stopHeard.current && owns.current && epoch.current === mineEpoch) endOwnPlay();
        }, STOP_HEARD_WINDOW_MS);
      }
      return null;
    },
    stop: () => {
      window.clearTimeout(stopWindow.current);
      epoch.current += 1;
      dawPlayOwner.abandon();
      stopHeard.current = false;
      range.current = null;
      const was = owns.current || dawPlaying.current;
      dawPlayOwner.release();
      owns.current = false;
      dawPlaying.current = false;
      // A play that was started and not yet answered counts: the stop goes after it in the DAW's queue, and its answer stops the DAW again (start()).
      if (was) stopDaw();
    },
  }).current;

  return { active, remote };
}
