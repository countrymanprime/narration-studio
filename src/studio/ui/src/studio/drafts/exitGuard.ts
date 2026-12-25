import { useEffect, useRef, type MutableRefObject } from 'react';
import { confirmDiscard } from './confirmDiscard';

/** What the opener of an overlay dialog asks before the host closes it (Escape, the close button): `beforeClose: () => guard.current?.() ?? true`. */
export type ExitGuard = MutableRefObject<(() => boolean | Promise<boolean>) | null>;

/**
 * For a dialog the overlay host closes: every way out asks while something is typed (#3400, #3495). `what` completes "Discard ...?". The answer also serves the
 * dialog's own Cancel, through the returned `leave`, which closes only when nothing is typed or the narrator says Discard.
 */
export function useExitGuard(guard: ExitGuard | undefined, typed: boolean, what: string): (close: () => void) => void {
  const now = useRef({ typed, what });
  now.current = { typed, what };
  const ask = useRef(async () => !now.current.typed || confirmDiscard(now.current.what));
  useEffect(() => {
    if (!guard) return;
    guard.current = ask.current;
    return () => {
      guard.current = null;
    };
  }, [guard]);
  return (close) => void ask.current().then((leaves) => leaves && close());
}
