import { useLayoutEffect, useState, type RefObject } from 'react';
import { clamp } from '../../clamp';
import { TOAST_CLEAR_VAR } from '../../hooks/useToastClearance';
import { openModalLayer } from '../../input/targets';

/** A box in the window's coordinates, in px. */
export type Box = { left: number; top: number; right: number; bottom: number };

/** Where the toast stack stands: its left edge and its bottom edge's distance from the window's bottom, in px. */
export type ToastSpot = { x: number; lift: number };

/** What the stack has to fit in and keep clear of. */
export type ToastRoom = {
  /** The window's size. */
  width: number;
  height: number;
  /** The stack's own size. */
  stackWidth: number;
  stackHeight: number;
  /** The gap kept from every window edge (`--page-gutter`). */
  gutter: number;
  /** How far the bars along the bottom of the page reach up (`--toast-clear`): the stack starts above them. */
  bars: number;
  /** The controls the stack must not cover. */
  controls: readonly Box[];
};

/** How far each step up moves the stack when the row below covers a control, in px. */
const RISE_STEP = 8;
/** How far each step sideways moves the stack from the centre, in px. */
const SLIDE_STEP = 24;

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** How many of the room's controls the stack covers at `spot`. */
function coveredAt(room: ToastRoom, spot: ToastSpot): number {
  const box = { left: spot.x, right: spot.x + room.stackWidth, bottom: room.height - spot.lift, top: room.height - spot.lift - room.stackHeight };
  return room.controls.reduce((count, control) => count + (overlaps(box, control) ? 1 : 0), 0);
}

/** The left edges a row tries, nearest the centre first (left before right at the same distance), ending at both corners. */
function columns(centre: number, left: number, right: number): number[] {
  const xs = [centre];
  for (let step = SLIDE_STEP; centre - step > left || centre + step < right; step += SLIDE_STEP) {
    if (centre - step > left) xs.push(centre - step);
    if (centre + step < right) xs.push(centre + step);
  }
  xs.push(left, right);
  return [...new Set(xs)];
}

/**
 * Picks where the toast stack stands, so it covers no control (#4227). It floats over the page and takes no room from it. The first spot that covers none wins: bottom-centre
 * above the bars along the bottom of the page, then the same row slid sideways a step at a time out to both corners, then the next row a step higher, up to the top of the
 * window. `previous` is kept while it still covers nothing, so a stack does not hop as the page changes under it. When every spot covers a control (a window full of buttons),
 * the stack stands where it covers the fewest, the lowest and most central of those.
 */
export function chooseToastSpot(room: ToastRoom, previous?: ToastSpot): ToastSpot {
  const { width, height, stackWidth, stackHeight, gutter } = room;
  // The bars lift the stack, but never so far that it leaves the window.
  const highest = Math.max(gutter, height - gutter - stackHeight);
  const base = Math.min(gutter + room.bars, highest);
  const left = gutter;
  const right = Math.max(gutter, width - gutter - stackWidth);
  const centre = clamp(Math.round((width - stackWidth) / 2), left, right);
  if (previous && previous.lift >= base && previous.lift <= highest && previous.x >= left && previous.x <= right && coveredAt(room, previous) === 0)
    return previous;
  const xs = columns(centre, left, right);
  let best = { spot: { x: centre, lift: base }, count: Number.POSITIVE_INFINITY };
  for (let lift = base; lift <= highest; lift += RISE_STEP) {
    for (const x of xs) {
      const count = coveredAt(room, { x, lift });
      if (count === 0) return { x, lift };
      if (count < best.count) best = { spot: { x, lift }, count };
    }
  }
  return best.spot;
}

/**
 * How many toasts of a stack of `wanted` show, and where: the most that have a spot covering no control (`chooseToastSpot`), down to one; the rest wait their turn, counted
 * in the top toast. A single toast that cannot cover none stands where it covers the fewest. `stackHeight(n)` is the height of a stack of `n`.
 */
export function fitToastStack(
  room: Omit<ToastRoom, 'stackHeight'>,
  stackHeight: (count: number) => number,
  wanted: number,
  previous?: ToastSpot,
): { spot: ToastSpot; fit: number } {
  for (let fit = Math.max(1, wanted); fit > 1; fit -= 1) {
    const sized = { ...room, stackHeight: stackHeight(fit) };
    const spot = chooseToastSpot(sized, previous);
    if (coveredAt(sized, spot) === 0) return { spot, fit };
  }
  return { spot: chooseToastSpot({ ...room, stackHeight: stackHeight(1) }, previous), fit: 1 };
}

/** What a narrator presses or types in: the controls a toast must not cover. */
const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="slider"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], [tabindex]:not([tabindex="-1"])';

/** A focusable box larger than this share of the window is a reading area (a script, a canvas), not a control a toast must keep off. */
const AREA_MAX_SHARE = 0.25;

