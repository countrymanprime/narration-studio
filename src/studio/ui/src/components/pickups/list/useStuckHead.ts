import { type RefObject, useLayoutEffect, useState } from 'react';
import { scrollerOf } from '../../../hooks/rowWindow';

/**
 * The card's title row and column headings, which stay at the top of the page area while the list scrolls under them (#4386). Their heights go
 * on the card as `--pickup-title` (where the headings stick) and `--pickup-head` (what a row scrolled into view stops below), both 0 where
 * nothing sticks: a card narrow enough to have no column headings, or a window too short to give the room.
 */
export function useStuckHeights(card: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const section = card.current;
    const title = section?.querySelector<HTMLElement>('[data-pickup-title]');
    if (!section || !title) return;
    const heights = () => {
      const stuck = getComputedStyle(title).position === 'sticky';
      const top = stuck ? title.offsetHeight : 0;
      const headings = stuck ? (section.querySelector<HTMLElement>('thead')?.offsetHeight ?? 0) : 0;
      section.style.setProperty('--pickup-title', `${top}px`);
      section.style.setProperty('--pickup-head', `${top + headings}px`);
    };
    heights();
    // The card changes size when its table arrives or its width changes; a window too short to stick changes no size of the card.
    window.addEventListener('resize', heights);
    const watch = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(heights);
    watch?.observe(section);
    watch?.observe(title);
    return () => {
      window.removeEventListener('resize', heights);
      watch?.disconnect();
    };
  }, [card]);
}

/** The line the narrator is on as the list stands: the selected one if it is in sight under the stuck title and headings, else the first in sight. */
export function lineInSight(section: HTMLElement, selected: string | null): HTMLElement | undefined {
  const area = scrollerOf(section);
  const { top, bottom } = 'getBoundingClientRect' in area ? area.getBoundingClientRect() : { top: 0, bottom: area.innerHeight };
  const from = top + (parseFloat(section.style.getPropertyValue('--pickup-head')) || 0);
  const rows = [...section.querySelectorAll<HTMLElement>('tr[data-pk]')];
  const inSight = (row: HTMLElement) => {
    const at = row.getBoundingClientRect();
    return at.top >= from - 1 && at.bottom <= bottom + 1;
  };
  return rows.find((each) => each.dataset.pk === selected && inSight(each)) ?? rows.find((each) => each.getBoundingClientRect().bottom > from + 1);
}

/**
 * The place the headings say: the selected line while it is in sight, else the first line in sight under them; 0 with no line. Held by the
 * component that draws it, so a new place draws that and not the whole table.
 */
export function usePlace(card: RefObject<HTMLElement | null>, order: readonly string[], selected: string | null): number {
  const [place, setPlace] = useState(0);
  useLayoutEffect(() => {
    const section = card.current;
    if (!section) return;
    const area = scrollerOf(section);
    let frame = 0;
    const find = () => {
      frame = 0;
      const row = lineInSight(section, selected);
      const at = row ? order.indexOf(row.dataset.pk!) : -1;
      setPlace(at + 1);
    };
    const later = () => {
      frame ||= requestAnimationFrame(find);
    };
    find();
    area.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  });
  return place;
}
