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

  // #4246 item 2: on Production at 960x400 every stat tile is a large button; the fallback climbed to the window's top, over the top bar.
  it('never rises above the top of <main> (under the top bar), however full of controls the page is', () => {
    const tiles: Box[] = [0, 1, 2, 3].flatMap((col) =>
      [0, 1].map((row) => ({ left: 16 + col * 236, right: 236 + col * 236, top: 60 + row * 170, bottom: 220 + row * 170 })),
    );
    const r = room({ height: 400, ceiling: 48, controls: tiles });
    const spot = chooseToastSpot(r);
    expect(boxOf(r, spot).top).toBeGreaterThanOrEqual(48);
    expect(boxOf(r, spot).bottom).toBeLessThanOrEqual(400);
    // A clear row above the ceiling is not taken: the only clear rows are over the top bar.
    const bar: Box[] = [{ left: 0, right: 960, top: 48, bottom: 600 }];
    const under = room({ ceiling: 48, controls: bar });
    expect(boxOf(under, chooseToastSpot(under)).top).toBeGreaterThanOrEqual(48);
  });

  it('with no clear spot, stands bottom-centre over a page that is nothing but controls, and covers the least where there is less to cover', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(chooseToastSpot(room({ ceiling: 48, controls: [wall] }))).toEqual({ x: 330, lift: 16 });
    // A small gap between two tiles: the stack stands over the gap, covering less than anywhere else.
    const tiles: Box[] = [
      { left: 0, right: 470, top: 0, bottom: 600 },
      { left: 490, right: 960, top: 0, bottom: 600 },
    ];
    const r = room({ stackWidth: 300, controls: tiles });
    expect(chooseToastSpot(r).lift).toBe(16);
  });

  it('is a function of the layout alone: the same room gives the same spot whatever the order the controls were found in', () => {
    const controls: Box[] = Array.from({ length: 12 }, (_, i) => ({
      left: (i % 4) * 240,
      right: (i % 4) * 240 + 200,
      top: 100 + Math.floor(i / 4) * 160,
      bottom: 220 + Math.floor(i / 4) * 160,
    }));
    const one = chooseToastSpot(room({ controls }));
    expect(chooseToastSpot(room({ controls: [...controls].reverse() }))).toEqual(one);
  });

  it('tries the top row itself, which the steps up may pass over', () => {
    // Clear only from the ceiling (41) down to 97: the highest lift, 600 - 41 - 56 = 503, is not on the 8 px steps from 16 (496, then 504).
    const below: Box = { left: 0, right: 960, top: 97, bottom: 600 };
    const r = room({ ceiling: 41, controls: [below] });
    expect(chooseToastSpot(r).lift).toBe(503);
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

  it('steps down one at a time: two fit where three do not', () => {
    // Controls down to 410: two toasts (120 px) fit under them, three (184 px) do not, and there is no room above.
    const row: Box[] = [{ left: 0, right: 960, top: 0, bottom: 410 }];
    expect(fitToastStack({ ...base, controls: row }, height, 3).fit).toBe(2);
  });

  it('never fits fewer than the toasts already showing (`least`): placement alone takes none away', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(fitToastStack({ ...base, controls: [wall] }, height, 3, undefined, 2).fit).toBe(2);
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

  /** Runs the placement's next frame (scroll, a mutation, a resize all ask for one). */
  const nextFrame = async () =>
    act(async () => {
      window.dispatchEvent(new Event('resize'));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
  /** A page with `rects` for its buttons, and a region `width(count)` wide when it draws `count` toasts. */
  const page = (rects: Partial<DOMRect>[], width: (count: number) => number, size = { w: 1000, h: 400 }) => {
    vi.stubGlobal('innerWidth', size.w);
    vi.stubGlobal('innerHeight', size.h);
    const buttons: HTMLButtonElement[] = [];
    const all = [...rects];
    const add = (rect: Partial<DOMRect>) => {
      const b = document.createElement('button');
      b.textContent = `Control ${buttons.length}`;
      document.body.append(b);
      buttons.push(b);
      if (all.length < buttons.length) all.push(rect);
    };
    rects.forEach(add);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-toast-region')) {
        const w = width(this.querySelectorAll('[data-tone]').length);
        return { left: 0, right: w, top: 0, bottom: 0, width: w, height: 0 } as DOMRect;
      }
      const i = buttons.indexOf(this as HTMLButtonElement);
      const r = i >= 0 ? all[i]! : {};
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, ...r } as DOMRect;
    });
    return add;
  };
  const drawnCount = () => document.querySelectorAll('[data-toast-region] [data-tone]').length;

  // TypeScript review of #4236 (HIGH): the stack's width depends on how many toasts show, and the count was raised from a width measured on a smaller stack, so the widest
  // toast went, the stack narrowed and it came back, every frame. Window 1000x400, a row of controls from x 16 to 700 at y 190 to 230: three fit beside it at 250 wide, two at 300.
  it('settles: a count raised from a narrower stack is not lowered and raised again every frame', async () => {
    page([{ left: 16, right: 700, top: 190, bottom: 230, width: 684, height: 40 }], (count) => (count >= 3 ? 300 : 250));
    render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    const counts: number[] = [];
    const transforms: string[] = [];
    for (let n = 0; n < 6; n += 1) {
      await nextFrame();
      counts.push(drawnCount());
      transforms.push(document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform);
    }
    expect(new Set(counts).size).toBe(1);
    expect(new Set(transforms).size).toBe(1);
    vi.unstubAllGlobals();
  });

  it('shows fewer when no spot holds the whole stack clear of the controls, and counts the rest', async () => {
    // Rows of controls 100 px apart across the whole width: a gap holds one toast (56 px), not two (120 px).
    page(
      Array.from({ length: 7 }, (_, i) => ({ left: 0, right: 960, top: i * 100, bottom: i * 100 + 30, width: 960, height: 30 })),
      () => 300,
      { w: 960, h: 600 },
    );
    render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('+2');
    vi.unstubAllGlobals();
  });

  it('a toast that shows is not taken away by placement when the page changes under it', async () => {
    const add = page([], () => 300, { w: 960, h: 600 });
    render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(3);
    // The page draws controls under the stack (a scroll, a new panel): the three stay until they go.
    // Rows 20 px apart from top to bottom: not even one toast has a clear spot now.
    for (let i = 0; i < 12; i += 1) add({ left: 0, right: 960, top: i * 50, bottom: 30 + i * 50, width: 960, height: 30 });
    await nextFrame();
    expect(drawnCount()).toBe(3);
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
