import { useEffect, useState } from 'react';
import { keyLayerOpen } from '../../input/targets';

/** The attributes a popup can leave the screen by while it stays in the page (`keyLayerOpen` skips each). */
const GONE_ATTRIBUTES = ['hidden', 'inert', 'aria-hidden', 'data-ending-style'];

/**
 * Whether a popup that owns the keyboard is open (`keyLayerOpen`: a dialog, a menu, a list of choices, a popover), followed as popups come and go.
 * Watched only while `watch` is true, so a page with nothing waiting on it pays nothing.
 */
export function useLayerOpen(watch: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!watch) {
      setOpen(false);
      return;
    }
    const read = () => setOpen(keyLayerOpen());
    read();
    const changes = new MutationObserver(read);
    changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: GONE_ATTRIBUTES });
    return () => changes.disconnect();
  }, [watch]);
  return open;
}
