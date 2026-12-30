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

export const overlaps = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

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
 * How many toasts of a stack of `wanted` show, where, and how wide: the most that have a spot covering no control (`chooseToastSpot`), down to one, trying each width of
 * `widths` (widest first: a narrower stack fits a gap a wide one does not, its text wrapping within its two lines); the rest wait their turn, counted in the top toast.
 * With no clear spot for even one full toast, one `compact` toast is tried at each of its widths, on the grid and then by `fineClearSpot` over the whole window. With no
 * clear spot even for that: `strict` (a window at least `STRICT_MIN_WIDTH` wide, or a menu or popover open) shows none and every toast waits until a spot clears (#4246,
 * owner rule: no toast covers a control); otherwise one toast stands where it covers the least. `stackHeight(n)` is the height of n.
 */
export function fitToastStack(
  room: Omit<ToastRoom, 'stackHeight' | 'stackWidth'> & { stackWidth?: number },
  stackHeight: (count: number) => number,
  wanted: number,
  previous?: ToastSpot,
  options: { widths?: readonly number[]; strict?: boolean; compact?: { height: number; widths: readonly number[] } } = {},
): { spot: ToastSpot; fit: number; width: number; compact: boolean; stackHeight: number } {
  const widths = options.widths?.length ? options.widths : [room.stackWidth ?? 0];
  for (let fit = Math.max(1, wanted); fit >= 1; fit -= 1) {
    for (const width of widths) {
      const sized = { ...room, stackWidth: width, stackHeight: stackHeight(fit) };
      // The kept spot holds only at the width it was found at.
      const spot = chooseToastSpot(sized, width === widths[0] ? previous : undefined);
      if (coveredAt(sized, spot) === 0) return { spot, fit, width, compact: false, stackHeight: sized.stackHeight };
    }
  }
  // One toast on one line, narrower, in a gap the full toast does not fit (small-window walkthrough of #4253: on Proof at 960x400 no message was ever seen).
  const compact = options.compact;
  if (compact && wanted > 0) {
    for (const width of compact.widths) {
      const sized = { ...room, stackWidth: width, stackHeight: compact.height };
      const spot = chooseToastSpot(sized, previous);
      if (coveredAt(sized, spot) === 0) return { spot, fit: 1, width, compact: true, stackHeight: compact.height };
      // The grid steps 8 px up and 24 px across and stays above the bars along the bottom: a gap between rows, or low in the page beside a short bar, can fall between its
      // steps. A fine scan over the whole window finds it (designer, TypeScript and qa-breaker reviews of f49600f8e: hundreds of clear spots went unused).
      const fine = fineClearSpot(sized);
      if (fine) return { spot: fine, fit: 1, width, compact: true, stackHeight: compact.height };
    }
  }
  // Not even that: where a toast may never cover a control (`strict`: 960 px wide and up, or a menu or popover open) every toast waits, read out and counted, and shows
  // as soon as a spot is clear (owner rule: no toast covers a control); below 960 one stands where it covers the least.
  const width = compact?.widths[0] ?? widths[0]!;
  const height = compact?.height ?? stackHeight(1);
  const spot = chooseToastSpot({ ...room, stackWidth: width, stackHeight: height }, previous);
  return { spot, fit: options.strict && wanted > 0 ? 0 : Math.min(1, wanted), width, compact: compact !== undefined, stackHeight: height };
}

/** The steps of the fine scan for a clear spot (`fineClearSpot`), in px: up and across. */
const FINE_RISE = 2;
const FINE_SLIDE = 4;

/**
 * The lowest, most central spot over the whole window (the bars along the bottom included: their controls are among `controls`) where the stack covers no control, at a
 * fine step; null when there is none. It may stand over text and over rows nobody presses.
 */
