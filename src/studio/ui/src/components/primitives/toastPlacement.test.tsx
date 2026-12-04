// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ToastRegion, type ToastMessage } from './Toast';
import { chooseToastSpot, fitToastStack, type Box, type ToastRoom } from './toastPlacement';

// #4227: the toasts float over the page and take no room from it; a toast covers no control because of where it stands, not because space is kept for it.
const room = (over: Partial<ToastRoom> = {}): ToastRoom => ({
  width: 960,
  height: 600,
  stackWidth: 300,
  stackHeight: 56,
  gutter: 16,
  bars: 0,
  controls: [],
  ...over,
});
/** The box a spot gives the stack in `r`. */
const boxOf = (r: ToastRoom, spot: { x: number; lift: number }): Box => ({
  left: spot.x,
  right: spot.x + r.stackWidth,
  bottom: r.height - spot.lift,
  top: r.height - spot.lift - r.stackHeight,
});
const covers = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

describe('chooseToastSpot', () => {
  it('stands bottom-centre at the gutter on a page with nothing under it', () => {
    expect(chooseToastSpot(room())).toEqual({ x: 330, lift: 16 });
  });

  it('stands above the bars along the bottom of the page (the Booth footer and its notice)', () => {
    expect(chooseToastSpot(room({ bars: 120 }))).toEqual({ x: 330, lift: 136 });
  });

  it('never leaves the window, however tall the bars are', () => {
    const r = room({ height: 300, bars: 400 });
    const spot = chooseToastSpot(r);
    expect(boxOf(r, spot).top).toBeGreaterThanOrEqual(r.gutter);
  });

  it('slides sideways along its row, nearest the centre first, when a control is under the centre, the one that raised it included', () => {
    const raiser: Box = { left: 440, right: 520, top: 520, bottom: 560 };
    const r = room({ controls: [raiser] });
    const spot = chooseToastSpot(r);
    // 330 less eight steps of 24: the first left edge whose stack (300 wide) ends left of the control.
    expect(spot).toEqual({ x: 138, lift: 16 });
    expect(covers(boxOf(r, spot), raiser)).toBe(false);
  });

  it('stands where it covers the fewest controls when it cannot cover none', () => {
    // Two controls over the bottom half and one over the top half: every spot covers one at least.
    const wall: Box = { left: 0, right: 960, top: 300, bottom: 600 };
    const lone: Box = { left: 0, right: 960, top: 0, bottom: 300 };
    const r = room({ controls: [wall, { ...wall }, lone] });
    const spot = chooseToastSpot(r);
    const box = boxOf(r, spot);
    expect([wall, wall, lone].filter((b) => covers(box, b))).toHaveLength(1);
  });

  it('rises over the page when a row of controls runs the whole width, and covers none of them', () => {
    const row: Box[] = [0, 1, 2, 3].map((i) => ({ left: i * 240, right: i * 240 + 230, top: 540, bottom: 580 }));
    const r = room({ controls: row });
    const spot = chooseToastSpot(r);
    expect(row.some((b) => covers(boxOf(r, spot), b))).toBe(false);
    expect(boxOf(r, spot).bottom).toBeLessThanOrEqual(540);
  });

  it('keeps off a dialog action row by standing above or beside it', () => {
    const actions: Box[] = [
      { left: 560, right: 660, top: 500, bottom: 536 },
      { left: 668, right: 760, top: 500, bottom: 536 },
    ];
    const r = room({ controls: actions });
    const spot = chooseToastSpot(r);
    expect(actions.some((b) => covers(boxOf(r, spot), b))).toBe(false);
  });

  it('keeps clear of a panel of decision buttons down the right edge (Proof Inspector)', () => {
    const panel: Box[] = Array.from({ length: 10 }, (_, i) => ({ left: 1060, right: 1420, top: 100 + i * 70, bottom: 140 + i * 70 }));
    const r = room({ width: 1440, height: 900, controls: panel });
    expect(panel.some((b) => covers(boxOf(r, chooseToastSpot(r)), b))).toBe(false);
  });

  it('stays where it was while that spot still covers nothing, so the stack does not hop', () => {
    const r = room();
    expect(chooseToastSpot(r, { x: 16, lift: 16 })).toEqual({ x: 16, lift: 16 });
    // A spot that now covers a control is given up.
    const blocked = room({ controls: [{ left: 0, right: 100, top: 560, bottom: 590 }] });
    expect(chooseToastSpot(blocked, { x: 16, lift: 16 })).toEqual({ x: 330, lift: 16 });
  });

  it('stands bottom-centre above the bars when every spot covers a control', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(chooseToastSpot(room({ bars: 40, controls: [wall] }))).toEqual({ x: 330, lift: 56 });
  });

  it('keeps the gutter in a window narrower than the stack', () => {
    expect(chooseToastSpot(room({ width: 300, stackWidth: 280 })).x).toBe(16);
  });
});

