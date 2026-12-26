import { useEffect, useId, useRef } from 'react';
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
  const topic = `recorded-stale:${useId()}`;
  const latest = useRef({ retry, forget });
  latest.current = { retry, forget };
  useEffect(() => {
    if (!stale) return;
    overlay.toast(RECORDED_STALE, { topic, action: retryAction(() => latest.current.retry()) });
    return () => overlay.dismissTopic(topic);
  }, [stale, topic]);
  useEffect(() => {
    if (taking) latest.current.forget();
  }, [taking]);
  useEffect(() => () => latest.current.forget(), [chapterId]);
}
