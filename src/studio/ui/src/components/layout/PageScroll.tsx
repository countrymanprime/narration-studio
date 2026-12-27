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

/** Ends the hold in progress, if there is one. */
let letGo: (() => void) | null = null;
/** For a page that has something to show which the kept place does not (Proof's chosen note, #4909): the place is the page's from here. */
export const letGoOfKeptPlace = (): void => letGo?.();

/**
 * Puts the scroller at `place` and holds it there while the page fills: a page still loading is too short for the place, and content that then
 * arrives above what is in view moves it on. Ends after `SETTLE_MS`, or at once when the narrator wheels, presses or types.
 */
function holdAt(scroller: HTMLElement, place: number): () => void {
  let frame = 0;
  const hold = () => {
    if (scroller.scrollTop !== place) scroller.scrollTop = place;
    frame = requestAnimationFrame(hold);
  };
  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(give);
    for (const type of NARRATOR) window.removeEventListener(type, stop, true);
    if (letGo === stop) letGo = null;
  }
  letGo = stop;
  const give = window.setTimeout(stop, SETTLE_MS);
  for (const type of NARRATOR) window.addEventListener(type, stop, { capture: true, passive: true });
  hold();
  return stop;
}

/**
 * Where the shell's scroller stands after a move (#4273): a page reached by navigation or a link opens at its top, Back and Forward return to
 * where the narrator was, and a move within a page (a chapter, a section of Settings) leaves it alone. Placed first in the scroller, so it runs
 * before anything on the new page scrolls to a line, a section or a chapter of its own.
 */
export function PageScroll({ page, entry }: { page: string; entry?: HistoryEntry }) {
  const mark = useRef<HTMLSpanElement>(null);
  const places = useRef(new Map<string, number>());
  const key = entry?.key ?? page;
  const shown = useRef({ page, key });

  useLayoutEffect(() => {
    const scroller = mark.current?.parentElement;
    if (!scroller) return;
    const note = () => places.current.set(shown.current.key, scroller.scrollTop);
    note();
    scroller.addEventListener('scroll', note, { passive: true });
    return () => scroller.removeEventListener('scroll', note);
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    if (before.page === page && before.key === key) return;
    shown.current = { page, key };
    const scroller = mark.current?.parentElement;
    if (!scroller) return;
    const place = entry?.popped ? places.current.get(key) : undefined;
    if (place !== undefined) return holdAt(scroller, place);
    if (before.page !== page) scroller.scrollTop = 0;
    // Where an entry stands before anything scrolls: a chapter stepped to is left at the place carried into it.
    places.current.set(key, scroller.scrollTop);
  }, [page, key, entry?.popped]);

  return <span ref={mark} hidden />;
}
