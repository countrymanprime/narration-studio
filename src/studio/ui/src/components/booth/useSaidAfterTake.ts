import { useRef } from 'react';
import { useErrorToast } from '../../hooks/useErrorToast';
import type { ReadAgain } from '../storybible/useToldRead';
import { AFTER_TAKE_MS } from './record/takeWords';

/**
 * What of `message` is said now: none that comes while `hush` (a take starts, runs or is being told), all of it after that, and then `plain`, so it stands behind
 * "Take saved" (`useErrorToast`). One already up when the hush begins stays as it was until it clears.
 */
export function useSaidAfterTake(message: string, hush: boolean): { said: string; plain?: { durationMs: number } } {
  const said = useRef('');
  const late = useRef(false);
  if (message === '') late.current = false;
  else if (hush && message !== said.current) late.current = true;
  if (!hush || message === '') said.current = message;
  return { said: said.current, plain: late.current ? { durationMs: AFTER_TAKE_MS } : undefined };
}

/** A failed read's part of the page's one Retry (the top bar's "Read again what could not be read"): `shown` until it works, `busy` while a press is out. */
export type BoothReadAgain = { shown: boolean; busy: boolean; run: () => void };

/** Says a read of the Booth's own that failed (`useToldRead`), behind "Take saved", and gives the page's Retry the same run as the message's. `missing`: nothing has answered it since. */
export function useBoothReadAgain(read: ReadAgain, hush: boolean, missing = read.unread): BoothReadAgain {
  const { said, plain } = useSaidAfterTake(missing && read.failure ? `${read.what} could not be read: ${read.failure.why}` : '', hush);
  const say = useErrorToast(said, () => void read.run(), { plain });
  return {
    shown: missing || read.busy,
    busy: read.busy,
    run: () => {
      void read.run();
      say();
    },
  };
}
