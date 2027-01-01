import { takesTypedText } from '../../input/targets';

/** How long typing rests before a question is asked over it: a dialog in the middle of a sentence would take the letters. */
export const ASK_AFTER_QUIET_MS = 1500;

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
 * Runs `ask` now, or, with the keyboard in a field that takes text, once it has had no key for `ASK_AFTER_QUIET_MS` or the field is left.
 * `signal` calls it off: nothing is asked once it has aborted.
 */
export function askWhenNotTyping(ask: () => void, signal: AbortSignal): void {
  const field = document.activeElement;
  if (signal.aborted) return;
  if (!takesTypedText(field)) return ask();
  let typed = Date.now();
  const note = () => void (typed = Date.now());
  const wait = quietWait(() => typed);
  document.addEventListener('keydown', note, true);
  document.addEventListener('input', note, true);
  field!.addEventListener('blur', wait.end);
  signal.addEventListener('abort', wait.end);
  void wait.rested.then(() => {
    document.removeEventListener('keydown', note, true);
    document.removeEventListener('input', note, true);
    field!.removeEventListener('blur', wait.end);
    if (!signal.aborted) ask();
  });
}
