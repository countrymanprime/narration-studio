import { useCallback, useEffect, useMemo, useRef } from 'react';
import type { OverlayService } from '../../overlay/overlayService';
import { TOAST_MAX_MS } from '../primitives/Toast';
import { PRESS_NOTE_TOPIC } from './record/pressLimits';

/** How often a held message is raised again, inside the longest any toast stays (`TOAST_MAX_MS`). */
export const HELD_TOAST_RENEW_MS = 45_000;
/** How long a start is out before the Booth says it is waiting for the DAW. */
export const START_WAITING_AFTER_MS = 3_000;

type Overlay = Pick<OverlayService, 'toast' | 'dismissTopic' | 'getSnapshot'>;
type Options = NonNullable<Parameters<OverlayService['toast']>[1]> & { topic: string };

/**
 * Messages that stay until what they say stops being true (#4355): a start the DAW has not answered can outlast any toast. A held message
 * is raised again while it is still there; one the narrator dismissed, or another message of its topic replaced, is not brought back.
 */
export function useHeldToast(overlay: Overlay) {
  const timers = useRef(new Map<string, ReturnType<typeof setInterval>>());
  const forget = useCallback((topic: string) => {
    clearInterval(timers.current.get(topic));
    return timers.current.delete(topic);
  }, []);
  const toast = useCallback(
    (text: string, options: Options) => {
      const raise = () => overlay.toast(text, { ...options, durationMs: TOAST_MAX_MS });
      forget(options.topic);
      raise();
      timers.current.set(
        options.topic,
        setInterval(() => {
          if (overlay.getSnapshot().toasts.some((message) => message.topic === options.topic && message.text === text)) raise();
          else forget(options.topic);
        }, HELD_TOAST_RENEW_MS),
      );
    },
    [overlay, forget],
  );
  /** Takes away the message held on `topic`, if one is. */
  const release = useCallback(
    (topic: string) => {
      if (forget(topic)) overlay.dismissTopic(topic);
    },
    [overlay, forget],
  );
  useEffect(() => {
    const held = timers.current;
    return () => {
      for (const timer of held.values()) clearInterval(timer);
      held.clear();
    };
  }, []);
  return useMemo(() => ({ toast, release }), [toast, release]);
}

/** While `waiting`, says `sentence()` once a few seconds in and holds it until the wait ends; no sentence says nothing. */
export function useWaitingNote(held: ReturnType<typeof useHeldToast>, waiting: boolean, sentence: () => string | null) {
  const latest = useRef(sentence);
  latest.current = sentence;
  useEffect(() => {
    if (!waiting) return;
    const slow = setTimeout(() => {
      const text = latest.current();
      if (text) held.toast(text, { topic: PRESS_NOTE_TOPIC });
    }, START_WAITING_AFTER_MS);
    return () => {
      clearTimeout(slow);
      held.release(PRESS_NOTE_TOPIC);
    };
  }, [waiting, held]);
}
