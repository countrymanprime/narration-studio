import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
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
  /** The highest the stack's top may stand, from the window's top: the top of the page's <main>, below the top bar (#4246). The gutter when absent. */
  ceiling?: number;
  /** Where the page's own content begins from the window's left (right of the navigation rail); the window's edge when absent. The stack stands right of it, centred on the content. */
  start?: number;
  /** The controls the stack must not cover. */
  controls: readonly Box[];
};

/** How far each step up moves the stack when the row below covers a control, in px. */
const RISE_STEP = 8;
/** How far each step sideways moves the stack from the centre, in px. */
const SLIDE_STEP = 24;

const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The stack's box at `spot`. */
const stackBox = (room: ToastRoom, spot: ToastSpot): Box => ({
  left: spot.x,
  right: spot.x + room.stackWidth,
  bottom: room.height - spot.lift,
  top: room.height - spot.lift - room.stackHeight,
});

/** How many of the room's controls the stack covers at `spot`. */
function coveredAt(room: ToastRoom, spot: ToastSpot): number {
  const box = stackBox(room, spot);
  return room.controls.reduce((count, control) => count + (overlaps(box, control) ? 1 : 0), 0);
}

/** How much of the room's controls the stack covers at `spot`, in px². */
function coveredArea(room: ToastRoom, spot: ToastSpot): number {
  const box = stackBox(room, spot);
  const across = (c: Box) => Math.max(0, Math.min(box.right, c.right) - Math.max(box.left, c.left));
  const down = (c: Box) => Math.max(0, Math.min(box.bottom, c.bottom) - Math.max(box.top, c.top));
  return room.controls.reduce((sum, c) => sum + across(c) * down(c), 0);
}

