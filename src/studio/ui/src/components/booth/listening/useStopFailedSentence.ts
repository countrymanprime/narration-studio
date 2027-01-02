import { useEffect, useRef } from 'react';
import type { OverlayService } from '../../../overlay/overlayService';
import { TOAST_MAX_MS } from '../../primitives/Toast';
import { useReadAgain } from '../../layout/useReadAgain';
import { LISTENING_STOP_FAILED } from '../toastSentences';

const STOP_FAILED_TOPIC = 'booth-listening-stop-failed';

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
 * Says, once and with no button, that the host would not stop the listening session (#3409): the microphone may still be open. The app sends the stop again by
 * itself (2 s, 10 s, then each minute, and when the window comes back; #5046), only while the session it meant is still the one running (`retryStop`), and says
 * "Listening stopped." when the host takes it. The sentence stays the longest a toast may, and goes when its reason does: the session ends, a new one starts or
 * is joined (`stopFailed` clears). Only a sentence this page said is ever dismissed.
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
  // A stop that is out again is still a stop that failed, as far as leaving goes: the microphone is as open as before.
  const retrying = useRef(stopRetry);
  retrying.current = stopRetry;
  const stillOpen = stopFailed || stopRetry === 'trying';
  useReadAgain(stillOpen, () => Promise.resolve(again.current()));
  useEffect(() => {
    if (stillOpen) {
      // Said once: a try that fails again raises nothing, so a message the narrator dismissed does not come back.
      if (!said.current) overlay.toast(LISTENING_STOP_FAILED, { tone: 'error', topic: STOP_FAILED_TOPIC, durationMs: TOAST_MAX_MS });
      said.current = true;
    } else if (said.current) {
      said.current = false;
      if (stopRetry === 'stopped') overlay.toast('Listening stopped.', { topic: STOP_FAILED_TOPIC });
      else overlay.dismissTopic(STOP_FAILED_TOPIC);
    }
  }, [overlay, stillOpen, stopRetry]);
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
