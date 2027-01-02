// The controls Tab stops on under an element, in document order: the list the dialogs' toast routing, the Script's drawers and its reader share.
const TABBABLE = 'button, input:not([type="hidden"]), select, textarea, a[href], [tabindex]';

// shortcut: radio groups count as one stop per radio, so a wrap may land on a radio the browser would skip; upgrade when a trap's last control is a radio group.
// One that is not drawn (a closed drawer, a header hidden at this width) takes no focus. Where the browser cannot say (jsdom), it counts as drawn.
export const tabbables = (root: ParentNode): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(TABBABLE)].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[hidden], [inert]') && (el.checkVisibility?.({ visibilityProperty: true }) ?? true),
  );

/** Whether a drawer over the text (`[data-tab-cover]`) lies over the middle of a control that is not part of it. A box of no size counts as clear. */
export function underCover(el: Element): boolean {
  const box = el.getBoundingClientRect();
  if (box.height <= 0) return false;
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return [...document.querySelectorAll('[data-tab-cover]:not([hidden])')].some((cover) => {
    if (cover.contains(el)) return false;
    const over = cover.getBoundingClientRect();
    return x >= over.left && x <= over.right && y >= over.top && y <= over.bottom;
  });
}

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
  if (underCover(el)) return true;
  const fade = Number(area.dataset.tabInView) || 0;
  return fade ? box.top < view.top + fade || box.bottom > view.bottom - fade : box.bottom <= view.top || box.top >= view.bottom;
}

/** Whether a control has been scrolled or resized (its middle) out of the window, or out of an area that scrolls or clips it. A box of no size is one not measured, and counts as in sight. */
export function scrolledOutOfSight(el: HTMLElement): boolean {
  const box = el.getBoundingClientRect();
  if (box.height <= 0) return false;
  let { top, left, bottom, right } = new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  for (let area = el.parentElement; area && area !== document.body; area = area.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(area);
    if (![overflowX, overflowY].some((value) => /auto|scroll|hidden|clip/.test(value))) continue;
    const view = area.getBoundingClientRect();
    top = Math.max(top, view.top);
    left = Math.max(left, view.left);
    bottom = Math.min(bottom, view.bottom);
    right = Math.min(right, view.right);
  }
  // Its middle: a box with a few pixels left showing is gone to the eye.
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  return y < top || y > bottom || x < left || x > right;
}

/** The next tab stop in sight after `from` in document order (before it, going back), round to the other end of the page when there is none. */
export function tabStopPast(from: Element, back: boolean): HTMLElement | undefined {
  const all = tabbables(document.body).filter((el) => !outOfTabSight(el));
  if (back) all.reverse();
  const side = back ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  return all.find((el) => el !== from && from.compareDocumentPosition(el) & side) ?? all[0];
}
