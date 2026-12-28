import { useCallback, useEffect, useRef } from 'react';
import { CHAPTER_PICKER_OR_ROW } from '../releaseFocusToPage';
import type { DawResult } from '../../../api/contracts/daw';
import { TO_CLOSE, TO_PROJECT_PICKER, type LeaveGuardStore } from '../../../studio/journal/leaveGuard';
import type { OverlayService } from '../../../overlay/overlayService';
import { pageNameFor } from '../../layout/railPages';
import { noAnswerSentence } from '../../../studio/dawNames';
import { PRESS_LIMITS_MS, PRESS_NOTE_TOPIC } from '../record/pressLimits';
import { CLOSE_APP, stopRecordingSpec, stopRefusedSpec, SWITCH_PROJECT, takeOverSpec } from './stopRecordingSpec';
import { within } from '../../../within';

/** The seam the Booth gives the guard: not a `DawClient`, only what leaving needs to know and do. */
export type BoothLeaveSession = {
  recording: boolean;
  /** True while the take is only being started (the DAW has not said it records): the question says so, and closes if the start ends with no take. */
  startPending?: boolean;
  /** False when the DAW was already recording and the app did not start the take. Default true. */
  startedByApp?: boolean;
  daw: { name: string };
  /** The keys the take key is bound to (a key's caps, the first and then the others): the question for a running take names them (`stopRecordingSpec`). Absent: it names none. */
  takeKeys?: string[][];
  /** `deferTell`: the narrator's Stop and leave: what says the take is saved waits for `arrived`, so it is up when the next page is, not while the run is still being written. */
  stopRecording: (options?: { deferTell?: boolean }) => Promise<DawResult>;
  /** Whether the take that just ended ended with the DAW answering (true) or because the DAW went quiet (false). Absent: confirmed. A take of a DAW that went quiet may still record, so it is not taken for over. */
  endConfirmed?: () => Promise<boolean>;
  /** Whether the take that just ended is known to be saved. Absent: not known, and the question says only that it has ended. */
  takeKept?: () => boolean;
  /** True while a take that has ended is not yet known to have ended with the DAW answering. Leaving is not allowed silently then: the stop is tried and its refusal asked. */
  endUnconfirmed?: () => boolean;
  /** Whether the DAW itself says it records now (its play state): a take that ended in the Booth's eyes may be recording again, started in the DAW (#3555 item 2). Absent: not asked. */
  dawRecordingNow?: () => Promise<boolean>;
  /** Resolves when a start that is still out lands or fails, with whether a take is running then. The narrator's yes waits for it, so what it stops is a take. */
  settle?: () => Promise<boolean>;
  /** Calls off the start that is out, for a leave that cannot wait for it: the take is stopped if the DAW starts it, after the page is gone too. */
  callOffStart?: () => void;
  /** The narrator said to stop and leave: what the page holds up about the start goes, so "Stopping the take…" is not behind it. */
  quiet?: () => void;
  /** Writes what the take left behind (the passage map's run); called once the stop is confirmed and before `go`. Must not reject. */
  flush?: () => Promise<void>;
  /** Called when an attempt to stop and leave ends (the stop confirmed and the run written, just before `go`; or the DAW's end, a refusal, no answer): raises what `stopRecording({ deferTell })` held back and lets a later answer raise at once. */
  arrived?: () => void;
};

/** True when nothing records now but the end of the take is not known to have come with the DAW answering: it may still be recording. */
const unconfirmedEnd = (session: BoothLeaveSession): boolean => !session.recording && !!session.endUnconfirmed?.();

/**
 * What the open question claims about the take: it is running and the app stops it, it may still be running (the DAW went quiet before saying it ended), the DAW
 * records a take the app did not start, or it is over. A question whose claim stopped being true is asked again with the true one (#3555 item 2, #4770).
 */
type Claim = 'running' | 'unconfirmed' | 'foreign' | 'over';
const claimOf = (session: BoothLeaveSession): Claim => (!(session.startedByApp ?? true) ? 'foreign' : unconfirmedEnd(session) ? 'unconfirmed' : 'running');

/** How long the wait for a start, the end check and the passage map's run are each given after the narrator said yes (the host's own deadlines are of this order); a Stop already pressed and the stop have `LEAVE_STOP_WAIT_MS`. */
export const LEAVE_WAIT_MS = 8000;
/**
 * How long the stop itself is given: just above the page's own stop limit (`PRESS_LIMITS_MS.recordStop`), so the page's limit ends a stop that never answers first, with its
 * sentence, and the guard's own wait is only the backstop. A shorter wait gave up on a stop that answered after it and left "Could not stop the take" over a take that was saved (#3697).
 */
