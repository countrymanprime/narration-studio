import { useEffect, useState } from 'react';
import { keyLayerPresent } from '../../input/targets';

/** The attributes a popup can leave the screen by while it stays in the page (`keyLayerPresent` reads each). */
const GONE_ATTRIBUTES = ['hidden', 'inert', 'aria-hidden', 'data-ending-style'];

/** How long after the last popup has left the page its hand-back of the focus is given to land, before anything that was waiting goes on. */
export const FOCUS_HANDED_BACK_MS = 50;

/**
 * Whether a popup that owns the keyboard is open (a dialog, a menu, a list of choices, a popover), followed as popups come and go. It stays true
 * while one is still closing and for `FOCUS_HANDED_BACK_MS` after the last has left, so what waited for it finds the keyboard where it was given back
 * (#4325). Watched only while `watch` is true, so a page with nothing waiting on it pays nothing.
 */
export function useLayerOpen(watch: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!watch) {
      setOpen(false);
      return;
    }
    let gone: ReturnType<typeof setTimeout> | undefined;
    const read = () => {
      clearTimeout(gone);
      if (keyLayerPresent()) setOpen(true);
      else gone = setTimeout(() => setOpen(keyLayerPresent()), FOCUS_HANDED_BACK_MS);
    };
    read();
    const changes = new MutationObserver(read);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: GONE_ATTRIBUTES });
    return () => {
      clearTimeout(gone);
      changes.disconnect();
    };
  }, [watch]);
  return open;
}
