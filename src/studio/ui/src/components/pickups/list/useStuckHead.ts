import { type RefObject, useLayoutEffect, useState } from 'react';
import { scrollerOf } from '../../../hooks/rowWindow';

/**
 * The card's title row and column headings, which stay at the top of the page area while the list scrolls under them (#4386), and the place
 * they say: the selected line while it is in sight, else the first line in sight under them. Their heights go on the card as
 * `--pickup-title` (where the headings stick) and `--pickup-head` (what a row scrolled into view stops below), both 0 where nothing sticks:
 * a card narrow enough to have no column headings, or a window too short to give the room.
 */
export function useStuckHead(card: RefObject<HTMLElement | null>, order: readonly string[], selected: string | null): number {
  const [place, setPlace] = useState(0);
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
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(heights);
    watch.observe(section);
    watch.observe(title);
    return () => watch.disconnect();
  });
  useLayoutEffect(() => {
    const section = card.current;
    if (!section) return;
    const area = scrollerOf(section);
    let frame = 0;
    const find = () => {
      frame = 0;
      const { top, bottom } = 'getBoundingClientRect' in area ? area.getBoundingClientRect() : { top: 0, bottom: area.innerHeight };
      const from = top + (parseFloat(section.style.getPropertyValue('--pickup-head')) || 0);
      const rows = [...section.querySelectorAll<HTMLElement>('tr[data-pk]')];
      const inSight = (row: HTMLElement) => {
        const at = row.getBoundingClientRect();
        return at.top >= from - 1 && at.bottom <= bottom + 1;
      };
      const row = rows.find((each) => each.dataset.pk === selected && inSight(each)) ?? rows.find((each) => each.getBoundingClientRect().bottom > from + 1);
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
