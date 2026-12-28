import { useEffect, type RefObject } from 'react';
import { onScreen } from './onScreen';
import { clickGivesThePageTheKeyboard } from './useGiveBackUnclickedPress';

/** What a focused control was, so its stand-in on the next note can be found by name when the control itself is replaced. */
type Held = { el: HTMLElement; group: string | null; name: string };

/** How long a control focus was moved to is kept in view while the note it belongs to fills in above it. */
const FOLLOW_MS = 2_000;

const nameOf = (el: HTMLElement) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim();
const enabled = (el: HTMLElement) => !(el as HTMLButtonElement).disabled && el.getAttribute('aria-disabled') !== 'true';

/**
 * Keeps focus inside a panel whose controls are replaced or switched off by what they do: a decision moves the Inspector to the next
 * note (its buttons are new elements), Reopen removes the button that was pressed, and a save turns every decision off for a moment. The
 * browser drops focus on <body> in all three. This puts it back on the same-named control, or the first enabled control of the same
 * group, and only when the narrator did not move focus away themselves (a control that is still there and on - or one nobody
 * pressed - is never touched). The Inspector lives under the panel's own `key`, so this watches the panel, not the Inspector. The panel
 * is not drawn while the page loads, so it is looked up when something happens, never once at mount.
 *
 * With nothing of the same name, `data-focus-fallback` takes it, else the first control, else the panel itself where it has a `tabIndex` (a card
 * whose list and buttons all went, #4936).
 *
 * A row of actions that replace one another is such a panel too (a model's Download becomes Cancel, then Check the files, #4468): there,
 * `preventScroll` keeps a download that ends later from pulling the page back to the row.
 */
export function useKeepFocusInside(panel: RefObject<HTMLElement | null>, { preventScroll = false } = {}): void {
  useEffect(() => {
    let held: Held | null = null;
    let lost = false;
    let followed: { el: HTMLElement; until: number } | null = null;
    // `focus()` leaves the page still for a control it counts as in view, which one under the key bar or a pinned band is (#4446).
    const keepInView = () => {
      if (!followed || Date.now() > followed.until || document.activeElement !== followed.el) return;
      if (!onScreen(followed.el)) followed.el.scrollIntoView?.({ block: 'center' });
    };
    // The narrator's own scroll or key is theirs: nothing is pulled back after it.
    const leaveBe = () => {
      followed = null;
    };
    // A dialog the panel raised (a consent, a question) is not elsewhere: focus comes back from it.
    const elsewhere = (el: Element) => !panel.current?.contains(el) && !el.closest('[role="dialog"], [role="alertdialog"]');
    const hold = (el: HTMLElement) => {
      held = { el, group: el.closest('[role="group"]')?.getAttribute('aria-label') ?? null, name: nameOf(el) };
      lost = false;
    };
    const onFocusIn = (event: FocusEvent) => {
      const target = event.target as HTMLElement;
      if (!panel.current?.contains(target)) {
        if (elsewhere(target)) held = null;
        return;
      }
      hold(target);
    };
    const settle = () => {
      keepInView();
      const root = panel.current;
      if (!held || !root) return;
      const active = document.activeElement;
      // Focus is somewhere: nothing was lost (a move outside the panel has already dropped the hold, in `onFocusIn`).
      if (active && active !== document.body) return;
      const gone = !held.el.isConnected;
      // A text box that went with what a click did had the keyboard only because the click gave it back (#4932): the page keeps it, so Space plays.
      // So does a delete button that went with its row (#4961).
      if (gone && held.el.matches('input, textarea, [data-row-remove]') && clickGivesThePageTheKeyboard()) {
        // Dropped, or the next change after a key would give the keyboard to a button of the panel after all.
        held = null;
        return;
      }
      if (!gone && enabled(held.el) && !lost) return; // still there and on: the narrator blurred it themselves
      if (!gone && !enabled(held.el)) {
        lost = true; // switched off while saving: wait for it to come back
        return;
      }
      const scope = held.group ? [...root.querySelectorAll<HTMLElement>('[role="group"]')].find((g) => g.getAttribute('aria-label') === held?.group) : root;
      const candidates = [...(scope ?? root).querySelectorAll<HTMLElement>('button')].filter(enabled);
      // Its stand-in by name keeps the keyboard even when it is off with a reason ("This is the last note."): taking another button instead would
      // turn one more press into a different action (#4867).
      const sameName = [...(scope ?? root).querySelectorAll<HTMLButtonElement>('button')].find((b) => !b.disabled && nameOf(b) === held?.name);
      const next =
        (gone ? sameName : held.el) ??
        root.querySelector<HTMLElement>('[data-focus-fallback]') ??
        candidates[0] ??
        (root.hasAttribute('tabindex') ? root : undefined);
      if (!next || !next.isConnected) return;
      lost = false;
      next.focus({ preventScroll });
      if (preventScroll) return;
      followed = { el: next, until: Date.now() + FOLLOW_MS };
      keepInView();
    };
    // A press on empty page takes focus nowhere and says the narrator has gone on: a change that comes later does not call them back.
    const onPointerDown = (event: Event) => {
      leaveBe();
      if (event.target instanceof Element && elsewhere(event.target)) held = null;
    };
    // A blur that leaves the control standing and on is the narrator's too (a press dragged off it, the keyboard given to the page): the hold ends,
    // so a later change does not call them back. One from a control going or being switched off is told apart a task later, when that has happened.
    const onFocusOut = (event: FocusEvent) => {
      const left = event.target;
      if (event.relatedTarget) return;
      window.setTimeout(() => {
        if (!held || held.el !== left || !held.el.isConnected || !enabled(held.el)) return;
        if (!document.activeElement || document.activeElement === document.body) held = null;
      });
    };
    document.addEventListener('focusout', onFocusOut);
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', leaveBe, true);
    document.addEventListener('wheel', leaveBe, { capture: true, passive: true });
    document.addEventListener('focusin', onFocusIn);
    // A control of the panel can have the keyboard before this listens: an `autoFocus` one, or one focused between the draw and this effect.
    const has = document.activeElement;
    if (has instanceof HTMLElement && panel.current?.contains(has)) hold(has);
    const watch = new MutationObserver(settle);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
    return () => {
      document.removeEventListener('focusout', onFocusOut);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', leaveBe, true);
      document.removeEventListener('wheel', leaveBe, true);
      document.removeEventListener('focusin', onFocusIn);
      watch.disconnect();
    };
  }, [panel, preventScroll]);
}
