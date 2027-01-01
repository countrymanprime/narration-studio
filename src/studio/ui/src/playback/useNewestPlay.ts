import { useEffect, useMemo, useRef } from 'react';
import { registerPlayNotice, withdrawPlayNotice } from './appAudio';

/**
 * The bookkeeping of a Retry offered for a play: `begin` counts a play asked and withdraws the question and the notice of the one before, and
 * `current(n)` is true only for the newest play while the page is still here, so a Retry for an older play, or pressed after the page
 * was left, plays nothing. Leaving the page withdraws both.
 */
export function useNewestPlay(topic: string): { begin: () => number; current: (n: number) => boolean } {
  const asked = useRef(0);
  const mounted = useRef(true);
  useEffect(() => registerPlayNotice(topic), [topic]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      withdrawPlayNotice(topic);
    };
  }, [topic]);
  // One object per topic, so a callback that lists it as a dependency is not rebuilt every render.
  return useMemo(
    () => ({
      begin: () => {
        withdrawPlayNotice(topic);
        return ++asked.current;
      },
      current: (n: number) => mounted.current && asked.current === n,
    }),
    [topic],
  );
}
