import { useLayoutEffect, useRef } from 'react';

/** The history entry on screen: its key, and whether Back or Forward brought it. */
export type HistoryEntry = { key: string; popped: boolean };

/** How long a page is waited on to grow tall enough for the place it is being put back to. */
const SETTLE_MS = 2000;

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
    scroller.addEventListener('scroll', note, { passive: true });
    return () => scroller.removeEventListener('scroll', note);
  }, []);

  useLayoutEffect(() => {
    const before = shown.current;
    if (before.page === page && before.key === key) return;
    shown.current = { page, key };
    const scroller = mark.current?.parentElement;
    if (!scroller) return;
    if (!entry?.popped) {
      if (before.page !== page) scroller.scrollTop = 0;
      return;
    }
    const place = places.current.get(key) ?? 0;
    scroller.scrollTop = place;
    let set = scroller.scrollTop;
    if (set >= place) return;
    // The page is not tall enough yet (its skeleton): put it back as it grows, unless the page or the narrator has scrolled meanwhile.
    const watch = new MutationObserver(() => {
      if (scroller.scrollTop !== set) return stop();
      scroller.scrollTop = place;
      set = scroller.scrollTop;
      if (set >= place) stop();
    });
    const give = window.setTimeout(() => stop(), SETTLE_MS);
    function stop() {
      watch.disconnect();
      window.clearTimeout(give);
    }
    watch.observe(scroller, { childList: true, subtree: true });
    return stop;
  }, [page, key, entry?.popped]);

  return <span ref={mark} hidden />;
}
