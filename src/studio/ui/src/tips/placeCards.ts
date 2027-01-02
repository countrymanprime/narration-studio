import { clamp } from '../clamp';

/** A place on the screen, in the window's pixels. */
export type Area = { left: number; top: number; width: number; height: number };
type Size = { width: number; height: number };

const EDGE = 12;
const GAP = 12;

const overlap = (a: Area, b: Area): number =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

/**
 * Where each card stands: below, above, right of or left of the place it explains, inside the window, over no lit place and no card before it.
 * Where no side is free, the side that covers the least.
 */
export function placeCards(lit: readonly Area[], sizes: readonly Size[], window: Size): { left: number; top: number }[] {
  const taken: Area[] = [...lit];
  return sizes.map((size, i) => {
    const at = lit[i]!;
    const middle = at.left + (at.width - size.width) / 2;
    const level = at.top + (at.height - size.height) / 2;
    const beside = [
      { left: middle, top: at.top + at.height + GAP },
      { left: middle, top: at.top - size.height - GAP },
      { left: at.left + at.width + GAP, top: level },
      { left: at.left - size.width - GAP, top: level },
    ];
    // Where a side is taken, past whatever took it: under or over a lit place or a card before this one.
    const past = taken.flatMap((other) => [
      { left: middle, top: other.top + other.height + GAP },
      { left: middle, top: other.top - size.height - GAP },
    ]);
    const boxes = [...beside, ...past].map(({ left, top }) => ({
      left: clamp(left, EDGE, window.width - size.width - EDGE),
      top: clamp(top, EDGE, window.height - size.height - EDGE),
      width: size.width,
      height: size.height,
    }));
    const covered = (box: Area) => taken.reduce((sum, other) => sum + overlap(box, other), 0);
    const best = boxes.reduce((chosen, box) => (covered(box) < covered(chosen) ? box : chosen));
    taken.push(best);
    return { left: best.left, top: best.top };
  });
}
