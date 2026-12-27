import { useRef } from 'react';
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