/** The part of `el` a narrator can see, or null: what a scrolling area or the window clips is not there, nor is a control another layer hides. */
function visibleBox(el: Element): Box | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  if (getComputedStyle(el).visibility === 'hidden') return null;
  let { left, top, right, bottom } = rect;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    const style = getComputedStyle(up);
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const clip = up.getBoundingClientRect();
    left = Math.max(left, clip.left);
    right = Math.min(right, clip.right);
    top = Math.max(top, clip.top);
    bottom = Math.min(bottom, clip.bottom);
    if (right <= left || bottom <= top) return null;
  }
  left = Math.max(left, 0);
  top = Math.max(top, 0);
  right = Math.min(right, window.innerWidth);
  bottom = Math.min(bottom, window.innerHeight);
  return right > left && bottom > top ? { left, top, right, bottom } : null;
}

/**
 * The controls the toasts must keep off right now: those of the open dialog while one is open (the page behind its scrim is out of reach), and its title, else the page's;
 * and the focused element either way. A focusable area that holds controls of its own (Editing's script, a list with `tabindex`) is not one: its controls are, and the
 * toast may stand over the rest of it, as it may over any reading area larger than a quarter of the window.
 */
function controlBoxes(region: HTMLElement): Box[] {
  const layer = openModalLayer();
  const found = new Set<Element>((layer ?? document).querySelectorAll(layer ? `${CONTROLS}, h1, h2, h3, [data-dialog-title]` : CONTROLS));
  const focused = document.activeElement;
  if (focused && focused !== document.body) found.add(focused);
  const area = window.innerWidth * window.innerHeight;
  const boxes: Box[] = [];
  for (const el of found) {
    if (region.contains(el) || el.closest('[inert], [aria-hidden="true"]') || el.querySelector(CONTROLS)) continue;
    const box = visibleBox(el);
    if (box && (box.right - box.left) * (box.bottom - box.top) <= area * AREA_MAX_SHARE) boxes.push(box);
  }
  return boxes;
}

/** A toast's height (`h-[3.5rem]` in `Toast.tsx`) and the gap between two in the stack (`gap-2`), in rem. */
const TOAST_HEIGHT_REM = 3.5;
const TOAST_GAP_REM = 0.5;

/**
 * Stands the toast region where it covers no control (`fitToastStack`), as a transform on a region fixed to the window's bottom-left corner, so the page keeps its whole
 * height and no space is reserved for a toast. Returns how many of the `wanted` toasts fit there (one at least); the region shows that many and the rest wait. Looks again
 * when the stack or the window changes size, when anything scrolls, when the page's content changes, and when a dialog opens or closes. Over an open dialog the bars of the
 * page behind it do not lift the stack.
 */
export function useToastPlacement(region: RefObject<HTMLElement | null>, wanted: number): number {
  const [fit, setFit] = useState(wanted);
  useLayoutEffect(() => {
    const box = region.current;
    if (!box || wanted === 0) return;
    const root = document.documentElement;
    let previous: ToastSpot | undefined;
    let frame = 0;
    const place = () => {
      frame = 0;
      const rem = Number.parseFloat(getComputedStyle(root).fontSize) || 16;
      const modal = root.hasAttribute('data-modal-open');
      const placed = fitToastStack(
        {
          width: window.innerWidth,
          height: window.innerHeight,
          stackWidth: box.getBoundingClientRect().width,
          // The page gutter is 1rem (`--page-gutter`, styles.css).
          gutter: rem,
          bars: modal ? 0 : Number.parseFloat(root.style.getPropertyValue(TOAST_CLEAR_VAR)) || 0,
          controls: controlBoxes(box),
        },
        (count) => Math.ceil((count * TOAST_HEIGHT_REM + (count - 1) * TOAST_GAP_REM) * rem),
        wanted,
        previous,
      );
      previous = placed.spot;
      setFit(placed.fit);
      const transform = `translate(${placed.spot.x}px, ${-placed.spot.lift}px)`;
      if (box.style.transform !== transform) box.style.transform = transform;
    };
    const later = () => {
      if (frame === 0) frame = window.requestAnimationFrame(place);
    };
    place();
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(later);
    resize?.observe(box);
    // The bars' clearance and a dialog opening are attributes of the root; a page that draws new controls changes the body's tree.
    const changes = new MutationObserver(later);
    changes.observe(root, { attributes: true, attributeFilter: ['style', 'data-modal-open'] });
    changes.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', later);
    // Scroll does not bubble: capture it, so a column's scrolling is heard.
    window.addEventListener('scroll', later, true);
    return () => {
      resize?.disconnect();
      changes.disconnect();
      window.removeEventListener('resize', later);
      window.removeEventListener('scroll', later, true);
      window.cancelAnimationFrame(frame);
      box.style.removeProperty('transform');
    };
  }, [region, wanted]);
  return clamp(fit, 1, wanted);
}
