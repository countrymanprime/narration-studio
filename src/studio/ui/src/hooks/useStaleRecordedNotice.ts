import { useEffect, useRef } from 'react';
import { AFTER_TAKE_MS, RECORDED_STALE_TOPIC } from '../components/booth/record/takeWords';
import { retryAction } from '../components/primitives/Toast';
import { overlay } from '../overlay/overlayService';
import { RECORDED_STALE } from '../recordedThrough';

/**
 * Says that the recorded figures on screen are from before the last take, because the read after it failed (#3848). A plain message with Retry, so that
 * "Take saved", its Undo and the answer to an undo stand in front of it. It is forgotten when the next take starts and when the chapter or the page is left.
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
  retry: () => void;
  forget: () => void;
}): void {
  const latest = useRef({ retry, forget });
  latest.current = { retry, forget };
  useEffect(() => {
    if (!stale) return;
    overlay.toast(RECORDED_STALE, { topic: RECORDED_STALE_TOPIC, durationMs: AFTER_TAKE_MS, action: retryAction(() => latest.current.retry()) });
    return () => overlay.dismissTopic(RECORDED_STALE_TOPIC);
  }, [stale]);
  useEffect(() => {
    if (taking) latest.current.forget();
  }, [taking]);
  useEffect(() => () => latest.current.forget(), [chapterId]);
}