export const LEAVE_STOP_WAIT_MS = PRESS_LIMITS_MS.recordStop + 1000;
const STOPPING_TOPIC = 'booth-leave-stopping';
const STOPPING_TOAST_MS = LEAVE_WAIT_MS + 2 * LEAVE_STOP_WAIT_MS + 1000;
/**
 * A DAW's own stop pushes its stopped transport before the stop's reply, so a take seen to end while this decision's stop is out is most likely that stop:
 * its reply (which writes the take's undo entry) is waited for this long before the end is believed on its own.
 */
const END_GRACE_MS = 1500;

/** The end check's answer, or false when it has not come after `LEAVE_WAIT_MS` or failed: an end not known to be with the DAW answering is not an end. */
async function confirmedWithin(check: Promise<boolean> | undefined): Promise<boolean> {
  if (!check) return true;
  try {
    return (await within(check, LEAVE_WAIT_MS))?.value ?? false;
  } catch {
    return false;
  }
}

// What says "Stopping the take…" again while a stop is waited for: the message has an X, and a second exit or close must not meet silence (#3349).
let stillStopping: (() => void) | null = null;
export const sayStillStopping = (): void => stillStopping?.();

/** Says "Stopping the take…" for a stop that is waited for, and can be said again (`sayStillStopping`) until the returned call takes it away. */
export function sayStoppingTake(overlay: Pick<OverlayService, 'toast' | 'dismissTopic'>, before?: () => void): () => void {
  const say = () => {
    before?.();
    overlay.dismissTopic(PRESS_NOTE_TOPIC);
    overlay.toast('Stopping the take…', { topic: STOPPING_TOPIC, durationMs: STOPPING_TOAST_MS });
  };
  stillStopping = say;
  say();
  return () => {
    stillStopping = null;
    overlay.dismissTopic(STOPPING_TOPIC);
  };
}

type Deps = {
  guard: Pick<LeaveGuardStore, 'setLeaveGuard'>;
  overlay: Pick<OverlayService, 'confirm' | 'toast' | 'dismissTopic'>;
};

/** What a move is called in the question: the rail page it goes to, or the switch of project. */
const destinationName = (next: string): string | undefined => (next === TO_CLOSE ? CLOSE_APP : next === TO_PROJECT_PICKER ? SWITCH_PROJECT : pageNameFor(next));

/**
 * Registers the Booth's leave guard while a take records and returns `leave`, the one way out the Booth's own exits take
 * (Escape, the setup chip, a chapter opened in Script) and, as the verdict's `decide`, the one the app shell uses for the nav, Back and Forward. `leave(next, go)` asks "Stop recording?" once, holds the take until
 * the narrator answers, stops the recording the app started, flushes the passage map's run, and only then calls `go` with the same destination. Keep
 * recording changes nothing. A refused stop keeps the question open with the host's sentence and offers "Leave anyway". The guard is removed when
 * the recording ends or the Booth unmounts.
 */