describe('fitToastStack', () => {
  const height = (count: number) => count * 56 + (count - 1) * 8;
  const base: Omit<ToastRoom, 'stackHeight'> = room();

  it('shows the whole stack where a spot holds it', () => {
    expect(fitToastStack(base, height, 3)).toEqual({ spot: { x: 330, lift: 16 }, fit: 3 });
  });

  it('shows fewer, and lets the rest wait, where no spot holds the whole stack clear of the controls', () => {
    // Rows of controls 100 px apart across the whole width: a gap holds one toast (56 px), not two (120 px).
    const rows: Box[] = Array.from({ length: 7 }, (_, i) => ({ left: 0, right: 960, top: i * 100, bottom: i * 100 + 30 }));
    const placed = fitToastStack({ ...base, controls: rows }, height, 3);
    expect(placed.fit).toBe(1);
    const box = boxOf({ ...room(), controls: rows }, placed.spot);
    expect(rows.some((b) => covers(box, b))).toBe(false);
  });

  it('shows one toast where it covers the fewest when not even one can cover none', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(fitToastStack({ ...base, controls: [wall] }, height, 3).fit).toBe(1);
  });
});

describe('useToastPlacement in the region', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    document.documentElement.style.removeProperty('--toast-clear');
  });
  const info = (id: number): ToastMessage => ({ id, text: `Message ${id}`, tone: 'info' });

  it('moves the region by a transform while a toast shows, off the focused control that raised it, and takes no room from the page', () => {
    vi.stubGlobal('innerWidth', 960);
    vi.stubGlobal('innerHeight', 600);
    const raiser = document.createElement('button');
    raiser.textContent = 'Save';
    document.body.append(raiser);
    raiser.focus();
    const rects = new Map<Element, Partial<DOMRect>>([[raiser, { left: 400, right: 560, top: 540, bottom: 580, width: 160, height: 40 }]]);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-toast-region')) return { left: 0, right: 300, top: 544, bottom: 600, width: 300, height: 56 } as DOMRect;
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, ...rects.get(this) } as DOMRect;
    });
    const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    // Bottom-centre would cover Save (330 to 630 across, 528 to 584 down): the stack slides left along its row until it ends left of Save.
    expect(region.style.transform).toBe('translate(90px, -16px)');
    expect(document.documentElement.style.getPropertyValue('--toast-slot')).toBe('');
    rerender(<ToastRegion messages={[]} dismiss={vi.fn()} />);
    expect(region.style.transform).toBe('');
    vi.unstubAllGlobals();
  });

  it('places the stack again when the bars along the bottom change', async () => {
    vi.stubGlobal('innerWidth', 960);
    vi.stubGlobal('innerHeight', 600);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-toast-region')) return { left: 0, right: 300, top: 544, bottom: 600, width: 300, height: 56 } as DOMRect;
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
    });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    expect(region.style.transform).toBe('translate(330px, -16px)');
    document.documentElement.style.setProperty('--toast-clear', '100px');
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).toBe('translate(330px, -116px)');
    vi.unstubAllGlobals();
  });
});
