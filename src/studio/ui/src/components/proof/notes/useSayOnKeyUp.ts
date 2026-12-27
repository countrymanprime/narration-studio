import { useCallback, useEffect, useRef } from 'react';
import { keyOf } from '../../../input/heldKeys';

/** How long after the last move a note is said when the key that made it never comes up (some assistive tools send only the press). */
export const NO_KEY_UP_MS = 1000;

/**
 * Says where a key's move stopped when the key comes up (#4919): a held key passes many notes and says one, however slow its repeat, and a tap says its
 * note as it is let go. The window losing the keyboard says it then, and a key that never comes up is waited for `NO_KEY_UP_MS`.
 */
export function useSayOnKeyUp(): {
  /** A note key is down and about to move the selection. */
  press: (key: string) => void;
  /** Says `say` now if no note key is down, else when it comes up. Returns how to drop it, for the move that replaces this one; undefined when already said or not waited for. */
  whenUp: (say: () => void) => (() => void) | undefined;
  /** Forgets what waits to be said: something else is now said of the note it names. */
  drop: () => void;
} {
  const down = useRef<string | null>(null);
  const waiting = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  const letGo = useCallback(() => {
    down.current = null;
    window.clearTimeout(timer.current);
    const say = waiting.current;
    waiting.current = null;
    say?.();
  }, []);
  useEffect(() => {
    const up = (event: KeyboardEvent) => {
      if (keyOf(event) === down.current) letGo();
    };
    document.addEventListener('keyup', up, true);
    window.addEventListener('blur', letGo);
    return () => {
      document.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', letGo);
      window.clearTimeout(timer.current);
      waiting.current = null;
    };
  }, [letGo]);
  const press = useCallback((key: string) => {
    down.current = key;
  }, []);
  const whenUp = useCallback(
    (say: () => void) => {
      if (down.current === null) return void say();
      waiting.current = say;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(letGo, NO_KEY_UP_MS);
      return () => {
        if (waiting.current !== say) return;
        waiting.current = null;
        window.clearTimeout(timer.current);
      };
    },
    [letGo],
  );
  const drop = useCallback(() => {
    waiting.current = null;
    window.clearTimeout(timer.current);
  }, []);
  return { press, whenUp, drop };
}
