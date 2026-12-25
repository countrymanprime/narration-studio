import { useEffect, useRef } from 'react';
import type { OverlayService } from '../../../overlay/overlayService';
import { retryAction, TOAST_MAX_MS } from '../../primitives/Toast';
import { LISTENING_STOP_FAILED } from '../toastSentences';
import { focusPageMain } from '../../primitives/focusReturn';

const STOP_FAILED_TOPIC = 'booth-listening-stop-failed';
/** How long a Retry that is out is said to be, at most: the stop call's own limit and its retry, and a little more. */
const TRYING_MS = 30_000;

type Overlay = Pick<OverlayService, 'toast' | 'dismissTopic'>;

type Session = {
  stopFailed: boolean;
  stopRetry: 'idle' | 'trying' | 'stopped';
  retryStop: () => void;
  /** A stop asked for by leaving: retried after the page is gone. */
  stopForLeave: (options?: { unlessEnded?: boolean }) => void;
  /** True once the narrator left asking for the stop (that stop is its own). */
  leaving: { current: boolean };
};

/**
 * Says, once, that the host would not stop the listening session (#3409): the microphone may still be open and the next start would find the session
 * "already running". Retry sends the stop again, only while the session it meant is still the one running (`retryStop`); the toast then says it is trying again
 * (so it never vanishes and comes back), and says "Listening stopped." when the host took it. The sentence stays the longest a toast may, and goes when its
 * reason does: the session ends, a new one starts or is joined (`stopFailed` clears). Only a sentence this page said is ever dismissed.
 */
export function useStopFailedSentence(overlay: Overlay, session: Session): void {
  const { stopFailed, stopRetry } = session;
  const leaveStop = useRef(session.stopForLeave);
  leaveStop.current = session.stopForLeave;
  const said = useRef(false);
  const again = useRef(session.retryStop);
  again.current = session.retryStop;
  const leaving = useRef(session.leaving);
  leaving.current = session.leaving;
  const failed = useRef(stopFailed);
  failed.current = stopFailed;
  // A Retry that is out is a stop that failed too, as far as leaving goes: the sentence is down while it runs, but the microphone is as open as before.
  const retrying = useRef(stopRetry);
  retrying.current = stopRetry;
  useEffect(() => {
    if (stopFailed) {
      said.current = true;
      overlay.toast(LISTENING_STOP_FAILED, {
        tone: 'error',
        topic: STOP_FAILED_TOPIC,
        durationMs: TOAST_MAX_MS,
        action: retryAction(() => {
          again.current();
          // The toast hands focus to another toast's button: the Booth takes it back to the page, the Companion to Stop reading (#4339).
          window.setTimeout(() => {
            const active = document.activeElement;
            if (!active || active === document.body || active.closest('[data-toast-region]')) {
              const stopReading = document.querySelector<HTMLElement>('button[aria-label="Stop reading"]');
              if (stopReading) stopReading.focus();
              else focusPageMain();
            }
          }, 400);
        }),
      });
    } else if (stopRetry === 'trying') {
      said.current = true;
      overlay.toast('Trying to stop listening again…', { topic: STOP_FAILED_TOPIC, durationMs: TRYING_MS });
    } else if (stopRetry === 'stopped' && said.current) {
      said.current = false;
      overlay.toast('Listening stopped.', { topic: STOP_FAILED_TOPIC });
    } else if (said.current) {
      said.current = false;
      overlay.dismissTopic(STOP_FAILED_TOPIC);
    }
  }, [overlay, stopFailed, stopRetry]);
  useEffect(
    () => () => {
      if (!said.current) return;
      said.current = false;
      overlay.dismissTopic(STOP_FAILED_TOPIC);
      // Left with the sentence up (a link, Ctrl+Alt+C, Back): the stop was refused, but no stop was asked for the way out, so it is tried once more now. A session still
      // open after that shows as the header's mark.
      if ((failed.current || retrying.current === 'trying') && !leaving.current.current) leaveStop.current({ unlessEnded: true });
    },
    [overlay],
  );
}
