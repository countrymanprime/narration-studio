import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import type { CommandId } from './commands.catalog';
import { serializeGesture } from './gestures';
import { holdKeysUnderAlt } from './heldAlt';
import type { Keymap } from './keymap';
import { keyLayerOpen } from './targets';

/** How long Alt is held before the keys show: a quick chord (Alt+←, Alt+Tab) never draws them. */
export const HOLD_ALT_MS = 400;

/** `held`: until Alt is up. `kept`: a press of the Keys button (or its command), until Esc or the button again. */
export type KeysShown = 'held' | 'kept' | null;

/**
 * Whether a page's keys are shown (#5144). Alt alone, held; not AltGr (which arrives as Ctrl+Alt or "AltGraph") and not a chord. `off` (a take,
 * a cold read) shows nothing and closes what shows. With the keys kept, Esc closes them and goes no further.
 */
export function useKeysShown(off: boolean): { shown: KeysShown; toggle: () => void; close: () => void } {
  const [state, setState] = useState<KeysShown>(null);
  const shown = off ? null : state;
  const close = useCallback(() => setState(null), []);
  const toggle = useCallback(() => setState((was) => (was === 'kept' ? null : 'kept')), []);
  useEffect(() => {
    if (off) setState(null);
  }, [off]);
  useEffect(() => {
    let timer = 0;
    const stop = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    const letGo = () => {
      stop();
      setState((was) => (was === 'held' ? null : was));
    };
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Alt' && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
        // A tapped Alt would otherwise move the keyboard to the window's menu.
        event.preventDefault();
        // A tapped Alt is kept from the menu in a take too; only the labels wait for one to end.
        if (!event.repeat && !off) {
          stop();
          timer = window.setTimeout(() => setState((was) => was ?? 'held'), HOLD_ALT_MS);
        }
        return;
      }
      stop();
    };
    const up = (event: KeyboardEvent) => {
      if (event.key !== 'Alt') return;
      event.preventDefault();
      letGo();
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', letGo);
    return () => {
      stop();
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', letGo);
    };
  }, [off]);
  useEffect(() => {
    if (shown !== 'kept') return;
    const escape = (event: KeyboardEvent) => {
      // Whatever is open over the page takes its own Escape first.
      if (event.key !== 'Escape' || keyLayerOpen()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setState(null);
    };
    // The window's capture phase is before the router's (the document's), so the first Esc only closes the keys.
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [shown]);
  return { shown, toggle, close };
}

/** While Alt holds the keys up, the ones `ids` name do what their labels say with Alt still down (`heldAlt.ts`). */
export function useKeysUnderAlt(shown: KeysShown, ids: readonly CommandId[], keymap: Keymap): void {
  const gestures = shown === 'held' ? ids.flatMap((id) => keymap[id]?.map(serializeGesture) ?? []).join(' ') : null;
  // In the same commit as the labels, so a key pressed the moment they show is already read without Alt.
  useLayoutEffect(() => {
    holdKeysUnderAlt(gestures === null ? null : new Set(gestures.split(' ')));
    return () => holdKeysUnderAlt(null);
  }, [gestures]);
}
