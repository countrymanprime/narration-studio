import { useEffect, type RefObject } from 'react';

// The scroll shading of a box cut at its bottom edge: `Disclosure`'s `scrollCue` panel and the navigation's page list (AppShell).
// It is a mask, and a mask clips what lies outside the box's border box, which is where the one global focus ring is drawn (2px outline, 2px offset):
// a focusable box would lose its ring while more lies below. So the mask image is laid 4px past the box on every side and not clipped to it (`mask-clip: no-clip`): the ring
// lies on opaque mask at the top and sides, and the fade still starts 1.25rem above the box's bottom edge. It adds no focus outline of its own (focusRing.test.ts).
export const SCROLL_CUE =
  'data-[more-below]:[mask-image:linear-gradient(to_bottom,black_calc(100%-4px-1.25rem),transparent_calc(100%-4px))] data-[more-below]:[mask-size:calc(100%+8px)_calc(100%+8px)] data-[more-below]:[mask-position:-4px_-4px] data-[more-below]:[mask-repeat:no-repeat] data-[more-below]:[mask-clip:no-clip]';

/** Sets `data-more-below` on the box while more lies below its bottom edge; pair it with `SCROLL_CUE`. `mounted` changes when the box comes and goes. */
export function useScrollCue(box: RefObject<HTMLElement | null>, enabled: boolean, mounted?: boolean): void {
  useEffect(() => {
    const element = box.current;
    if (!enabled || !element) return;
    const update = () => {
      const more = element.scrollHeight - element.clientHeight - element.scrollTop > 1;
      if (more) element.setAttribute('data-more-below', '');
      else element.removeAttribute('data-more-below');
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    // The box's own size changes with the window and its content with the list; the observer is absent in jsdom.
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    observer?.observe(element);
    for (const child of Array.from(element.children)) observer?.observe(child);
    return () => {
      element.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [box, enabled, mounted]);
}
