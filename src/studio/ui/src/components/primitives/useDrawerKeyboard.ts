import { useEffect, useRef, type KeyboardEvent } from 'react';
import { askFocus } from '../../hooks/focusIsLost';
import { isDrawn } from './focusReturn';
import { tabbables } from './tabbables';

/** How long a drawer takes to slide in; focus moves into it once it is there, as the mock's `setDrawer` does. */
export const DRAWER_FOCUS_DELAY_MS = 220;

/**
 * The keyboard for a drawer drawn inside a page (the Script's chapter list and rail, Editing's drawer). Opening one moves focus into it once it has slid
 * in, and closing it gives focus back to what had it when it opened, unless focus has moved somewhere else on purpose. While it lies over the text
 * (`overText`) Tab stays inside it. The drawer's own element takes a `tabIndex` of -1, so a press on an empty place in it leaves the keyboard on the
 * drawer and not on nothing, where this handler would never hear the next Tab (#4852).
 */
export function useDrawerKeyboard({
  drawer,
  overText,
  besideTextToo = false,
  panel,
  first,
  fallback,
}: {
  /** Which drawer is open, or null. */
  drawer: string | null;
  overText: boolean;
  /** Opening it takes the keyboard also where it is a column beside the text (the Script's). */
  besideTextToo?: boolean;
  /** The open drawer's element. */
  panel: () => HTMLElement | null;
  /** The selector of what takes focus as the drawer opens. */
  first: string;
  /** Where focus goes on close when what had it at open is gone. */
  fallback: () => HTMLElement | null;
}): (event: KeyboardEvent<HTMLElement>) => void {
  const opener = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  const latest = useRef({ overText, besideTextToo, panel, first, fallback });
  latest.current = { overText, besideTextToo, panel, first, fallback };
  useEffect(() => {
    if (!drawer) {
      // Only a drawer that was open has focus to give back: nothing is moved when the page first draws.
      if (!wasOpen.current) return;
      wasOpen.current = false;
      const back = opener.current;
      opener.current = null;
      // An opener that has gone (a row of the jump menu that opened the panel) hands the keyboard to the text (#4625).
      const give = () => {
        if (back && isDrawn(back)) back.focus({ preventScroll: true });
        else latest.current.fallback()?.focus({ preventScroll: true });
      };
      if (document.activeElement === document.body || document.activeElement?.closest('[data-panel]')) give();
      // A press outside the drawer moves focus only after this, and leaves it on the page as a whole: looked at again then.
      const ask = askFocus();
      const timer = window.setTimeout(() => {
        const at = document.activeElement;
        if (at === document.body || at?.tagName === 'MAIN') ask.give(() => (back && isDrawn(back) ? back : latest.current.fallback()));
        ask.cancel();
      });
      return () => {
        window.clearTimeout(timer);
        ask.cancel();
      };
    }
    wasOpen.current = true;
    if (!opener.current && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) opener.current = document.activeElement;
    // Only the drawer opening or closing comes here: a change of width alone moves nothing.
    if (!latest.current.overText && !latest.current.besideTextToo) return;
    // Unless the keyboard is in the drawer already (a look-up put it on its heading), or the narrator has gone on meanwhile.
    const ask = askFocus();
    const timer = setTimeout(() => {
      const open = latest.current.panel();
      if (!open?.contains(document.activeElement)) ask.give(() => open?.querySelector<HTMLElement>(latest.current.first), { scroll: true });
      ask.cancel();
    }, DRAWER_FOCUS_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ask.cancel();
    };
  }, [drawer]);

  // The handler for `within`'s `onKeyDown`. A dialog or menu portaled out of it reaches it through React and is left its own Tab.
  return (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Tab' || event.defaultPrevented || !drawer || !overText) return;
    const open = panel();
    const at = event.target as Element;
    if (!open || !event.currentTarget.contains(at)) return;
    const inside = tabbables(open);
    if (!inside.length) return;
    const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
    // From outside the drawer, or with no next control in it (its last one, or a heading past it).
    if (open.contains(at) && at !== open && inside.some((el) => el !== at && at.compareDocumentPosition(el) & side)) return;
    event.preventDefault();
    (event.shiftKey ? inside[inside.length - 1]! : inside[0]!).focus();
  };
}
