import { SPACE_ACTIVATES } from '../../input/targets';
import { focusPageMain, pageTakesFocusFromLeavingPopups } from '../primitives/focusReturn';

/**
 * A Booth key that is followed by the take's keys (a voice key, Ctrl+Alt+Space) moves focus from a control a press activates (the voice button after a pick or a Tab, Record options,
 * a chapter arrow, the skip link) to the page's <main> (focusable, not tabbable). The take keys beat focus (`takeKeys.ts`), so this is no longer what keeps Enter and Space the take's:
 * it only leaves the page where the narrator was reading. A field keeps its focus.
 */
export function releaseFocusToPage(): void {
  const focused = document.activeElement;
  if (focused instanceof Element && focused !== document.body && focused.matches(SPACE_ACTIVATES)) focusPageMain();
}

/**
 * `releaseFocusToPage` for a key that goes on to act (picks a voice, switches the mode), not one the Booth refuses with a notice: a popover, menu or slide-over
 * still leaving (Escape on Record options, the chapter list or the engine panel a moment ago) would give focus back to its trigger once its exit ends, after this key.
 * They are told the page has focus, and hand it to <main> instead (`pageTookFocusFrom`).
 */
export function claimFocusForPage(): void {
  releaseFocusToPage();
  pageTakesFocusFromLeavingPopups();
}
