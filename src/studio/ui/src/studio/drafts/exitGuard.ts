import { useEffect, useRef, type MutableRefObject } from 'react';
import { confirmDiscard } from './confirmDiscard';

/** What the opener of an overlay dialog asks before the host closes it (Escape, the close button): `beforeClose: () => guard.current?.() ?? true`. */
export type ExitGuard = MutableRefObject<(() => boolean | Promise<boolean>) | null>;

/** Long enough for the closed question to have given focus back (it does so a tick after it is gone). */
export const HANDS_BACK_MS = 50;

/**
 * For a dialog the overlay host closes: every way out asks while something is typed (#3400, #3495). `what` completes "Discard ...?". The answer also serves the
 * dialog's own Cancel, through the returned `leave`, which closes only when nothing is typed or the narrator says Discard.
 */
export function useExitGuard(guard: ExitGuard | undefined, typed: boolean, what: string): (close: () => void) => void {
  const now = useRef({ typed, what });
  now.current = { typed, what };
  const ask = useRef(async () => {
    if (!now.current.typed) return true;
    const discard = await confirmDiscard(now.current.what);
    // The question hands focus back into the dialog first: closed in the same pass, the question's fallback takes focus to the page and the dialog's own place is lost.
    if (discard) await new Promise((resolve) => setTimeout(resolve, HANDS_BACK_MS));
    return discard;
  });
  useEffect(() => {
    if (!guard) return;
    guard.current = ask.current;
    return () => {
      guard.current = null;
    };
  }, [guard]);
  return (close) => void ask.current().then((leaves) => leaves && close());
}
