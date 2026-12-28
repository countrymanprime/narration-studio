import { useLayoutEffect, useRef } from 'react';

/**
 * The history entry on screen: what tells it from every other entry, and whether Back or Forward brought it. The router's key alone does not: an
 * entry it did not make (a typed hash) has the key of the first one loaded, so the caller adds the entry's position.
 */
export type HistoryEntry = { key: string; popped: boolean };

/** How long a page is held at the place it is being put back to, while it fills. */
const SETTLE_MS = 2000;

/** The narrator's own input: from then on the place is theirs. */
const NARRATOR = ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const;

/** The mark of a box that scrolls inside a page and keeps its place too; the value tells it from the page's other boxes. */
const KEPT_BOX = 'data-keep-scroll';
const boxOf = (scroller: HTMLElement, name: string): HTMLElement | null =>
  [...scroller.querySelectorAll<HTMLElement>(`[${KEPT_BOX}]`)].find((box) => box.getAttribute(KEPT_BOX) === name) ?? null;

const GONE = 'kept-places-gone';
const NOTE = 'kept-places-note';
/** Says that a box was drawn anew (another entry was opened): its place is where it stands now, not where a box of the same name once stood. */
export const noteBoxes = (within: Element | null): void => void within?.dispatchEvent(new CustomEvent(NOTE, { bubbles: true }));
/** Says that what a page's kept places were places in is gone (the open entry was deleted): the page and its boxes start at the top. */
export const startAtTop = (within: Element | null): void => void within?.dispatchEvent(new CustomEvent(GONE, { bubbles: true }));

/**
 * Puts the scroller at `place` and holds it there while the page fills: a page still loading is too short for the place, and content that then
 * arrives above what is in view moves it on. Ends after `SETTLE_MS`, or at once when the narrator wheels, presses or types.
 */
function holdAt(find: () => HTMLElement | null, place: number): () => void {
  let frame = 0;
  const hold = () => {
    const scroller = find();
    if (scroller && scroller.scrollTop !== place) scroller.scrollTop = place;
    frame = requestAnimationFrame(hold);
  };
  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(give);
    for (const type of NARRATOR) window.removeEventListener(type, stop, true);
  }
  const give = window.setTimeout(stop, SETTLE_MS);
  for (const type of NARRATOR) window.addEventListener(type, stop, { capture: true, passive: true });
  hold();
  return stop;
}

/**
 * Where the shell's scroller stands after a move (#4273): a page reached by navigation or a link opens at its top, Back and Forward return to
 * where the narrator was, and a move within a page (a chapter, a section of Settings) leaves it alone. Placed first in the scroller, so it runs
 * before anything on the new page scrolls to a line, a section or a chapter of its own. `places` is kept by the caller, above the Booth, which
 * draws without this scroller (#4946). A box inside the page that scrolls on its own keeps its place the same way when it is marked
 * `data-keep-scroll` (#4980).
 */
export function PageScroll({ page, entry, places }: { page: string; entry?: HistoryEntry; places: Map<string, number> }) {
  const mark = useRef<HTMLSpanElement>(null);
  const key = entry?.key ?? page;
  // Null until the first effect: a scroller drawn anew (the shell back after the Booth) has a place to put back too.
  const shown = useRef<{ page: string; key: string } | null>(null);
  const holds = useRef<(() => void)[]>([]);

  useLayoutEffect(() => {
    const scroller = mark.current?.parentElement;
    if (!scroller) return;
    // A scroll does not bubble, so the marked boxes are heard on the way down.
    const note = (event: Event) => {
      const at = event.target as HTMLElement;
      const box = at === scroller ? '' : at.getAttribute(KEPT_BOX);
      if (shown.current && box !== null) places.set(box ? `${shown.current.key}\n${box}` : shown.current.key, at.scrollTop);
    };
    const gone = () => {
      holds.current.forEach((stop) => stop());
      const key = shown.current?.key;
      for (const kept of places.keys()) if (kept === key || kept.startsWith(`${key}\n`)) places.delete(kept);
      for (const box of [scroller, ...scroller.querySelectorAll<HTMLElement>(`[${KEPT_BOX}]`)]) box.scrollTop = 0;
    };
    scroller.addEventListener('scroll', note, { capture: true, passive: true });
    scroller.addEventListener(GONE, gone);
    const noteAll = () => {
      for (const box of scroller.querySelectorAll<HTMLElement>(`[${KEPT_BOX}]`)) note({ target: box } as unknown as Event);
    };
    scroller.addEventListener(NOTE, noteAll);
    return () => {
      scroller.removeEventListener('scroll', note, { capture: true });
      scroller.removeEventListener(GONE, gone);
      scroller.removeEventListener(NOTE, noteAll);
    };
  }, [places]);

  useLayoutEffect(() => {
    const before = shown.current;
    if (before?.page === page && before.key === key) return;
    shown.current = { page, key };
    const scroller = mark.current?.parentElement;
    if (!scroller) return;
    const place = entry?.popped ? places.get(key) : undefined;
    holds.current = entry?.popped
      ? [...places].filter(([kept]) => kept.startsWith(`${key}\n`)).map(([kept, at]) => holdAt(() => boxOf(scroller, kept.slice(key.length + 1)), at))
      : [];
    if (place !== undefined) holds.current.push(holdAt(() => scroller, place));
    else {
      if (before && before.page !== page) scroller.scrollTop = 0;
      // Where an entry stands before anything scrolls: a chapter stepped to is left at the place carried into it.
      places.set(key, scroller.scrollTop);
    }
    // The boxes too: a new history entry on the same page may see no scroll of theirs before it is left.
    if (!entry?.popped)
      for (const box of scroller.querySelectorAll<HTMLElement>(`[${KEPT_BOX}]`)) places.set(`${key}\n${box.getAttribute(KEPT_BOX)}`, box.scrollTop);
    return () => holds.current.forEach((stop) => stop());
  }, [page, key, entry?.popped, places]);

  return <span ref={mark} hidden />;
}
