import { useEffect, type RefObject } from 'react';

/** What a focused control was, so its stand-in on the next note can be found by name when the control itself is replaced. */
type Held = { el: HTMLElement; group: string | null; name: string };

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
 * A row of actions that replace one another is such a panel too (a model's Download becomes Cancel, then Check the files, #4468): there,
 * `preventScroll` keeps a download that ends later from pulling the page back to the row.
 */
export function useKeepFocusInside(panel: RefObject<HTMLElement | null>, { preventScroll = false } = {}): void {
  useEffect(() => {
    let held: Held | null = null;
    let lost = false;
    // A dialog the panel raised (a consent, a question) is not elsewhere: focus comes back from it.
    const elsewhere = (el: Element) => !panel.current?.contains(el) && !el.closest('[role="dialog"], [role="alertdialog"]');
    const onFocusIn = (event: FocusEvent) => {
      if (!(event.target instanceof HTMLElement)) return;
      if (!panel.current?.contains(event.target)) {
        if (elsewhere(event.target)) held = null;
        return;
      }
      held = { el: event.target, group: event.target.closest('[role="group"]')?.getAttribute('aria-label') ?? null, name: nameOf(event.target) };
      lost = false;
    };
    const settle = () => {
      const root = panel.current;
      if (!held || !root) return;
      const active = document.activeElement;
      if (active && active !== document.body) {
        if (elsewhere(active)) held = null; // the narrator went elsewhere
        return;
      }
      const gone = !held.el.isConnected;
      if (!gone && enabled(held.el) && !lost) return; // still there and on: the narrator blurred it themselves
      if (!gone && !enabled(held.el)) {
        lost = true; // switched off while saving: wait for it to come back
        return;
      }
      const scope = held.group ? [...root.querySelectorAll<HTMLElement>('[role="group"]')].find((g) => g.getAttribute('aria-label') === held?.group) : root;
      const candidates = [...(scope ?? root).querySelectorAll<HTMLElement>('button')].filter(enabled);
      const next = (gone ? undefined : held.el) ?? candidates.find((b) => nameOf(b) === held?.name) ?? candidates[0];
      if (!next || !next.isConnected) return;
      lost = false;
      next.focus({ preventScroll });
    };
    // A press on empty page takes focus nowhere and says the narrator has gone on: a change that comes later does not call them back.
    const onPointerDown = (event: Event) => {
      if (event.target instanceof Element && elsewhere(event.target)) held = null;
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('focusin', onFocusIn);
    const watch = new MutationObserver(settle);
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled', 'aria-disabled'] });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('focusin', onFocusIn);
      watch.disconnect();
    };
  }, [panel, preventScroll]);
}