export function fineClearSpot(room: ToastRoom): ToastSpot | null {
  const { width, stackWidth, gutter } = room;
  const ceiling = Math.max(gutter, room.ceiling ?? gutter);
  const highest = room.height - ceiling - room.stackHeight;
  const start = Math.max(0, room.start ?? 0);
  const right = width - gutter - stackWidth;
  const left = Math.max(start + gutter, gutter);
  if (highest < gutter || right < left) return null;
  const centre = clamp(Math.round((start + width - stackWidth) / 2), left, right);
  const xs = [centre];
  for (let step = FINE_SLIDE; centre - step >= left || centre + step <= right; step += FINE_SLIDE) {
    if (centre - step >= left) xs.push(centre - step);
    if (centre + step <= right) xs.push(centre + step);
  }
  for (let lift = gutter; lift <= highest; lift += FINE_RISE) {
    const band = { ...room, controls: room.controls.filter((c) => c.top < room.height - lift && c.bottom > room.height - lift - room.stackHeight) };
    for (const x of xs) {
      const spot = { x, lift };
      if (coveredAt(band, spot) === 0) return spot;
    }
  }
  return null;
}

/** From this window width up (the product's minimum, #4227) a toast never covers a control: with no clear spot it waits. */
const STRICT_MIN_WIDTH = 960;
/** A layer the toasts wait behind (the jump menu: `Dialog`'s palette width). */
export const TOASTS_WAIT = '[data-toasts-wait]';
/** How long the page must be still after a scroll before the stack is placed again. */
const SCROLL_SETTLE_MS = 150;
/** The narrowest a toast is drawn to fit a gap: 20rem. */
const NARROWEST_REM = 20;
/** The widths of a compact toast (one line), widest first: as wide as a full one where the gap allows, down to 16rem, where the text keeps about 70 px beside its buttons (qa-breaker B25 on #4253: at 14rem it had none). */
const COMPACT_WIDTHS_REM = [28, 24, 20, 16];

/** What a narrator presses or types in: the controls a toast must not cover. */
const CONTROLS =
  'button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="slider"], [role="checkbox"], [role="switch"], [role="radio"], [role="menuitem"], [role="option"], [tabindex]:not([tabindex="-1"])';

/** A focusable box larger than this share of the window is a reading area (a script, a canvas), not a control a toast must keep off. */
const AREA_MAX_SHARE = 0.25;

/**
 * A label a narrator clicks to set its control ("Master before encoding", a mastering chain's radio row) is a control too (#4246): a `<label>` bound to one, and a row with
 * the role of a radio, a checkbox or a switch, even though it holds the input it sets. Any other element that holds controls of its own is an area, not a control.
 */
// A table row a narrator presses (the `Table` primitive's `data-row`, a grid row that can be selected: Proof's notes, Story Bible's entries, Master & QC's files) is one
// too, whatever it holds (designer on #4253).
const PRESSABLE_ROW = 'tr[data-row], tr[data-pk], [role="row"][aria-selected]';
const CLICKABLE_ROW = `label, [role="radio"], [role="checkbox"], [role="switch"], [role="option"], [role="menuitemradio"], [role="menuitemcheckbox"], ${PRESSABLE_ROW}`;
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

/** Whether an open menu, popover or the navigation drawer is drawn. */
function layerOpen(): boolean {
  // A listbox can be part of a page; a menu, a popover and the drawer are only there while open.
  return [...document.querySelectorAll('[role="menu"], [data-popover-popup], [data-nav-drawer-backdrop] > *')].some(
    (open) =>
      !open.closest('[data-toast-region], [hidden], [inert], [aria-hidden="true"], [data-ending-style], [data-closed]') && open.getClientRects().length > 0,
  );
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
  const wanted = `${CONTROLS}, label, ${PRESSABLE_ROW}`;
  const found = new Set<Element>((layer ?? document).querySelectorAll(layer ? `${wanted}, h1, h2, h3, [data-dialog-title]` : wanted));
  const focused = document.activeElement;
  if (focused && focused !== document.body) found.add(focused);
  const area = window.innerWidth * window.innerHeight;
  const clips: ClipCache = new Map();
  const boxes: Box[] = [];
  for (const el of found) {
    // Behind a dialog the page is out of reach (`[aria-hidden]`); but a menu or popover hides the page from a screen reader too while its controls stay in sight and in
    // reach of the pointer, so they are kept clear (#4246: a toast stood over Editing's toolbar while its chapter menu was open).
    // A control that gives way to a message (`data-gives-way`) is not kept clear of: it hides while one would touch it.
    if (region.contains(el) || el.closest(layer ? '[inert], [aria-hidden="true"], [data-gives-way]' : '[inert], [data-gives-way]') || !isControl(el)) continue;
    const box = visibleBox(el, clips);
    // A label or a row that is pressed anywhere is a control whatever its size (Pickups' "Include 00:02:11 in the session" row at 960x400).
    if (box && (el.matches(CLICKABLE_ROW) || (box.right - box.left) * (box.bottom - box.top) <= area * AREA_MAX_SHARE)) boxes.push(box);
  }
  for (const open of document.querySelectorAll(OPEN_LAYERS)) {
    if (region.contains(open) || open.closest('[hidden], [inert], [aria-hidden="true"], [data-ending-style], [data-closed]')) continue;
    const box = visibleBox(open, clips);
    if (box) boxes.push(box);
  }
  return boxes;
}

