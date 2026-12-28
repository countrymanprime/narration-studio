import { useEffect, useMemo, useRef } from 'react';
import type { OverlayService } from '../../overlay/overlayService';
import { TOAST_MAX_MS } from '../primitives/Toast';
import { PRESS_NOTE_TOPIC, START_GUARD_MS } from './record/pressLimits';
import { VOICE_KEY_START_OUT } from './toastSentences';

/** How often a held message is raised again, inside the longest any toast stays (`TOAST_MAX_MS`). */
const HELD_TOAST_RENEW_MS = 45_000;
/** How long a start is out before the Booth says it is waiting for the DAW: from the moment a second press calls it off. */
const START_WAITING_AFTER_MS = START_GUARD_MS;

export type HeldOverlay = Pick<OverlayService, 'toast' | 'dismissTopic' | 'getSnapshot' | 'subscribe'>;
type Options = NonNullable<Parameters<OverlayService['toast']>[1]> & {
  topic: string;
  /** Comes back once a message that replaced it on its topic has gone: what it says still applies. */
  returns?: boolean;
  /** A message already on the topic that is left to be read first; this one follows it. Only with `returns`. */
  after?: string;
};

/**
 * Messages that stay until what they say stops being true (#4355): a start the DAW has not answered can outlast any toast. A held message
 * is raised again while it is still there; one the narrator dismissed is not brought back.
 */
export function createHeldToast(overlay: HeldOverlay) {
  const entries = new Map<string, { text: string; stop: () => void }>();
  const onTopic = (topic: string) => overlay.getSnapshot().toasts.find((message) => message.topic === topic)?.text;
  const forget = (topic: string) => {
    const entry = entries.get(topic);
    entry?.stop();
    entries.delete(topic);
    return entry;
  };
  return {
    toast(text: string, { returns, after, ...options }: Options) {
      const { topic } = options;
      const raise = () => overlay.toast(text, { ...options, durationMs: TOAST_MAX_MS });
      forget(topic);
      let covered = after !== undefined && onTopic(topic) === after;
      if (!covered) raise();
      const renew = setInterval(() => {
        const shown = onTopic(topic);
        if (shown === text) raise();
        else if (!(returns && shown !== undefined)) forget(topic);
      }, HELD_TOAST_RENEW_MS);
      const off = returns
        ? overlay.subscribe(() => {
            const shown = onTopic(topic);
            if (shown !== undefined) covered = shown !== text;
            else if (covered) {
              covered = false;
              raise();
            } else forget(topic);
          })
        : undefined;
      entries.set(topic, {
        text,
        stop: () => {
          clearInterval(renew);
          off?.();
        },
      });
    },
    /** Takes away the message held on `topic`, if it is the one shown, and any of `also` shown there. */
    release(topic: string, also: readonly string[] = []) {
      const entry = forget(topic);
      const shown = onTopic(topic);
      if (shown !== undefined && (shown === entry?.text || also.includes(shown))) overlay.dismissTopic(topic);
    },
    /** Stops holding everything, leaving what is shown to its own time. */
    drop() {
      for (const topic of [...entries.keys()]) forget(topic);
    },
  };
}

export function useHeldToast(overlay: HeldOverlay) {
  const held = useMemo(() => createHeldToast(overlay), [overlay]);
  useEffect(() => () => held.drop(), [held]);
  return held;
}

/** While `waiting`, says `sentence()` once the wait is long enough to call off and holds it until the wait ends; no sentence says nothing. */
export function useWaitingNote(held: ReturnType<typeof useHeldToast>, waiting: boolean, sentence: () => string | null) {
  const latest = useRef(sentence);
  latest.current = sentence;
  useEffect(() => {
    if (!waiting) return;
    const slow = setTimeout(() => {
      const text = latest.current();
      // An answer to the press, so it stands in front of what was already up (#4781).
      if (text) held.toast(text, { topic: PRESS_NOTE_TOPIC, returns: true, after: VOICE_KEY_START_OUT, answer: true });
    }, START_WAITING_AFTER_MS);
    return () => {
      clearTimeout(slow);
      held.release(PRESS_NOTE_TOPIC, [VOICE_KEY_START_OUT]);
    };
  }, [waiting, held]);
}
