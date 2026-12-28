import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';

// Which rows of a long list to draw. The pipeline has a row for every chapter, each with seven tooltips, and a 5000-chapter book mounted all
// 35,000 of them in one commit (#1764: 29 s on a QA machine, 88 s in a slow sandbox). A windowed list draws the rows in view plus a margin
// and holds the place of the rest with two spacer rows. By default every drawn row is one height (`ROW_PX`) and a row's place is its index times
// it. A list whose rows differ (Pickups: a line that wraps, a chapter's band; #4351) says so with `RowSizes`: each row is estimated until it has
// been drawn once, then held at the height it measured.

/** The height of a drawn row once the list is windowed: two lines of chapter name and the stage cells. */
export const ROW_PX = 52;
/** A book of this many rows or fewer is drawn whole, with the rows at their natural height. */
export const WINDOW_AFTER = 150;
/** Rows drawn above and below the ones in view, so a wheel step or a page key never shows a blank. */
export const OVERSCAN = 8;
/** The visible height used until it has been measured (and where nothing is laid out, as in a unit test). */
const GUESS_HEIGHT = 800;

/**
 * A list whose rows differ in height. Each drawn row carries `data-window-key={keyOf(index)}`, which is how it is measured; `estimate` is its
 * height until then. Both must answer from the same list for as long as the object is the same one (memoise it on the list).
 */
export type RowSizes = {
  keyOf: (index: number) => string;
  estimate: (index: number) => number;
  /** The rows drawn with a kept one, so the keyboard can leave it for the next or previous row that takes focus. Absent: only the kept one. */
  with?: (index: number) => RowRange;
};

/** Where each row starts, and, last, where the list ends; `undefined` for rows of one height. */
type Offsets = readonly number[] | undefined;

const offsetOf = (offsets: Offsets, index: number): number => (offsets ? offsets[index]! : index * ROW_PX);

