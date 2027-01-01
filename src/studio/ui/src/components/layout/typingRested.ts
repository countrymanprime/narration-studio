import { modalLayerOpen, takesTypedText } from '../../input/targets';

/** How long typing rests before a question is asked over it: a dialog in the middle of a sentence would take the letters. */
const ASK_AFTER_QUIET_MS = 1500;

/** Resolves `rested` once `ASK_AFTER_QUIET_MS` have passed since `lastTyped()` (a time from `Date.now()`), or at once when `end` is called. */
export function quietWait(lastTyped: () => number): { rested: Promise<void>; end: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let resolve = () => {};
  const rested = new Promise<void>((done) => (resolve = done));
  const end = () => {
    clearTimeout(timer);
    resolve();
  };
  const check = () => {
    const left = lastTyped() + ASK_AFTER_QUIET_MS - Date.now();
    if (left <= 0) end();
    else timer = setTimeout(check, left);
  };
  check();
  return { rested, end };
}

/**
 * Runs `ask` now, or waits: with the keyboard in a field that takes text, until there has been no key or pointer press for `ASK_AFTER_QUIET_MS`, and,
 * with another dialog open, until it has closed and that long again. Leaving the field asks nothing by itself: the press that left it would be lost under
 * the question. `signal` calls it off: nothing is asked once it has aborted.
 */
export function askWhenNotTyping(ask: () => void, signal: AbortSignal): void {
  if (signal.aborted) return;
  if (!takesTypedText(document.activeElement) && !modalLayerOpen()) return ask();
  let last = Date.now();
  const note = () => void (last = Date.now());
  // Written out, so `listenerGuard.test.ts` sees the keydown listener.
  document.addEventListener('keydown', note, true);
  document.addEventListener('input', note, true);
  document.addEventListener('pointerdown', note, true);
  document.addEventListener('pointerup', note, true);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener('keydown', note, true);
    document.removeEventListener('input', note, true);
    document.removeEventListener('pointerdown', note, true);
    document.removeEventListener('pointerup', note, true);
  };
  const check = () => {
    if (modalLayerOpen()) note();
    const left = last + ASK_AFTER_QUIET_MS - Date.now();
    if (left > 0) {
      // Looked at again before it is due, for a dialog opened meanwhile.
      timer = setTimeout(check, Math.min(left, 100));
      return;
    }
    stop();
    ask();
  };
  signal.addEventListener('abort', stop, { once: true });
  check();
}
