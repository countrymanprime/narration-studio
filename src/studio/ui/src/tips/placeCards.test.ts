import { describe, expect, it } from 'vitest';
import { placeCards, type Area } from './placeCards';

const window = { width: 1000, height: 700 };
const card = { width: 300, height: 100 };
const meets = (a: Area, b: Area) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

describe('where the guide’s cards stand', () => {
  it('stands under its place when there is room, else over it', () => {
    const [under, over] = placeCards(
      [
        { left: 400, top: 100, width: 100, height: 40 },
        { left: 400, top: 640, width: 100, height: 40 },
      ],
      [card, card],
      window,
    );
    expect(under).toEqual({ left: 300, top: 152 });
    expect(over).toEqual({ left: 300, top: 528 });
  });

  it('stays in the window and covers no lit place or other card', () => {
    const lit = [
      { left: 0, top: 0, width: 60, height: 30 },
      { left: 70, top: 0, width: 60, height: 30 },
      { left: 940, top: 670, width: 60, height: 30 },
    ];
    const placed = placeCards(lit, [card, card, card], window).map((at) => ({ ...at, ...card }));
    for (const box of placed) {
      expect(box.left >= 0 && box.top >= 0 && box.left + box.width <= window.width && box.top + box.height <= window.height).toBe(true);
      for (const other of [...lit, ...placed.filter((p) => p !== box)])
        expect(meets(box, other), `${JSON.stringify(box)} ${JSON.stringify(other)}`).toBe(false);
    }
  });
});
