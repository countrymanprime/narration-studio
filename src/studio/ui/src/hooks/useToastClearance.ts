import { useEffect, type RefObject } from 'react';

/** The CSS variable holding how far the bars along the bottom reach up from the window's edge: what a fixed element (the toast stack, the background check's chip, a popover's room) keeps clear of. */
export const TOAST_CLEAR_VAR = '--toast-clear';

/**
 * The bars along the bottom of the page right now (the Booth's footer, and its setup notice above it), whose heights add up. A bar that
 * `follows` the window (it sits in a column that scrolls, as Editing's playback bar and waveform dock do) is cleared by where its top edge
 * stands now, not by its height: part of it may lie below the column's edge, and its top moves as the column scrolls.
 */
const bars = new Map<HTMLElement, boolean>();

function apply(): void {
  const root = document.documentElement;
  if (bars.size === 0) {
    root.style.removeProperty(TOAST_CLEAR_VAR);
    return;
  }
  let total = 0;
  let top = Number.POSITIVE_INFINITY;
  bars.forEach((follows, bar) => {
    const rect = bar.getBoundingClientRect();
    if (!follows) {
      total += rect.height + (Number.parseFloat(getComputedStyle(bar).marginBottom) || 0);
      return;
    }
    if (rect.height > 0 && Number.isFinite(rect.top)) top = Math.min(top, rect.top);
  });
  // Everything from the highest following bar's top edge down to the window's bottom (the other bars, and the gap the page keeps between them) is cleared.
  const fromTop = top < window.innerHeight ? window.innerHeight - top : 0;
  root.style.setProperty(TOAST_CLEAR_VAR, `${Math.ceil(Math.max(total, fromTop))}px`);
}

/**
 * Registers a bar along the bottom of the page (the Booth's footer, and the setup notice above it) in `--toast-clear`: while `bar` is
 * mounted, the root holds the bar's height and its bottom margin, for what is drawn over the window's bottom edge (the toast stack, a corner chip, a popover's room). Bars add up,
 * so a corner chip clears both. Follows each bar as it grows or shrinks, and drops it
 * when the last one unmounts. `active` false leaves the bar out (a bar that only needs clearing in one layout). `follows` is for a
 * bar inside a column that scrolls: the clearance is the distance from its top edge to the window's bottom, read again on every scroll.
 */
export function useToastClearance(bar: RefObject<HTMLElement | null>, active = true, follows = false): void {
  useEffect(() => {
    const element = bar.current;
    if (!element || !active) return;
    bars.set(element, follows);
    apply();
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(apply);
    observer?.observe(element);
    window.addEventListener('resize', apply);
    // Scroll does not bubble: capture it, so a column's scrolling is heard. Only a following bar needs it, and the first layout to settle.
    if (follows) window.addEventListener('scroll', apply, true);
    const settled = follows ? requestAnimationFrame(apply) : 0;
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', apply);
      if (follows) window.removeEventListener('scroll', apply, true);
      cancelAnimationFrame(settled);
      bars.delete(element);
      apply();
    };
  }, [bar, active, follows]);
}
