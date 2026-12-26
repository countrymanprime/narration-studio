import { useEffect, useRef, type RefObject } from 'react';
import type { ScriptViewState } from '../data/scriptView';

/** How long a drawer takes to slide in; focus moves into it once it is there, as the mock's `setDrawer` does. */
export const DRAWER_FOCUS_DELAY_MS = 220;

/** What takes focus in each drawer: the chapter list's tab stop, or the rail's selected tab. */
const FIRST: Record<'ch' | 'rail', string> = { ch: 'ul button[tabindex="0"]', rail: '[role="tab"][aria-selected="true"]' };

/**
 * Focus for the drawers: opening one moves focus into it once it has slid in, and closing it gives focus back to what had it when
 * it opened (the reader header's button), unless focus has already moved somewhere else on purpose.
 */
export function useDrawerFocus(drawer: ScriptViewState['drawer'], chapters: RefObject<HTMLElement | null>, rail: RefObject<HTMLElement | null>): void {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!drawer) {
      // Only a drawer that was open has focus to give back: nothing is moved when the page first draws.
      if (!wasOpen.current) return;
      wasOpen.current = false;
      const back = opener.current;
      opener.current = null;
      // An opener that has gone (a row of the jump menu that opened the panel) hands the keyboard to the text (#4625).
      const give = () => {
        if (back?.isConnected) back.focus();
        else document.querySelector<HTMLElement>('[data-script-columns] #reader [role="region"]')?.focus({ preventScroll: true });
      };
      if (document.activeElement === document.body || document.activeElement?.closest('[data-panel]')) give();
      // A press outside the drawer moves focus only after this, and leaves it on the page as a whole: looked at again then.
      const timer = window.setTimeout(() => {
        const at = document.activeElement;
        if (at === document.body || at?.tagName === 'MAIN') give();
      });
      return () => window.clearTimeout(timer);
    }
    wasOpen.current = true;
    if (!opener.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) opener.current = document.activeElement;
    const panel = (drawer === 'ch' ? chapters : rail).current;
    // Unless the keyboard is in the drawer already (a look-up put it on its heading).
    const timer = setTimeout(() => {
      if (!panel?.contains(document.activeElement)) panel?.querySelector<HTMLElement>(FIRST[drawer])?.focus();
    }, DRAWER_FOCUS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [drawer, chapters, rail]);
}
