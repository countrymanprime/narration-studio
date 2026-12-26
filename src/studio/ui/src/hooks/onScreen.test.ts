// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { onScreen } from './onScreen';

/** A box from `top` to `bottom` in the page, and whatever is drawn over its middle. */
function laidOut(top: number, bottom: number, over?: Element) {
  const el = document.body.appendChild(document.createElement('div'));
  el.getBoundingClientRect = () => ({ top, bottom, left: 0, width: 100 }) as DOMRect;
  document.elementFromPoint = () => over ?? el;
  return el;
}

describe('onScreen', () => {
  const real = document.elementFromPoint;
  afterEach(() => {
    document.elementFromPoint = real;
    document.body.replaceChildren();
  });

  it('is false for nothing, and true where nothing is laid out', () => {
    expect(onScreen(null)).toBe(false);
    Object.assign(document, { elementFromPoint: undefined });
    expect(onScreen(document.body)).toBe(true);
  });

  it('is true for what is in the window with nothing over it', () => {
    expect(onScreen(laidOut(10, 30))).toBe(true);
  });

  it('is false when scrolled out of the window, or under something else', () => {
    expect(onScreen(laidOut(-50, -10))).toBe(false);
    expect(onScreen(laidOut(10, 30, document.body))).toBe(false);
  });
});
