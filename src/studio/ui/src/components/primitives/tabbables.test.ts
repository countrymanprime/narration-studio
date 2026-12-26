// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { outOfTabSight, tabStopPast } from './tabbables';

afterEach(() => {
  document.body.innerHTML = '';
});

const place = (element: Element, top: number, height: number) => {
  element.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
};

/** An area 0 to 400 px high with a fade of `fade` px, holding one button per top, each 20 px high. */
function area(fade: string, tops: number[]) {
  document.body.innerHTML = `<div data-tab-in-view="${fade}">${tops.map((_, i) => `<button id="b${i}">b</button>`).join('')}</div><button id="after">after</button>`;
  place(document.querySelector('[data-tab-in-view]')!, 0, 400);
  const buttons = tops.map((top, i) => {
    const button = document.getElementById(`b${i}`)!;
    place(button, top, 20);
    return button;
  });
  return { buttons, after: document.getElementById('after')! };
}

describe('outOfTabSight', () => {
  it('counts any part showing as in sight where the area has no fade', () => {
    const { buttons } = area('', [-10, 390, 400, -20]);
    expect(buttons.map((button) => outOfTabSight(button))).toEqual([false, false, true, true]);
  });

  it('counts a control under the fade as out of sight', () => {
    const { buttons } = area('90', [89, 90, 290, 291]);
    expect(buttons.map((button) => outOfTabSight(button))).toEqual([true, false, false, true]);
  });
});

describe('tabStopPast', () => {
  it('goes on to the next control in sight, either way, and round the page', () => {
    const { buttons, after } = area('90', [-500, 100, 900]);
    expect(tabStopPast(buttons[0], false)).toBe(buttons[1]);
    expect(tabStopPast(buttons[2], false)).toBe(after);
    expect(tabStopPast(buttons[2], true)).toBe(buttons[1]);
    expect(tabStopPast(buttons[0], true)).toBe(after);
  });
});

describe('a drawer over the text', () => {
  it('counts a control behind it as out of sight, and not one beside it or behind a hidden one', () => {
    const { buttons } = area('90', [100]);
    const cover = document.body.appendChild(document.createElement('aside'));
    cover.setAttribute('data-tab-cover', '');
    cover.getBoundingClientRect = () => ({ left: 100, right: 400, top: 0, bottom: 400 }) as DOMRect;
    const at = (left: number) => (buttons[0].getBoundingClientRect = () => ({ left, width: 20, top: 100, bottom: 120, height: 20 }) as DOMRect);
    at(200);
    expect(outOfTabSight(buttons[0])).toBe(true);
    at(10);
    expect(outOfTabSight(buttons[0])).toBe(false);
    at(200);
    cover.hidden = true;
    expect(outOfTabSight(buttons[0])).toBe(false);
  });
});
