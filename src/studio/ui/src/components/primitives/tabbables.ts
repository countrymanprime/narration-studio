// The controls Tab stops on under an element, in document order: the list the dialogs' toast routing, the Script's drawers and its reader share.
const TABBABLE = 'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]';

// shortcut: radio groups count as one stop per radio, so a wrap may land on a radio the browser would skip; upgrade when a trap's last control is a radio group.
// One that is not drawn (a closed drawer, a header hidden at this width) takes no focus. Where the browser cannot say (jsdom), it counts as drawn.
export const tabbables = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') && (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );

const coveredAt = (x: number, y: number): boolean =>
  [...document.querySelectorAll('[data-tab-cover]:not([hidden])')].some((cover) => {
    const over = cover.getBoundingClientRect();
    return x >= over.left && x <= over.right && y >= over.top && y <= over.bottom;
  });

/**
 * Whether a control is scrolled out of sight in an area Tab never scrolls (`[data-tab-in-view]`, the Script's and the Booth's text): Tab passes it by,
 * whether the area's own keys or something else (a message's) is moving focus on. A box of no size is one not measured, and counts as in sight.
 * The attribute's value is the height in px of a fade over the area's top and bottom edges: a control under it cannot be read, so the whole of it must be
 * clear of the fade. With no value, any part showing is in sight. One whose middle is behind a drawer over the text (`[data-tab-cover]`) is out of sight too.
 */
export function outOfTabSight(el: HTMLElement): boolean {
  const area = el.parentElement?.closest<HTMLElement>('[data-tab-in-view]');
  if (!area) return false;
  const view = area.getBoundingClientRect();
  const box = el.getBoundingClientRect();
  if (box.height <= 0) return false;
  if (coveredAt(box.left + box.width / 2, box.top + box.height / 2)) return true;
  const fade = Number(area.dataset.tabInView) || 0;
  return fade ? box.top < view.top + fade || box.bottom > view.bottom - fade : box.bottom <= view.top || box.top >= view.bottom;
}

/** The next tab stop in sight after `from` in document order (before it, going back), round to the other end of the page when there is none. */
export function tabStopPast(from: Element, back: boolean): HTMLElement | undefined {
  const all = tabbables(document.body).filter((el) => !outOfTabSight(el));
  if (back) all.reverse();
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  return all.find((el) => el !== from && from.compareDocumentPosition(el) & side) ?? all[0];
}