/** The lifts the stack may stand at: from above the bars up to where its top meets the ceiling (the top of <main>), never higher and never below the gutter. */
function liftRange(room: ToastRoom): { base: number; highest: number } {
  const { height, stackHeight, gutter } = room;
  const ceiling = Math.max(gutter, room.ceiling ?? gutter);
  const highest = Math.max(gutter, height - ceiling - stackHeight);
  return { base: Math.min(gutter + room.bars, highest), highest };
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
 * Picks where the toast stack stands, so it covers no control (#4227): a function of the layout alone, so the same page gives the same spot whatever the theme or the order
 * things were drawn in (#4246). It floats over the page and takes no room from it. The first spot that covers none wins: bottom-centre above the bars along the bottom of the
 * page, then the same row slid sideways a step at a time out to both corners, then the next row a step higher, up to the top of the page's <main> (`ceiling`): never over the
 * top bar, never outside the window. `previous` is kept while it still covers nothing; the caller passes it only while the layout is unchanged and the stack has not grown,
 * so a toast that leaves does not move the rest. When every spot covers a control (a page of large buttons: Production's stat tiles at 960x400), the stack stands where it
 * covers the least of them, the lowest and most central of those, which over a page of nothing but controls is bottom-centre.
 */
export function chooseToastSpot(room: ToastRoom, previous?: ToastSpot): ToastSpot {
  const { width, stackWidth, gutter } = room;
  const { base, highest } = liftRange(room);
  const start = Math.max(0, room.start ?? 0);
  const right = Math.max(gutter, width - gutter - stackWidth);
  // Right of the rail where the window has room for it, else as far left as the stack can stand.
  const left = clamp(start + gutter, gutter, right);
  const centre = clamp(Math.round((start + width - stackWidth) / 2), left, right);
  if (previous && previous.lift >= base && previous.lift <= highest && previous.x >= left && previous.x <= right && coveredAt(room, previous) === 0)
    return previous;
  const xs = columns(centre, left, right);
  // Every row from above the bars a step at a time, and the top row itself, which the steps may pass over.
  const lifts: number[] = [];
  for (let lift = base; lift < highest; lift += RISE_STEP) lifts.push(lift);
  lifts.push(highest);
  let best = { spot: { x: centre, lift: base }, area: Number.POSITIVE_INFINITY };
  for (const lift of lifts) {
    // Only the controls across this row's band can be covered from it: a row with none is clear at the centre, and the rest are tried against fewer boxes.
    const band = { ...room, controls: room.controls.filter((c) => c.top < room.height - lift && c.bottom > room.height - lift - room.stackHeight) };
    for (const x of xs) {
      const spot = { x, lift };
      if (coveredAt(band, spot) === 0) return spot;
      const area = coveredArea(band, spot);
      if (area < best.area) best = { spot, area };
    }
  }
  return best.spot;
}

/**
 * How many toasts of a stack of `wanted` show, and where: the most that have a spot covering no control (`chooseToastSpot`), down to one; the rest wait their turn,
 * counted in the top toast. A single toast that cannot cover none stands where it covers the least. `stackHeight(n)` is the height of a stack of `n`.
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

/**
 * A label a narrator clicks to set its control ("Master before encoding", a mastering chain's radio row) is a control too (#4246): a `<label>` bound to one, and a row with
 * the role of a radio, a checkbox or a switch, even though it holds the input it sets. Any other element that holds controls of its own is an area, not a control.
 */
const CLICKABLE_ROW = 'label, [role="radio"], [role="checkbox"], [role="switch"], [role="option"], [role="menuitemradio"], [role="menuitemcheckbox"]';
const isControl = (el: Element): boolean =>
  el instanceof HTMLLabelElement ? el.control !== null : el.matches(CLICKABLE_ROW) || el.querySelector(CONTROLS) === null;

/** Where each ancestor clips what it holds, read once per placement: many controls share a few scrolling columns. */
type ClipCache = Map<Element, DOMRect | null>;

/** The part of `el` a narrator can see, or null: what a scrolling area or the window clips is not there, nor is a control another layer hides. */
function visibleBox(el: Element, clips: ClipCache): Box | null {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return null;
  if (getComputedStyle(el).visibility === 'hidden') return null;
  let { left, top, right, bottom } = rect;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    let clip = clips.get(up);
    if (clip === undefined) {
      const style = getComputedStyle(up);
      clip = style.overflowX === 'visible' && style.overflowY === 'visible' ? null : up.getBoundingClientRect();
      clips.set(up, clip);
    }
    if (clip === null) continue;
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

/** An open menu, popover or listbox, and the navigation drawer: the toasts keep off the whole of it, not only its controls (#4246: a toast over the Booth's chapter menu took the click meant for it). */
const OPEN_LAYERS = '[role="menu"], [role="listbox"], [data-popover-popup], [data-nav-drawer-backdrop] > *';

/**
 * The controls the toasts must keep off right now: those of the open dialog while one is open (the page behind its scrim is out of reach), and its title, else the page's;
 * and the focused element either way. A focusable area that holds controls of its own (Editing's script, a list with `tabindex`) is not one: its controls are, and the
 * toast may stand over the rest of it, as it may over any reading area larger than a quarter of the window. A clickable label is a control (`isControl`).
 */
function controlBoxes(region: HTMLElement): Box[] {
  const layer = openModalLayer();
  const wanted = `${CONTROLS}, label`;
  const found = new Set<Element>((layer ?? document).querySelectorAll(layer ? `${wanted}, h1, h2, h3, [data-dialog-title]` : wanted));
  const focused = document.activeElement;
  if (focused && focused !== document.body) found.add(focused);
  const area = window.innerWidth * window.innerHeight;
  const clips: ClipCache = new Map();
  const boxes: Box[] = [];
  for (const el of found) {
    if (region.contains(el) || el.closest('[inert], [aria-hidden="true"]') || !isControl(el)) continue;
    const box = visibleBox(el, clips);
    if (box && (box.right - box.left) * (box.bottom - box.top) <= area * AREA_MAX_SHARE) boxes.push(box);
  }
  for (const layer of document.querySelectorAll(OPEN_LAYERS)) {
    if (region.contains(layer) || layer.closest('[hidden], [inert], [aria-hidden="true"], [data-ending-style], [data-closed]')) continue;
    const box = visibleBox(layer, clips);
    if (box) boxes.push(box);
  }
  return boxes;
}

/** A toast's height and the gap between two in the stack, in rem: `Toast.tsx` draws both from these, so the stack placed here is the stack drawn. */
export const TOAST_HEIGHT_REM = 3.5;
export const TOAST_GAP_REM = 0.5;

/**
 * Where the page's own content begins, from the window's top: the bottom of the shell's top bar (`<header>` inside `<main id="main-content">`, AppShell.tsx), else the top
 * of `<main>`, else the window's top. A toast never stands above it (#4246): `<main>` holds the top bar, so its own top is the window's.
 */
export function toastCeiling(): number {
  const main = document.getElementById('main-content');
  const bar = main?.querySelector(':scope > header')?.getBoundingClientRect();
  if (bar && bar.height > 0) return Math.round(bar.bottom);
  const box = main?.getBoundingClientRect();
  return box && box.height > 0 ? Math.round(Math.max(0, box.top)) : 0;
}

/** Where the page's own content begins from the window's left: the left of `<main>` (right of the navigation rail; 0 when the rail is a drawer). */
export function toastStart(): number {
  const box = document.getElementById('main-content')?.getBoundingClientRect();
  return box && box.width > 0 ? Math.round(Math.max(0, box.left)) : 0;
}

/** What the last placement saw: the layout (everything but the stack's own width), how many toasts were wanted and fitted, and where the stack stood. */
type LastPlacement = { layout: string; wanted: number; fit: number; spot: ToastSpot };

/**
 * Stands the toast region where it covers no control (`fitToastStack`), as a transform on a region fixed to the window's bottom-left corner, so the page keeps its whole
 * height and no space is reserved for a toast. Returns how many of the `wanted` toasts fit there (one at least); the region shows that many and the rest wait, a toast
 * that was showing included: a toast is never kept in a spot where it covers a control (#4246). Looks again when the stack or the window changes size, when anything scrolls, when the page's content
 * changes, and when a dialog opens or closes. Over an open dialog the bars of the page behind it do not lift the stack.
 *
 * Stable (#4246): the stack is placed as wide as it can be drawn and centred in that box, so its spot and count do not depend on which toasts show; while the layout is
 * the same, the stack keeps its spot as long as that covers nothing (a toast leaving moves neither the rest nor their centre), and the count only goes down until the
 * toasts wanted or the layout change.
 */
export function useToastPlacement(region: RefObject<HTMLElement | null>, wanted: number): { fit: number; settled: boolean } {
  // One toast until the first placement: mounting every toast for one commit and then trimming them would start (and restart) their timers and announcements. `for` is the
  // count wanted when it was placed: until a placement has seen the current count, which toasts wait is not known yet (`settled`).
  const [placed, setPlaced] = useState({ fit: Math.min(1, wanted), for: -1 });
  const last = useRef<LastPlacement | null>(null);
  useLayoutEffect(() => {
    const box = region.current;
    if (!box || wanted === 0) return;
    const root = document.documentElement;
    let frame = 0;
    const place = () => {
      frame = 0;
      const rem = Number.parseFloat(getComputedStyle(root).fontSize) || 16;
      const modal = root.hasAttribute('data-modal-open');
      const room = {
        width: window.innerWidth,
        height: window.innerHeight,
        // The page gutter is 1rem (`--page-gutter`, styles.css).
        gutter: rem,
        bars: modal ? 0 : Number.parseFloat(root.style.getPropertyValue(TOAST_CLEAR_VAR)) || 0,
        // Never over the top bar: the stack's top stays a gutter below it; nor over the navigation rail.
        ceiling: toastCeiling() + rem,
        start: toastStart(),
        controls: controlBoxes(box),
      };
      const layout = JSON.stringify([
        room.width,
        room.height,
        room.gutter,
        room.bars,
        room.ceiling,
        room.start,
        room.controls.map((c) => [c.left, c.top, c.right, c.bottom].map(Math.round)),
      ]);
      const same = last.current?.layout === layout ? last.current : null;
      const most = same && same.wanted === wanted ? same.fit : wanted;
      // Placed as the widest the stack can be (the region's `max-w`: 28rem, less the gutters), not as wide as it is drawn: the drawn width depends on which toasts show,
      // and a count chosen from one width could be wrong at the other (TypeScript review of #4253). The drawn stack is centred in that box, so it covers no more than it.
      const widest = Math.min(28 * rem, room.width - room.start - 2 * room.gutter);
      const placed = fitToastStack(
        { ...room, stackWidth: widest },
        (count) => Math.ceil((count * TOAST_HEIGHT_REM + (count - 1) * TOAST_GAP_REM) * rem),
        Math.min(most, wanted),
        same?.spot,
      );
      last.current = { layout, wanted, fit: placed.fit, spot: placed.spot };
      setPlaced((was) => (was.fit === placed.fit && was.for === wanted ? was : { fit: placed.fit, for: wanted }));
      const drawn = box.getBoundingClientRect().width;
      const transform = `translate(${Math.round(placed.spot.x + Math.max(0, widest - drawn) / 2)}px, ${-placed.spot.lift}px)`;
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
  return { fit: clamp(placed.fit, Math.min(1, wanted), wanted), settled: placed.for === wanted };
}
