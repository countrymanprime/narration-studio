// The controls Tab stops on under an element, in document order: the list the dialogs' toast routing, the Script's drawers and its reader share.
const TABBABLE = 'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]';

// shortcut: radio groups count as one stop per radio, so a wrap may land on a radio the browser would skip; upgrade when a trap's last control is a radio group.
// One that is not drawn (a closed drawer, a header hidden at this width) takes no focus. Where the browser cannot say (jsdom), it counts as drawn.
export const tabbables = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') && (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );

/**
 * Whether a control is scrolled out of sight in an area Tab never scrolls (`[data-tab-in-view]`, the Script's text): Tab passes it by, whether the
 * area's own keys or something else (a message's) is moving focus on. A box of no size is one not measured, and counts as in sight.
 */
export function outOfTabSight(el: HTMLElement): boolean {
  const area = el.parentElement?.closest('[data-tab-in-view]');
  if (!area) return false;
  const view = area.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  return box.height > 0 && (box.bottom <= view.top || box.top >= view.bottom);
}