/** A toast's height and the gap between two in the stack, in rem: `Toast.tsx` draws both from these, so the stack placed here is the stack drawn. */
export const TOAST_HEIGHT_REM = 3.5;
/** A compact toast's height: one line of text beside its 32 px buttons, with 2 px above and below. */
export const TOAST_COMPACT_HEIGHT_REM = 2.25;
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
type LastPlacement = {
  layout: string;
  size: string;
  wanted: number;
  fit: number;
  spot: ToastSpot;
  /** The stack's placed width and height, to tell whether a held stack now stands over a control. */
  stack: { width: number; height: number };
  transform?: string;
  maxWidth?: string;
};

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
export function useToastPlacement(
  region: RefObject<HTMLElement | null>,
  wanted: number,
  held = false,
  // F6 asked for a toast that waits: one is drawn where it covers the least, compact, while focus is on it.
  force = false,
  // Focus is in the stack: its x stays as it was while its spot does.
  focused = false,
): { fit: number; settled: boolean; compact: boolean } {
  // While the pointer rests on the stack nothing re-places it (qa-breaker B12 on #4253: a toast arriving widened the top one and moved the stack under the pointer).
  const holding = useRef(held);
  useLayoutEffect(() => {
    holding.current = held;
  }, [held]);
  const focusHold = useRef(focused);
  // Asks the placement for a frame (set by the placement effect while it runs).
  const placeAgain = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    focusHold.current = focused;
  }, [focused]);
  // One toast until the first placement: mounting every toast for one commit and then trimming them would start (and restart) their timers and announcements. `for` is the
  // count wanted when it was placed: until a placement has seen the current count, which toasts wait is not known yet (`settled`).
  // No toast before the first placement: one that might have no clear spot is never drawn and then taken back.
  const [placed, setPlaced] = useState({ fit: 0, for: -1, compact: false });
  const last = useRef<LastPlacement | null>(null);
  useLayoutEffect(() => {
    const box = region.current;
    if (!box) return;
    // An empty stack stands nowhere; a stack that changes keeps its transform while it is placed again, so it never jumps back to the default spot from under a pointer
    // (that jump fired a pointerleave and let go of the hold, qa-breaker B12 on #4253).
    if (wanted === 0) {
      box.style.removeProperty('transform');
      box.style.removeProperty('max-width');
      return;
    }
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
        // Over a dialog the page behind its scrim (its top bar and rail included) is out of reach: the stack may stand anywhere off the dialog's own controls.
        ceiling: modal ? rem : toastCeiling() + rem,
        start: modal ? 0 : toastStart(),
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
        // A toast drawn for F6 is a different placement from the one that made it wait.
        force,
      ]);
      // Scrolling alone does not move the stack while its spot stays clear (small-window walkthrough of #4253: it jumped at every wheel step); any other change places
      // it afresh, so the spot is a function of the layout.
      const same = last.current?.layout === layout ? last.current : null;
      // Held while the window keeps its size: the stack stays as it was drawn (put back if the effect started over); only a resize places it.
      const size = `${room.width}x${room.height}`;
      const held = last.current?.transform && last.current.size === size ? last.current : null;
      // A hold gives way to a menu or popover opened under the stack (qa-breaker B19 on #4253), and from 960 px wide to any control the page draws under it: no toast
      // covers a control, held or not (qa-breaker B1 on b32bfd567). Below 960 a page that changes under it is placed again once the pointer leaves (B18).
      const heldClear =
        held !== null &&
        !(
          (layerOpen() || room.width >= STRICT_MIN_WIDTH) &&
          coveredAt({ ...room, stackWidth: held.stack.width, stackHeight: held.stack.height }, held.spot) > 0
        );
      if (holding.current && held && heldClear) {
        if (box.style.transform !== held.transform) box.style.transform = held.transform!;
        if (held.maxWidth && box.style.maxWidth !== held.maxWidth) box.style.maxWidth = held.maxWidth;
        // Held at the count it shows: a toast that arrives meanwhile waits, and is read out as waiting (TypeScript review of ebc0c6ecb: an error was neither drawn nor
        // read until the pointer left).
        const fit = Math.min(held.fit, wanted);
        setPlaced((was) => (was.fit === fit && was.for === wanted ? was : { fit, for: wanted, compact: was.compact }));
        return;
      }
      const keep = same ?? (scrolled ? last.current : null);
      scrolled = false;
      const most = same && same.wanted === wanted ? same.fit : wanted;
      // Placed as the widest the stack can be (the region's `max-w`: 28rem, less the gutters), not as wide as it is drawn: the drawn width depends on which toasts show,
      // and a count chosen from one width could be wrong at the other (TypeScript review of #4253). The drawn stack is centred in that box, so it covers no more than it.
      const widest = Math.min(28 * rem, room.width - room.start - 2 * room.gutter);
      // Narrower stacks, 4rem at a time down to 20rem, for a gap the widest does not fit.
      const widths = [widest];
      for (let w = 24 * rem; w >= NARROWEST_REM * rem; w -= 4 * rem) if (w < widest) widths.push(w);
      // An open menu or popover is never covered, at any width (qa-breaker B20 on #4253): the toast waits rather than stand over it.
      const strict = !force && (room.width >= STRICT_MIN_WIDTH || layerOpen());
      const placed = fitToastStack(
        room,
        (count) => Math.ceil((count * TOAST_HEIGHT_REM + (count - 1) * TOAST_GAP_REM) * rem),
        Math.min(most, wanted),
        keep?.spot,
        {
          widths,
          strict,
          // The compact form is for where a toast would otherwise wait, or F6 asks for one that waits; below 960 wide a full toast stands where it covers the least.
          ...(strict || force
            ? { compact: { height: Math.ceil(TOAST_COMPACT_HEIGHT_REM * rem), widths: [...new Set(COMPACT_WIDTHS_REM.map((w) => Math.min(w * rem, widest)))] } }
            : {}),
        },
      );
      last.current = { layout, size, wanted, fit: placed.fit, spot: placed.spot, stack: { width: placed.width, height: placed.stackHeight } };
      setPlaced((was) =>
        was.fit === placed.fit && was.for === wanted && was.compact === placed.compact ? was : { fit: placed.fit, for: wanted, compact: placed.compact },
      );
      // The stack is drawn no wider than the width it was placed at, and centred in that box.
      const maxWidth = `${Math.floor(placed.width)}px`;
      if (box.style.maxWidth !== maxWidth) box.style.maxWidth = maxWidth;
      // Nothing drawn yet (the first pass, before the toast it places is drawn): the stack is taken as its placed width, so the toast does not appear off centre.
      const drawn = box.getBoundingClientRect().width || placed.width;
      // With focus in the stack and the spot kept, the stack is not centred again on its new width: a focused toast does not slide sideways when another joins or leaves
      // (qa-breaker B32 on 2145a9bfe: a focused Dismiss moved 191 px).
      // Only while the window keeps its size, and only where the stack still fits inside it (atlas: a resize with focus in the stack had kept it past the edge).
      const keptX =
        focusHold.current && keep?.transform && keep.size === size && keep.spot.x === placed.spot.x && keep.spot.lift === placed.spot.lift
          ? Number(/translate\((-?\d+)px/.exec(keep.transform)?.[1] ?? Number.NaN)
          : Number.NaN;
      // Inside the box placement checked clear of the controls: a stack that grew at a held x would stand past it, over a control (qa-breaker B1 on b32bfd567).
      const fits = keptX >= placed.spot.x - 0.5 && keptX + drawn <= placed.spot.x + placed.width + 0.5;
      const x = fits ? keptX : Math.round(placed.spot.x + Math.max(0, placed.width - drawn) / 2);
      const transform = `translate(${x}px, ${-placed.spot.lift}px)`;
      if (box.style.transform !== transform) box.style.transform = transform;
      last.current = { ...last.current!, transform, maxWidth };
    };
    let scrolled = false;
    // A scroll re-places the stack once it stops, not at every step: a toast that loses its room mid-scroll and finds it again a step later was taken away and put back
    // ten times in nine seconds (qa-breaker B14 on #4253). While it scrolls nothing else places it either (the controls it moves change the layout): the stack holds its
    // spot until the page is still (small-window walkthrough of #4253: it jumped four times in one scroll).
    let settle: number | undefined;
    let scrolling = false;
    const onScroll = () => {
      scrolled = true;
      scrolling = true;
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        scrolling = false;
        later();
      }, SCROLL_SETTLE_MS);
    };
    const later = () => {
      if (!scrolling && frame === 0) frame = window.requestAnimationFrame(place);
    };
    place();
    // A change of size places the stack at once, a scroll or not: only a scroll alone waits for the page to be still (qa-breaker B24 on #4253: a resize just after a
    // scroll was never placed, and the stack stood outside the window or over a dialog's buttons).
    const resized = () => {
      scrolling = false;
      window.clearTimeout(settle);
      if (frame === 0) frame = window.requestAnimationFrame(place);
    };
    placeAgain.current = resized;
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(resized);
    resize?.observe(box);
    // The bars' clearance and a dialog opening are attributes of the root; a page that draws new controls changes the body's tree.
    const changes = new MutationObserver(later);
    changes.observe(root, { attributes: true, attributeFilter: ['style', 'data-modal-open'] });
    // One call: a second `observe` of the same node replaces the first one's options (qa-breaker B3 on b32bfd567: the attributes call had dropped `childList`, so a
    // control drawn under a showing toast was avoided only after a resize). A panel, sheet or drawer that opens by an attribute rather than by being added (Script's
    // Chapters panel, the navigation drawer) places the stack again, and once more when its slide has ended; so does an element that becomes a control (`role`,
    // `tabindex`).
    changes.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['aria-expanded', 'data-open', 'data-closed', 'hidden', 'open', 'data-state', 'role', 'tabindex'],
    });
    document.addEventListener('transitionend', later, true);
    window.addEventListener('resize', resized);
    // Scroll does not bubble: capture it, so a column's scrolling is heard.
    window.addEventListener('scroll', onScroll, true);
    return () => {
      placeAgain.current = null;
      resize?.disconnect();
      changes.disconnect();
      window.removeEventListener('resize', resized);
      window.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('transitionend', later, true);
      window.cancelAnimationFrame(frame);
      window.clearTimeout(settle);
    };
    // Placed again when the hold ends: a stack held through a page change stood over its controls after the pointer left (qa-breaker B18 on #4253).
  }, [region, wanted, force, held]);
  // When focus leaves the stack, a stack whose x was held for the focused toast is placed again (qa-breaker B1 on b32bfd567: it stood over controls for 20 s).
  useLayoutEffect(() => {
    if (!focused) placeAgain.current?.();
  }, [focused]);
  return { fit: clamp(placed.fit, 0, wanted), settled: placed.for === wanted, compact: placed.compact && placed.fit > 0 };
}
