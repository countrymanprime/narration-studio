import { useRef } from 'react';
import { useReadAgain, useUnreadReport } from '../layout/useReadAgain';
import { AFTER_TAKE_MS } from './record/takeWords';

/** A failed read's part of the page's one Retry (the top bar's "Read again what could not be read"): `shown` until it works, `busy` while a read is out. */
export type BoothReadAgain = { shown: boolean; busy: boolean; run: () => void };

/**
 * A read of the Booth's own that failed is read again by the app (`useReadAgain`, #5046), and said by a message with no button if it keeps failing. None comes
 * while `hush` (a take starts, runs or is being told); one whose read failed then is a plain one, so it stands behind "Take saved". One already up stays.
 * `quiet` takes it down too. A press of the page's Retry that fails again is said at once.
 */
export function useBoothReadAgain(
  failed: boolean,
  read: () => Promise<unknown> | undefined,
  { name, why, hush, quiet = false }: { name: string; why?: string; hush: boolean; quiet?: boolean },
): BoothReadAgain & { press: () => Promise<void> } {
  const { busy, press, said, presses } = useReadAgain(failed, () => read() ?? Promise.resolve());
  const hushed = useRef(false);
  if (!failed && !busy) hushed.current = false;
  else if (hush) hushed.current = true;
  const up = useRef(false);
  up.current = said && !quiet && (!hush || up.current);
  useUnreadReport(up.current && name, why, { plain: hushed.current ? { durationMs: AFTER_TAKE_MS } : undefined, again: presses });
  // `press` is `run` for a caller that waits for its answer.
  return { shown: failed || busy, busy, run: () => void press(), press };
}
