import { useEffect, useRef, useState } from 'react';
import { useBusyUntilAnswered } from './useBusyUntilAnswered';

/** The waits before the app reads a failed read again by itself: then once a minute for as long as the page is open. */
const READ_AGAIN_MS = [2000, 10_000, 60_000] as const;
/** A read is reported once it has failed this many more times by itself. */
const SAID_AFTER = 2;

/**
 * A failed read is read again by the app itself, and at once when the window comes back to the front (#5046: never put a fix behind a toast). The page says
 * "Not read" where the data would be, with `busy` and `run` for its own Retry (as `useBusyUntilAnswered`), and once `said` is true it reports the failure in a
 * toast with no button (`useErrorToast`).
 */
export function useReadAgain(
  failed: boolean,
  read: () => Promise<unknown>,
  waits: readonly number[] = READ_AGAIN_MS,
): { busy: boolean; run: () => boolean; said: boolean } {
  const [tries, setTries] = useState(0);
  // A read of ours that is out: counted when it answers, not on a press of the page's Retry.
  const own = useRef(false);
  const again = useBusyUntilAnswered(async () => {
    await Promise.resolve(read()).catch(() => undefined);
    if (!own.current) return;
    own.current = false;
    setTries((count) => count + 1);
  });
  // A read that is out may have taken its failure back already, so the count starts over only once one has answered well.
  if (!failed && !again.busy && tries > 0) setTries(0);
  const wait = useRef(waits);
  wait.current = waits;
  const { run, busy } = again;
  useEffect(() => {
    if (!failed || busy) return;
    const timer = setTimeout(
      () => {
        own.current = run();
      },
      wait.current[Math.min(tries, wait.current.length - 1)],
    );
    return () => clearTimeout(timer);
  }, [failed, busy, tries, run]);
  useEffect(() => {
    if (!failed) return;
    window.addEventListener('focus', run);
    return () => window.removeEventListener('focus', run);
  }, [failed, run]);
  return { busy, run, said: failed && tries >= SAID_AFTER };
}
