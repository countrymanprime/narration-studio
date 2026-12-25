import { useEffect, useState } from 'react';

/**
 * How tall the page's scroll area leaves a panel that stays in view beside a scrolling list (Proof's Inspector, the Pickups session): the area's
 * height less its padding (the page gutter), whatever stands above and below it in the window. Undefined until measured. `card` is the panel or
 * its wrapper, held in state so it is measured when it first draws.
 */
export function usePageAreaHeight(card: HTMLElement | null): number | undefined {
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const area = card?.parentElement?.closest<HTMLElement>('.overflow-y-auto');
    if (!area) return;
    const measure = () => {
      const style = getComputedStyle(area);
      setHeight(area.clientHeight - Number.parseFloat(style.paddingTop || '0') - Number.parseFloat(style.paddingBottom || '0') || undefined);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    observer?.observe(area);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [card]);
  return height;
}
