import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { retryAction } from '../components/primitives/Toast';
import { overlay } from '../overlay/overlayService';
import { shortened } from '../visibleText';

/** A message longer than this is cut for the toast: a tool's whole log is not a message. */
export const TOAST_ERROR_MAX_CHARS = 240;

/**
 * The toasts of the component that calls this, by their `topic`: they go when it does, since their Retry would act for a page that is gone (#3857). A read that can
 * fail after that asks `alive` first. For a failure said where it happens; one held as a message uses `useErrorToast`. A newer message on the topic replaces the last.
 */
export function useOwnToasts(): { readonly topic: string; readonly alive: { current: boolean } } {
  const id = useId();
  const [own] = useState(() => ({ topic: `error:${id}`, alive: { current: true } }));
  useEffect(() => {
    own.alive.current = true;
    return () => {
      own.alive.current = false;
      overlay.dismissTopic(own.topic);
    };
  }, [own]);
  return own;
}

/**
 * Tells the narrator an error as a toast, once each time the message changes to a new sentence, instead of drawing it in the page's flow, where
 * it moves what is under it (docs/design/design-system.md#errors). An empty message says nothing. The toast goes when the message clears; a press on Retry raises it again until then. `retry`, when the failure is safe to repeat,
 * becomes the toast's Retry button; the latest `retry` runs, and a new function alone does not raise the toast again.
 *
 * Returns "say it again": a try the narrator made in the page (Retry, Check now) that fails with the same words changes nothing for the effect
 * to see, so the caller calls this with the press, or once the try has answered; with no message by then, it says nothing.
 * The toast goes with the component that raised it, and nothing is raised after that: its Retry would act for a pane that is gone.
 * `held` takes the toast down (a take is recording); one that was already said is not said again when it is let go.
 * `plain`: a message that must stand behind another one ("Take saved" and its Undo) is a plain one, shown this long.
 */
export function useErrorToast(
  message: string | null | undefined,
  retry?: () => void,
  { held = false, plain }: { held?: boolean; plain?: { durationMs: number } } = {},
): () => void {
  const latest = useRef(retry);
  latest.current = retry;
  const latestPlain = useRef(plain);
  latestPlain.current = plain;
  const retryable = retry !== undefined;
  // One topic per caller: its newer message replaces its older one, and the toast goes once the error is no longer true (a read that
  // answers again), instead of staying up as a stale fact.
  // Before the effect that raises: effects run again in this order.
  const { topic, alive } = useOwnToasts();
  const [asks, setAsks] = useState(0);
  const said = useRef<string>(undefined);
  const saidBeforeHold = useRef<string>(undefined);
  useEffect(() => {
    if (!message) {
      said.current = saidBeforeHold.current = undefined;
      overlay.dismissTopic(topic);
      return;
    }
    if (held) {
      saidBeforeHold.current = said.current;
      overlay.dismissTopic(topic);
      return;
    }
    if (saidBeforeHold.current === message) return;
    said.current = message;
    const text = shortened(message, TOAST_ERROR_MAX_CHARS);
    // A press on Retry takes the toast away, and a read that fails again with the same words changes nothing for the effect to see: the
    // toast is raised again with the press, and goes when the message clears (the read answered) or is replaced by a new one.
    const raise = () => {
      if (!alive.current) return;
      overlay.toast(text, {
        ...(latestPlain.current ?? { tone: 'error' }),
        topic,
        ...(retryable
          ? {
              action: retryAction(() => {
                latest.current?.();
                raise();
              }),
            }
          : {}),
      });
    };
    raise();
  }, [message, retryable, held, topic, alive, asks]);
  return useCallback(() => {
    saidBeforeHold.current = undefined;
    setAsks((count) => count + 1);
  }, []);
}
