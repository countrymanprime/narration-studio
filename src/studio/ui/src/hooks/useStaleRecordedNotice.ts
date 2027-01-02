import { useEffect, useRef } from 'react';
import { AFTER_TAKE_MS, RECORDED_STALE_TOPIC } from '../components/booth/record/takeWords';
import { useReadAgain } from '../components/layout/useReadAgain';
import { overlay } from '../overlay/overlayService';
import { RECORDED_STALE } from '../recordedThrough';

/**
 * Says that the recorded figures on screen are from before the last take, because the read after it failed (#3848). A plain message with no button, so that
 * "Take saved", its Undo and the answer to an undo stand in front of it. It is forgotten when the next take starts and when the chapter or the page is left.
 * The app reads the figures again by itself, and the message goes when a read works (#5046).
 */
export function useStaleRecordedNotice({
  stale,
  taking,
  chapterId,
  retry,
  forget,
}: {
  stale: boolean;
  taking: boolean;
  chapterId: string | undefined;
  retry: () => Promise<unknown>;
  forget: () => void;
}): void {
  const latest = useRef({ retry, forget });
  latest.current = { retry, forget };
  const again = useReadAgain(stale, () => latest.current.retry());
  // A read that is out has taken its failure back already: the message holds until it answers, so it is said once and not at every try.
  const held = stale || again.busy;
  useEffect(() => {
    if (!held) return;
    overlay.toast(RECORDED_STALE, { topic: RECORDED_STALE_TOPIC, durationMs: AFTER_TAKE_MS });
    return () => overlay.dismissTopic(RECORDED_STALE_TOPIC);
  }, [held]);
  useEffect(() => {
    if (taking) latest.current.forget();
  }, [taking]);
  useEffect(() => () => latest.current.forget(), [chapterId]);
}
