import { useLayoutEffect, useState, type RefObject } from 'react';

/** Narrower than this, the part the drawer leaves free holds no bar: the drawer is all there is to use then. */
export const MIN_FREE_WIDTH = 200;

/** How much of `box`'s right side a drawer at `drawerLeft` lies over, or 0 when it lies over none of it or leaves too little free to use. */
export function coverOf(box: { left: number; right: number }, drawerLeft: number): number {
  const cover = Math.max(0, box.right - drawerLeft);
  return drawerLeft - box.left >= MIN_FREE_WIDTH ? cover : 0;
}

/**
 * How many pixels of an element's right side the open drawer lies over (it does at a medium window width; beside the text it covers nothing),
 * with the element's own width, both read again when either changes size.
 */
export function useDrawerCover(ref: RefObject<HTMLElement | null>, open: boolean): { cover: number; width: number } {
  const [size, setSize] = useState({ cover: 0, width: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const slot = open ? document.querySelector<HTMLElement>('[data-drawer-slot]') : null;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const over = slot && getComputedStyle(slot).position === 'absolute';
      const next = { cover: over ? coverOf(box, slot.getBoundingClientRect().left) : 0, width: box.width };
      setSize((was) => (was.cover === next.cover && was.width === next.width ? was : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (slot) observer.observe(slot);
    return () => observer.disconnect();
  }, [ref, open]);
  return size;
}