/** The row that holds the point `y` px into the list. Past the end of a list of one row height this is past its last row, which `rowWindow` bounds. */
function rowAt(offsets: Offsets, count: number, y: number): number {
  if (!offsets) return Math.max(0, Math.floor(y / ROW_PX));
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (offsets[middle]! <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Rows `start` to `end` (exclusive) of a list. */
export type RowRange = { start: number; end: number };

/**
 * The rows to draw for a view that starts `top` px into the rows and is `height` px tall: one range, or two when `keep` (a row that must stay
 * drawn wherever the view is, the one with focus, so scrolling away with the wheel never drops the keyboard to the page; -1 for none) lies
 * outside it. `span` is the rows drawn with the kept one (itself included); they are drawn alone, not with every row between them and the view.
 */
export function rowWindow(count: number, top: number, height: number, keep = -1, offsets?: readonly number[], span?: RowRange): RowRange[] {
  if (count <= 0) return [];
  let start = Math.max(0, rowAt(offsets, count, top) - OVERSCAN);
  const bottom = top + height;
  // The row the view ends in is drawn; a view that ends on a row's edge does not reach into that row.
  const last = rowAt(offsets, count, bottom);
  let end = Math.min(count, last + (offsetOf(offsets, last) < bottom ? 1 : 0) + OVERSCAN);
  // A view scrolled past either end still draws the rows nearest it.
  start = Math.min(start, count - 1);
  end = Math.max(end, start + 1);
  const view = { start, end };
  if (keep < 0 || keep >= count) return [view];
  const kept = span ?? { start: keep, end: keep + 1 };
  if (kept.end < view.start) return [kept, view];
  if (kept.start > view.end) return [view, kept];
  return [{ start: Math.min(start, kept.start), end: Math.max(end, kept.end) }];
}

const scrolls = (element: Element): boolean => {
  const { overflowY } = getComputedStyle(element);
  return (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && element.scrollHeight > element.clientHeight + 1;
};

/** The nearest ancestor that scrolls vertically (the page's main area), or the window. */
export function scrollerOf(element: Element): HTMLElement | Window {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (scrolls(parent)) return parent;
  }
  return window;
}

const isWindow = (scroller: HTMLElement | Window): scroller is Window => scroller === window;

/** A row in view and where it stands in the list, noted before the drawn rows or their heights change. */
type Anchor = { key: string; at: number };

const placeIn = (body: Element, row: Element): number => row.getBoundingClientRect().top - body.getBoundingClientRect().top;

function anchorIn(body: Element, scroller: HTMLElement | Window): Anchor | null {
  const edge = isWindow(scroller) ? 0 : scroller.getBoundingClientRect().top;
  const end = edge + (isWindow(scroller) ? window.innerHeight : scroller.clientHeight);
  for (const row of body.querySelectorAll<HTMLElement>('tr[data-window-key]')) {
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > edge && top < end) return { key: row.dataset.windowKey!, at: placeIn(body, row) };
  }
  return null;
}

const viewOf = (body: Element, scroller: HTMLElement | Window): { top: number; height: number } => {
  const edge = isWindow(scroller) ? 0 : scroller.getBoundingClientRect().top;
  const height = isWindow(scroller) ? window.innerHeight : scroller.clientHeight;
  return { top: edge - body.getBoundingClientRect().top, height: height || GUESS_HEIGHT };
};

/**
 * Scrolls the row at `index` of a windowed body to the middle of the view, for a row that is not drawn yet (a jump from the menu). The row
 * is drawn on the scroll that follows; the caller looks for it a frame later.
 */
export function revealRow(body: Element, index: number): void {
  const scroller = scrollerOf(body);
  const { top, height } = viewOf(body, scroller);
  const by = index * ROW_PX + ROW_PX / 2 - top - height / 2;
  if (isWindow(scroller)) scroller.scrollBy({ top: by });
  else scroller.scrollTop += by;
}

/**
 * The rows of a body to draw. `ref` goes on the `tbody`; `windowed` is false for a short list, which is drawn whole and listens to nothing.
 * The view is held as the first and last row in view, so a scroll re-renders only when a row boundary is crossed. `offsetOf` is where a row
 * starts, which is what the spacer rows are sized from.
 */
export function useRowWindow(count: number, keep: number, sizes?: RowSizes) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const scroller = useRef<HTMLElement | Window | null>(null);
  const windowed = count > WINDOW_AFTER;
  // Rows that differ are measured and followed from half that length, while the list is still drawn whole, so a list that grows past it (a click that
  // opens Show where is one row more) is windowed from the real heights and the place the narrator is at, not from estimates and the top.
  const tracking = sizes ? count > WINDOW_AFTER / 2 : windowed;
  // Only rows that differ are held in place: rows of one height never move.
  const measuredRows = Boolean(sizes);
  // The heights of the rows drawn so far, by key. A new map when one changes.
  const [measured, setMeasured] = useState<ReadonlyMap<string, number>>(() => new Map());
  const offsets = useMemo(() => {
    if (!sizes || !tracking) return undefined;
    const starts = [0];
    for (let index = 0; index < count; index++) starts.push(starts[index]! + (measured.get(sizes.keyOf(index)) ?? sizes.estimate(index)));
    return starts;
  }, [sizes, tracking, count, measured]);
  const [view, setView] = useState({ top: 0, height: GUESS_HEIGHT });
  const anchor = useRef<Anchor | null>(null);
  // End was pressed and nothing has scrolled or been pressed since: the list is kept at its end while it grows to its measured height.
  const toEnd = useRef(false);
  // Puts the noted row back where it was if the list has moved it, then notes the row now in view. A place in the list does not change with scrolling,
  // so only a change of what is drawn, or of its height, moves it.
  const holdStill = useCallback(() => {
    const body = ref.current;
    const scrolling = scroller.current;
    if (!body || !scrolling) return;
    // The box keeps its height until the next call, so a commit that takes rows out before it puts others in cannot leave the list briefly short:
    // WebKit then moves the scroll back to fit.
    const box = body.closest('table')?.parentElement;
    if (box) box.style.minHeight = '';
    const held = anchor.current;
    const row = held && body.querySelector(`tr[data-window-key="${CSS.escape(held.key)}"]`);
    const moved = row ? placeIn(body, row) - held.at : 0;
    if (Math.abs(moved) >= 0.5) {
      if (isWindow(scrolling)) scrolling.scrollBy({ top: moved });
      else scrolling.scrollTop += moved;
    }
    if (toEnd.current && !isWindow(scrolling) && scrolling.scrollTop + scrolling.clientHeight < scrolling.scrollHeight - 1) {
      // Not where the end would take the focused row off the top: its own top wins (a last line with more under it than the window holds, #4386).
      const focused = body.contains(document.activeElement) ? document.activeElement!.closest('tr') : null;
      const down = scrolling.scrollHeight - scrolling.clientHeight - scrolling.scrollTop;
      // A focused row already out of sight (End on a button in a row far from the end) holds nothing back. A pixel is rounding.
      const top = focused?.getBoundingClientRect().top;
      const areaTop = scrolling.getBoundingClientRect().top - 1;
      // Where the row's top may not pass: below whatever is stuck at the area's top, which the row's scroll margin says.
      const clear = areaTop + (focused ? parseFloat(getComputedStyle(focused).scrollMarginTop) || 0 : 0);
      if (top === undefined || top < areaTop || top - down >= clear) scrolling.scrollTop = scrolling.scrollHeight;
    }
    anchor.current = anchorIn(body, scrolling);
    if (box) box.style.minHeight = `${box.offsetHeight}px`;
  }, []);

  const measure = useCallback(() => {
    const body = ref.current;
    if (!body) return;
    scroller.current ??= scrollerOf(body);
    const { top, height } = viewOf(body, scroller.current);
    // Snapped to whole rows, so the same rows in view are the same state.
    const first = rowAt(offsets, count, top);
    const last = rowAt(offsets, count, Math.max(0, top + height));
    const from = offsetOf(offsets, first);
    const next = { top: from, height: offsetOf(offsets, last) + 1 - from };
    if (measuredRows) holdStill();
    setView((was) => (was.top === next.top && was.height === next.height ? was : next));
  }, [offsets, count, measuredRows, holdStill]);

  useLayoutEffect(() => {
    if (!tracking) return;
    scroller.current = null;
    measure();
    let frame = 0;
    const onScroll = () => {
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          measure();
        });
      }
    };
    const onResize = () => {
      scroller.current = null;
      onScroll();
    };
    // Scroll events do not bubble, so one capturing listener hears whichever element is the page's scroll area.
    window.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [tracking, measure]);

  const ranges: RowRange[] = windowed
    ? rowWindow(count, view.top, view.height, keep, offsets, keep < 0 ? undefined : sizes?.with?.(keep))
    : [{ start: 0, end: count }];
  const drawn = ranges.map(({ start, end }) => `${start}-${end}`).join();

  // The view holds still (#4351): a row's height is an estimate until it is drawn, so drawing rows above the view, or learning their height, would move
  // the lines being read. After every commit, before it is painted, the row noted in view is put back. The browser's own scroll anchoring is off for a
  // list of measured rows, so the move is corrected once (WebKit has none).
  useLayoutEffect(() => {
    if (sizes && tracking) holdStill();
  });
  useLayoutEffect(() => {
    if (!sizes || !tracking || !ref.current) return;
    const scrolling = scrollerOf(ref.current);
    const { style } = isWindow(scrolling) ? document.documentElement : scrolling;
    const before = style.overflowAnchor;
    style.overflowAnchor = 'none';
    return () => {
      style.overflowAnchor = before;
    };
  }, [sizes, tracking]);

  // A list that is no longer followed (a chapter's few lines after all of them) lets go of what was held for it: the table's height above all, which
  // would otherwise stay under five lines as tall as under all of them.
  useLayoutEffect(() => {
    if (!measuredRows || !tracking) return;
    // Looked up now: by the time of the cleanup the table may be gone (a chapter with no lines), and its box with it from the tree.
    const box = ref.current?.closest('table')?.parentElement;
    return () => {
      if (box) box.style.minHeight = '';
      anchor.current = null;
      toEnd.current = false;
    };
  }, [measuredRows, tracking]);

  useLayoutEffect(() => {
    if (!sizes || !tracking) return;
    // Home and End jump at once. The browser animates them, and putting a row back where it was stops that animation part of the way.
    const onKey = (event: KeyboardEvent) => {
      const body = ref.current;
      const target = event.target;
      // From the list or from no control at all: a picker, a menu or a text box keeps its own Home and End.
      const ours = body && (target === document.body || (target instanceof Element && body.contains(target) && !target.closest('input, textarea, select')));
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      toEnd.current = false;
      if (!ours || !plain || (event.key !== 'Home' && event.key !== 'End')) return;
      const scrolling = scrollerOf(body);
      if (isWindow(scrolling)) return;
      event.preventDefault();
      toEnd.current = event.key === 'End';
      scrolling.scrollTop = event.key === 'End' ? scrolling.scrollHeight : 0;
    };
    const away = () => {
      toEnd.current = false;
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('wheel', away, { capture: true, passive: true });
    window.addEventListener('pointerdown', away, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('wheel', away, { capture: true });
      window.removeEventListener('pointerdown', away, true);
    };
  }, [sizes, tracking]);

  // What the drawn rows stand at. A row that measures nothing (not laid out, as in a unit test) keeps its estimate.
  useLayoutEffect(() => {
    if (!sizes || !tracking || !ref.current) return;
    const changed: Array<[string, number]> = [];
    for (const row of ref.current.querySelectorAll<HTMLElement>('tr[data-window-key]')) {
      const height = row.getBoundingClientRect().height;
      const key = row.dataset.windowKey!;
      if (height > 0 && Math.abs((measured.get(key) ?? 0) - height) > 0.5) changed.push([key, height]);
    }
    if (changed.length > 0) setMeasured(new Map([...measured, ...changed]));
  }, [sizes, tracking, drawn, measured]);
  return { ref, windowed, tracking, ranges, offsetOf: (index: number) => offsetOf(offsets, index) };
}