export function useBoothLeaveGuard(session: BoothLeaveSession, { guard, overlay }: Deps) {
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const asking = useRef<Promise<boolean> | null>(null);
  // Which take the narrator was asked about and answered yes for. A take that starts after that stop and before the page goes is a different take,
  // and the page's own stop must still end it: `take` counts the takes, `answeredFor` is the one the yes was for.
  const take = useRef(0);
  const answeredFor = useRef(-1);
  const answered = useRef(false);
  // The Booth is gone (it went some other way than this decision's own move): what is still waiting must not open a question over the page the narrator is
  // on now, nor move them. Whatever it still has to stop, the page's unmount stop and a late start's own stop do.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  const { recording } = session;
  // The take ended in the DAW (REAPER, the pedal, the host's own limit) while this decision waits on its stop: the stop wait is woken at once and leaves
  // with no refusal question, which would be about a take that is already over.
  const wakeOnEnd = useRef<(() => void) | null>(null);
  useEffect(() => {
    const wake = wakeOnEnd.current;
    if (recording || !wake) return;
    // Only a take the DAW confirmed over wakes the wait: a DAW that went quiet reads as stopped too, and its take may still record.
    void Promise.resolve(sessionRef.current.endConfirmed?.() ?? true).then((confirmed) => confirmed && wake());
  }, [recording]);
  // The question asked while a start was still pending ("is starting a take"): closed by itself when the start ends with no take, because nothing is left
  // to stop. A question about a take that really ran is asked again when that take ends by itself, saying so (#4770).
  const open = useRef<{ close: AbortController; pending: boolean; refusal: boolean; claim: Claim } | null>(null);
  const reask = useRef<false | 'claim' | 'over'>(false);
  useEffect(() => {
    if (!open.current?.pending) return;
    // The start landed as a take: from here the question is about a real take and is no longer closed for its end.
    if (session.recording && !session.startPending) {
      // The question said the DAW was only starting: it is asked again as the recording question, in the same place (`decide` loops on `reask`).
      open.current.pending = false;
      reask.current = 'claim';
      open.current.close.abort();
    } else if (!recording) open.current.close.abort();
  }, [recording, session.recording, session.startPending]);
  // The DAW went quiet while the question about a running take was open, answered again with a take of its own, or the take ended (in the DAW, by a pedal or by the
  // host's limit): what the question says is no longer true, so it is asked again with what is (`decide` loops on `reask`).
  const claim = claimOf(session);
  // A take can be known to be saved only after the question said it had ended (the DAW's "record ended" comes by its own route): it is asked again saying so.
  const kept = session.takeKept?.() ?? false;
  useEffect(() => {
    const asked = open.current;
    if (!kept || asked?.claim !== 'over' || asked.refusal) return;
    reask.current = 'over';
    asked.close.abort();
  }, [kept]);
  // The question about a take the app did not start says the DAW keeps recording: once that take has ended it is not true, and the narrator is no longer asked.
  useEffect(() => {
    const asked = open.current;
    if (asked && asked.claim === 'foreign' && !recording && !asked.refusal) asked.close.abort();
  }, [recording]);
  useEffect(() => {
    const asked = open.current;
    // A refusal already reports the DAW's last answer to a stop: it stays as it is.
    if (!asked || asked.pending || asked.refusal) return;
    const askAgain = (why: 'claim' | 'over') => {
      reask.current = why;
      asked.close.abort();
    };
    if (!sessionRef.current.recording) {
      if (asked.claim === 'foreign' || asked.claim === 'over') return;
      // Every end is unconfirmed until the DAW has been read once. An end the read vouches for is said as one; one it cannot (the DAW quiet) keeps the quiet DAW's words.
      let current = true;
      void confirmedWithin(sessionRef.current.endConfirmed?.()).then((confirmed) => {
        if (!current || open.current !== asked || sessionRef.current.recording) return;
        if (confirmed) {
          if (asked.claim === 'running') askAgain('over');
        } else if (claimOf(sessionRef.current) !== asked.claim) askAgain('claim');
      });
      return () => {
        current = false;
      };
    }
    if (asked.claim !== claim) askAgain('claim');
  }, [claim, recording]);

  // The question, the stop and its refusal: true once the take is over (or was never the app's) and the move may go, false when the narrator stayed.
  // One at a time: a second caller while it is open is the same question, and does not move.
  const decide = useCallback(
    (next?: string): Promise<boolean> => {
      const destination = next === undefined ? undefined : destinationName(next);
      const endIsConfirmed = () => confirmedWithin(sessionRef.current.endConfirmed?.());
      const recordingInDaw = async (): Promise<boolean> => {
        try {
          return (await within(Promise.resolve(sessionRef.current.dawRecordingNow?.() ?? false), LEAVE_WAIT_MS))?.value ?? false;
        } catch {
          return false;
        }
      };
      const now = sessionRef.current;
      if (asking.current) {
        sayStillStopping();
        return asking.current.then(() => false);
      }
      // The chapter question hands focus back to the picker only when the narrator asked from it: from any other route they never went there (#4339).
      const fromPicker = !!document.activeElement?.closest(CHAPTER_PICKER_OR_ROW);
      const run = async (): Promise<boolean> => {
        const mine = take.current;
        let startedByApp = now.startedByApp ?? true;
        let spec = stopRecordingSpec(now.daw.name, startedByApp, now.startPending, destination, unconfirmedEnd(now), now.takeKeys);
        let refusedOnce = false;
        // The question now open says the take is over: its yes moves and stops nothing.
        let over = false;
        // Whether the question asked is the one about a start still pending; the re-ask after the start landed is an ordinary recording question.
        let startAsked = !!now.startPending;
        const overSpec = () => takeOverSpec(spec, sessionRef.current.takeKept?.() ?? false, destination);
        for (;;) {
          // Closing the window does not touch a take the app did not start: there is nothing to ask (#4769).
          if (destination === CLOSE_APP && !startedByApp) return true;
          const closing = new AbortController();
          open.current = { close: closing, pending: startAsked && !refusedOnce, refusal: refusedOnce, claim: over ? 'over' : claimOf(sessionRef.current) };
          const yes = gone.current
            ? false
            : await overlay.confirm(fromPicker ? spec : { ...spec, returnFocus: undefined }, closing.signal).finally(() => (open.current = null));
          // The start landed as a take while the question was open: it is asked again as the recording question, with its own Enter hold.
          // A yes that was given before the question could be changed stands: it was about what was on screen.
          const why = yes ? false : reask.current;
          reask.current = false;
          if (why && !gone.current) {
            over = why === 'over';
            startedByApp = sessionRef.current.startedByApp ?? true;
            spec = over
              ? overSpec()
              : stopRecordingSpec(now.daw.name, startedByApp, false, destination, unconfirmedEnd(sessionRef.current), sessionRef.current.takeKeys);
            startAsked = false;
            continue;
          }
          // Closed because nothing records now: the narrator stays, with nothing left to stop (the press said why).
          if (!yes || gone.current) return false;
          if (over) {
            // The DAW records after all: the narrator said Leave to a saved take, not Stop, so they are asked about this one.
            if (await recordingInDaw()) {
              over = false;
              spec = stopRecordingSpec(now.daw.name, startedByApp, false, destination, false, sessionRef.current.takeKeys);
              continue;
            }
            answeredFor.current = mine;
            answered.current = true;
            await within(sessionRef.current.flush?.() ?? Promise.resolve(), LEAVE_WAIT_MS);
            return !gone.current;
          }
          // The stop was refused and the narrator chose to leave anyway: a DAW that does not answer must not hold them in the Booth.
          if (!startedByApp || refusedOnce) {
            answeredFor.current = mine;
            answered.current = true;
            return true;
          }
          // What the narrator sees while the DAW answers; each wait below ends within LEAVE_WAIT_MS (the stop's within LEAVE_STOP_WAIT_MS), in the refusal question when it does not.
          // Up for the whole of the waits (three: a Stop still out and the stop at most LEAVE_STOP_WAIT_MS each, the run at most LEAVE_WAIT_MS), so it never expires while a stop is still pending; `dismissTopic` takes it away.
          const said = sayStoppingTake(overlay, () => sessionRef.current.quiet?.());
          let sentence: string;
          try {
            // A start still out when the question was answered lands first; if it did not start a take there is nothing to stop. A stop the page
            // already sent is out here too, and a slow DAW that has taken it is waited for as long as the stop itself (LEAVE_STOP_WAIT_MS).
            // Read now, not when the question opened: a start that landed while the narrator read it leaves a stop, not a start, to wait for.
            const startOut = !!sessionRef.current.startPending;
            const settleWait = startOut ? LEAVE_WAIT_MS : LEAVE_STOP_WAIT_MS;
            const landed = sessionRef.current.settle ? await within(sessionRef.current.settle(), settleWait) : { value: true };
            if (gone.current) return false;
            // A start still out past the wait is called off and left to stop itself (#4355): nothing failed, and no stop can be sent yet.
            if (!landed && startOut && sessionRef.current.startPending) {
              sessionRef.current.callOffStart?.();
              answeredFor.current = mine;
              answered.current = true;
              return true;
            }
            if (!landed) sentence = noAnswerSentence(now.daw.name);
            // `landed.value` false is "no take is running now": for a start that was pending that is nothing to stop. For a take that was running when the
            // narrator was asked it is not enough, because a DAW that went quiet reads the same: that case goes on to the stop, which checks the end (below).
            else if (!landed.value && startOut) {
              answeredFor.current = mine;
              answered.current = true;
              return true;
            } else {
              // The yes is given and this decision is stopping the take: the page's unmount stop leaves it to this one.
              answered.current = true;
              answeredFor.current = mine;
              // A take the DAW has already ended (during the question or while this waits) has nothing to stop: what it wrote is flushed and they leave.
              // The DAW answering is not the take being over: asked once more whether it records, a take started in the DAW since is stopped like any other, not left running unsaid.
              let takeEnded = !sessionRef.current.recording && !sessionRef.current.startPending && (await endIsConfirmed()) && !(await recordingInDaw());
              // Set the moment the DAW confirms the end, before the grace is over: a refusal that arrives then is about a take that is already over.
              let endSeen = takeEnded;
              const endWait = new Promise<'ended'>((resolve) => {
                wakeOnEnd.current = () => {
                  // Not yet "ended": the stop this decision sent may be what ended it, and its reply is still to come.
                  endSeen = true;
                  setTimeout(() => {
                    takeEnded = true;
                    resolve('ended');
                  }, END_GRACE_MS);
                };
              });
              const stopped = takeEnded
                ? null
                : await within(Promise.race<DawResult | 'ended'>([sessionRef.current.stopRecording({ deferTell: true }), endWait]), LEAVE_STOP_WAIT_MS);
              wakeOnEnd.current = null;
              if (takeEnded || stopped?.value === 'ended' || (endSeen && stopped && !stopped.value.ok)) {
                await within(sessionRef.current.flush?.() ?? Promise.resolve(), LEAVE_WAIT_MS);
                return !gone.current;
              }
              if (!stopped) sentence = noAnswerSentence(now.daw.name);
              else if (stopped.value.ok) {
                // A run that cannot be written in time does not hold the narrator either: the take is stopped, and they leave.
                await within(sessionRef.current.flush?.() ?? Promise.resolve(), LEAVE_WAIT_MS);
                return !gone.current;
              } else sentence = stopped.value.refused ?? (stopped.value.message || '');
              // Not stopped: the take still runs, so it is not this decision's to call handled.
              answeredFor.current = -1;
              answered.current = false;
              if (gone.current) {
                overlay.toast(`The take could not be stopped: ${sentence} Stop it in ${now.daw.name}.`, { tone: 'error' });
                return false;
              }
            }
          } finally {
            // Whatever this attempt ended in releases what the stop held back (`deferTell`): a move (after the run is written, before `go`), the take the DAW ended while the stop was
            // still out, a refusal or a gone page. Nothing stays held for good: an answer that comes after this is raised at once, where the narrator is.
            sessionRef.current.arrived?.();
            said();
          }
          // The stop was refused or never answered: nothing changed that this app knows of, so the take may still run. The question stays, now with a way out.
          refusedOnce = true;
          // The labels of the question as the DAW is now: a take that went quiet after "Keep recording" was offered offers "Stay", as the unconfirmed question does.
          spec = stopRefusedSpec(stopRecordingSpec(now.daw.name, startedByApp, false, destination, unconfirmedEnd(sessionRef.current)), sentence, destination);
        }
      };
      const pending = run().finally(() => {
        asking.current = null;
        // A yes to closing moves no page: a narrator who then keeps the window open (unsaved text) is still in the Booth, and its next take is not a leave's.
        if (destination === CLOSE_APP) answered.current = false;
      });
      asking.current = pending;
      return pending;
    },
    [overlay],
  );

  useEffect(() => {
    if (recording) take.current += 1;
  }, [recording]);

  // Registered while the Booth is up, not only while a take records: from the narrator's yes until the move happens (the stop, then the passage map's
  // run) the question is still answered, so a second exit in that time asks nothing new and moves nowhere.
  useEffect(() => {
    guard.setLeaveGuard((next) => {
      const now = sessionRef.current;
      if (!now.recording && !asking.current && !now.endUnconfirmed?.()) return 'allow';
      if (next === TO_CLOSE && !(now.startedByApp ?? true)) return 'allow';
      return {
        ask: stopRecordingSpec(now.daw.name, now.startedByApp ?? true, now.startPending, destinationName(next), unconfirmedEnd(now), now.takeKeys),
        decide: () => decide(next),
      };
    });
    return () => guard.setLeaveGuard(null);
  }, [guard, decide]);

  const leave = useCallback(
    // True when the narrator let go and a move is on its way (this one, or the one already decided that this exit joins); false when they stayed.
    async (next: string, go: (next: string) => void): Promise<boolean> => {
      // A move already decided is on its way (the question is open, or the stop and the run are being written): this exit is the same one, and does not go twice.
      if (asking.current) {
        sayStillStopping();
        return await asking.current;
      }
      if (!sessionRef.current.recording && !sessionRef.current.endUnconfirmed?.()) {
        go(next);
        return true;
      }
      if (await decide(next)) {
        go(next);
        return true;
      }
      return false;
    },
    [decide],
  );

  // Stable: the page's unmount effect depends on them and must not re-run (and stop a take) on every render.
  const handled = useCallback(() => answeredFor.current === take.current, []);
  const leaving = useCallback(() => answered.current, []);

  return {
    leave,
    decide,
    /** True while the take now running is the one `decide` answered yes for: its stop, or the narrator's "Leave anyway", is already done. */
    handled,
    /** True once the narrator answered yes to leaving: the page is going, so a take started since is stopped as it goes. */
    leaving,
  };
}
