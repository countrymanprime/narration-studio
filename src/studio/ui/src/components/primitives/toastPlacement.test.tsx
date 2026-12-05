// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusToasts, leaveToasts, setToastFocusKeys, ToastRegion, WAITING_SAY_MS, type ToastMessage } from './Toast';
import { chooseToastSpot, fineClearSpot, fitToastStack, TOAST_COMPACT_HEIGHT_REM, toastCeiling, toastStart, type Box, type ToastRoom } from './toastPlacement';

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
/** Two walls of controls with one gap 37 px tall between them (303 to 340): a 36 px compact toast fits at lifts 260 and 261 only, which the placement grid steps over. */
const walls37: Box[] = [
  { left: 0, right: 960, top: 0, bottom: 303 },
  { left: 0, right: 960, top: 340, bottom: 600 },
];
/** The box a spot gives the stack in `r`. */
const boxOf = (r: ToastRoom, spot: { x: number; lift: number }): Box => ({
  left: spot.x,
  right: spot.x + r.stackWidth,
  bottom: r.height - spot.lift,
  top: r.height - spot.lift - r.stackHeight,
});
const covers = (a: Box, b: Box) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The ceiling the app supplies under the shell: the 52 px top bar and the 16 px gutter. */
const APP_CEILING = 52 + 16;

describe('toastCeiling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });
  it('is the bottom of the top bar inside <main>, not the top of <main> (which holds the bar, so is the window top)', () => {
    document.body.innerHTML = '<main id="main-content"><header>Project</header><div>Page</div></main>';
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.tagName === 'HEADER') return { top: 0, bottom: 52, left: 0, right: 960, width: 960, height: 52 } as DOMRect;
      if (this.tagName === 'MAIN') return { top: 0, bottom: 600, left: 0, right: 960, width: 960, height: 600 } as DOMRect;
      return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
    });
    expect(toastCeiling()).toBe(52);
  });
  it('toastStart is the left of <main>, right of the navigation rail', () => {
    document.body.innerHTML = '<nav>Rail</nav><main id="main-content"><header>Project</header></main>';
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.tagName === 'MAIN') return { top: 0, bottom: 600, left: 220, right: 960, width: 740, height: 600 } as DOMRect;
      return { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } as DOMRect;
    });
    expect(toastStart()).toBe(220);
  });

  it('is the top of <main> where it has no top bar (the project picker), and the window top with no <main>', () => {
    expect(toastCeiling()).toBe(0);
  });
});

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

  // #4246 item 2: on Production at 960x400 every stat tile is a large button; the fallback climbed to the window's top, over the top bar. The ceiling is the one the app
  // supplies: the shell's 52 px top bar (`h-13`, AppShell.tsx) and the 16 px gutter under it (`toastCeiling() + rem` in `useToastPlacement`).
  it('never rises over the top bar, however full of controls the page is', () => {
    const tiles: Box[] = [0, 1, 2, 3].flatMap((col) =>
      [0, 1].map((row) => ({ left: 16 + col * 236, right: 236 + col * 236, top: 60 + row * 170, bottom: 220 + row * 170 })),
    );
    const r = room({ height: 400, ceiling: APP_CEILING, controls: tiles });
    const spot = chooseToastSpot(r);
    expect(boxOf(r, spot).top).toBeGreaterThanOrEqual(APP_CEILING);
    expect(boxOf(r, spot).bottom).toBeLessThanOrEqual(400);
    // A clear row above the ceiling is not taken: the only clear rows are over the top bar.
    const bar: Box[] = [{ left: 0, right: 960, top: 52, bottom: 600 }];
    const under = room({ ceiling: APP_CEILING, controls: bar });
    expect(boxOf(under, chooseToastSpot(under)).top).toBeGreaterThanOrEqual(APP_CEILING);
  });

  it('with no clear spot, stands bottom-centre over a page that is nothing but controls, and covers the least where there is less to cover', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(chooseToastSpot(room({ ceiling: APP_CEILING, controls: [wall] }))).toEqual({ x: 330, lift: 16 });
    // A small gap between two tiles: the stack stands over the gap, covering less than anywhere else.
    const tiles: Box[] = [
      { left: 0, right: 470, top: 0, bottom: 600 },
      { left: 490, right: 960, top: 0, bottom: 600 },
    ];
    const r = room({ stackWidth: 300, controls: tiles });
    expect(chooseToastSpot(r).lift).toBe(16);
  });

  // The fallback weighs the area covered, not the count: two specks of controls are less in the way than one large tile.
  it('with no clear spot, covers the least area, not the fewest controls', () => {
    // One row only (the ceiling leaves no room to rise): a tile over the left two thirds and two specks on the right.
    const tile: Box = { left: 0, right: 640, top: 0, bottom: 600 };
    const specks: Box[] = [
      { left: 650, right: 660, top: 540, bottom: 550 },
      { left: 900, right: 910, top: 540, bottom: 550 },
    ];
    const r = room({ ceiling: 528, controls: [tile, ...specks] });
    const spot = chooseToastSpot(r);
    // Clear of the tile (the fewest controls would be one: the tile), over the two specks.
    expect(spot.lift).toBe(16);
    expect(spot.x).toBeGreaterThanOrEqual(640);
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

  // Small-window walkthrough of #4253: a toast stood over the navigation rail. It stands right of it, bottom-centre of the page's content.
  it('stands right of the navigation rail, centred on the content', () => {
    expect(chooseToastSpot(room({ start: 200 }))).toEqual({ x: 430, lift: 16 });
    const blocked = room({ start: 200, controls: [{ left: 0, right: 760, top: 0, bottom: 600 }] });
    expect(chooseToastSpot(blocked).x).toBeGreaterThanOrEqual(216);
  });

  it('keeps the gutter in a window narrower than the stack', () => {
    expect(chooseToastSpot(room({ width: 300, stackWidth: 280 })).x).toBe(16);
  });
});

describe('fitToastStack', () => {
  const height = (count: number) => count * 56 + (count - 1) * 8;
  const base: Omit<ToastRoom, 'stackHeight'> = room();

  it('shows the whole stack where a spot holds it', () => {
    expect(fitToastStack(base, height, 3)).toEqual({ spot: { x: 330, lift: 16 }, fit: 3, width: 300, compact: false, stackHeight: 184 });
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

  // Designer review of #4253: at or above 960 wide the owner rule has no "covers the least" exception: with no clear spot at any width down to 20rem, the toast waits.
  it('strict: with no clear spot at any width, none shows; a narrower stack fits a gap the widest does not', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(fitToastStack({ ...base, controls: [wall] }, height, 3, undefined, { widths: [448, 384, 320], strict: true }).fit).toBe(0);
    // Controls either side of a 340 px gap at the bottom: 448 does not fit, 320 does.
    const sides: Box[] = [
      { left: 0, right: 310, top: 0, bottom: 600 },
      { left: 650, right: 960, top: 0, bottom: 600 },
    ];
    const placed = fitToastStack({ ...base, controls: sides }, height, 1, undefined, { widths: [448, 384, 320], strict: true });
    expect(placed).toMatchObject({ fit: 1, width: 320 });
  });

  // Small-window walkthrough of #4253 (M1): on Proof at 960x400 no message was ever seen. Before a toast waits, one line, 16 then 14rem wide, is tried in any clear gap.
  it('compact: one toast on one line in a gap no full toast fits, and none only where even that has no gap', () => {
    // A 44 px gap at the bottom between a wall of controls above and the bottom edge, 280 px wide: a 56 px toast does not fit it, a 44 px one does.
    const walls: Box[] = [
      { left: 0, right: 960, top: 0, bottom: 540 },
      { left: 0, right: 340, top: 0, bottom: 600 },
      { left: 620, right: 960, top: 0, bottom: 600 },
    ];
    const compact = { height: 44, widths: [256, 224] };
    expect(fitToastStack({ ...base, controls: walls }, height, 2, undefined, { widths: [448, 384, 320], strict: true, compact })).toMatchObject({
      fit: 1,
      width: 256,
      compact: true,
    });
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(fitToastStack({ ...base, controls: [wall] }, height, 2, undefined, { widths: [448], strict: true, compact }).fit).toBe(0);
  });

  // Designer, TypeScript and qa-breaker reviews of f49600f8e (B-1, Q1): the 8 px by 24 px grid, kept above the bars, missed clear spots between rows and low in the
  // window. A fine scan finds them; only where none exists does the toast wait.
  // TypeScript review of b32bfd567 (block 3): the earlier case was found by the 8 px grid already. Here only the fine scan finds the spot: one gap 37 px tall between
  // two walls of controls, so a 36 px compact toast fits at two lifts only (260 and 261 px), and the grid's lifts (16 px up, then 8 px at a time) step over both.
  it('uses a clear spot only the fine scan finds: a 37 px gap the 8 px grid steps over', () => {
    const compact = { height: 36, widths: [256] };
    const placed = fitToastStack({ ...base, controls: walls37 }, height, 2, undefined, { widths: [448], strict: true, compact });
    expect(placed).toMatchObject({ fit: 1, compact: true });
    expect([260, 261]).toContain(placed.spot.lift);
    const box = boxOf({ ...room(), stackWidth: placed.width, stackHeight: 36, controls: walls37 }, placed.spot);
    expect(walls37.some((b) => covers(box, b))).toBe(false);
  });

  it('uses a spot low beside a short bar: the fine scan ignores the bars clearance, not their controls', () => {
    // Everything above 520 is controls; along the bottom, a bar (the inflated clearance says 168 px) whose only controls stand at its left end.
    const low: Box[] = [
      { left: 0, right: 960, top: 0, bottom: 520 },
      { left: 0, right: 300, top: 540, bottom: 590 },
    ];
    const compact = { height: 36, widths: [256] };
    const placed = fitToastStack({ ...base, bars: 168, controls: low }, height, 1, undefined, { widths: [448], strict: true, compact });
    expect(placed).toMatchObject({ fit: 1, compact: true });
    expect(low.some((b) => covers(boxOf({ ...room({ stackWidth: 256, stackHeight: 36 }), controls: low }, placed.spot), b))).toBe(false);
    // Lowest first, centred where it can be: the first clear lift from the gutter up, not the top of the window.
    expect(placed.spot.lift).toBeLessThan(60);
  });

  it('fineClearSpot: null where every spot covers a control, so a strict toast waits', () => {
    const wall: Box = { left: 0, right: 960, top: 0, bottom: 600 };
    expect(fineClearSpot({ ...room({ stackWidth: 256, stackHeight: 36 }), controls: [wall] })).toBeNull();
    expect(
      fitToastStack({ ...base, controls: [wall] }, height, 1, undefined, { widths: [448], strict: true, compact: { height: 36, widths: [256] } }).fit,
    ).toBe(0);
  });

  it('steps down one at a time: two fit where three do not', () => {
    // Controls down to 410: two toasts (120 px) fit under them, three (184 px) do not, and there is no room above.
    const row: Box[] = [{ left: 0, right: 960, top: 0, bottom: 410 }];
    expect(fitToastStack({ ...base, controls: row }, height, 3).fit).toBe(2);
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
    const rects = new Map<Element, Partial<DOMRect>>([[raiser, { left: 500, right: 560, top: 540, bottom: 580, width: 60, height: 40 }]]);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-toast-region')) return { left: 0, right: 300, top: 544, bottom: 600, width: 300, height: 56 } as DOMRect;
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, ...rects.get(this) } as DOMRect;
    });
    const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    // Placed as the widest stack (448 px): bottom-centre (256 to 704 across, 528 to 584 down) would cover Save, so it slides left along its row until it ends left of Save
    // (40 to 488), and the 300 px toast drawn is centred in that box (40 + 74).
    expect(region.style.transform).toBe('translate(114px, -16px)');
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
    const buttons: Element[] = [];
    const all = [...rects];
    const add = (rect: Partial<DOMRect>, el?: Element) => {
      const b = el ?? document.createElement('button');
      if (!el) b.textContent = `Control ${buttons.length}`;
      document.body.append(b);
      buttons.push(b);
      if (all.length < buttons.length) all.push(rect);
    };
    rects.forEach((rect) => add(rect));
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (this.hasAttribute('data-toast-region')) {
        const w = width(this.querySelectorAll('[data-tone]').length);
        return { left: 0, right: w, top: 0, bottom: 0, width: w, height: 0 } as DOMRect;
      }
      const i = buttons.indexOf(this);
      const r = i >= 0 ? all[i]! : {};
      return { left: 0, right: 0, top: 0, bottom: 0, width: 0, height: 0, ...r } as DOMRect;
    });
    return add;
  };
  const drawnCount = () => document.querySelectorAll('[data-toast-region] [data-tone]').length;

  // TypeScript review of #4236 (HIGH): the stack's width depends on how many toasts show, and the count was raised from a width measured on a smaller stack, so the widest
  // toast went, the stack narrowed and it came back, every frame. Window 1000x400, a row of controls from x 16 to 700 at y 190 to 230: three fit beside it at 250 wide, two at 300.
  it('settles: a count raised from a narrower stack is not lowered and raised again every frame', async () => {
    // 1000x500, the review's case moved 100 px down: under 500 px tall one toast shows at a time (`SHORT_WINDOW_PX`).
    page([{ left: 16, right: 700, top: 290, bottom: 330, width: 684, height: 40 }], (count) => (count >= 3 ? 300 : 250), { w: 1000, h: 500 });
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
    // And the stack it settled on covers nothing (it was placed as wide as it can be drawn, 448 px, not as wide as the one toast drawn at mount).
    const [x, lift] = transforms[0]!.match(/-?\d+(\.\d+)?/g)!.map(Number);
    const count = counts[0]!;
    const width = count >= 3 ? 300 : 250;
    const box = { left: x!, right: x! + width, bottom: 500 + lift!, top: 500 + lift! - (count * 56 + (count - 1) * 8) };
    expect(covers(box, { left: 16, right: 700, top: 290, bottom: 330 }), JSON.stringify(box)).toBe(false);
    vi.unstubAllGlobals();
  });

  // The previous-spot rule: a toast leaving does not move the rest. Three need to slide off a control at the centre; two would fit at the centre again, but stay where they were.
  it('a toast leaving does not move the others while the page is the same', async () => {
    page([{ left: 400, right: 560, top: 400, bottom: 420, width: 160, height: 20 }], () => 448, { w: 960, h: 600 });
    const { rerender } = render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    expect(before).not.toBe('translate(256px, -16px)');
    rerender(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(region.style.transform).toBe(before);
    vi.unstubAllGlobals();
  });

  // Small-window walkthrough of #4253: toasts stood over the Booth's open chapter menu, so a click under the toast closed the menu. An open menu, popover or listbox, and
  // the navigation drawer, are kept clear whole, not only their controls.
  it('keeps off an open menu as a whole', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    add({ left: 200, right: 760, top: 380, bottom: 590, width: 560, height: 210 }, menu);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const [x, lift] = document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform.match(/-?\d+/g)!.map(Number);
    const box = { left: x!, right: x! + 448, bottom: 600 + lift!, top: 600 + lift! - 56 };
    expect(covers(box, { left: 200, right: 760, top: 380, bottom: 590 }), JSON.stringify(box)).toBe(false);
    vi.unstubAllGlobals();
  });

  it('under 500 px of window height shows one toast and counts the rest', async () => {
    page([], () => 448, { w: 960, h: 400 });
    render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('2 more');
    vi.unstubAllGlobals();
  });

  // Designer review of #4253: toasts were drawn over the open jump menu. Over a layer they cannot be reached over, none shows; they wait, held, for it to close.
  it('shows no toast over a layer the toasts cannot be reached over', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    const menu = document.createElement('div');
    menu.setAttribute('role', 'dialog');
    menu.setAttribute('data-toasts-wait', '');
    menu.getClientRects = () => [new DOMRect(200, 100, 560, 400)] as unknown as DOMRectList;
    add({ left: 200, right: 760, top: 100, bottom: 500, width: 560, height: 400 }, menu);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    vi.unstubAllGlobals();
  });

  // Small-window walkthrough of #4253 (N3): the stack jumped at every wheel step. A scroll alone keeps the spot while it stays clear.
  it('a scroll alone does not move the stack while its spot stays clear', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    // A control under bottom-centre moves the stack aside.
    add({ left: 400, right: 560, top: 540, bottom: 580, width: 160, height: 40 });
    await nextFrame();
    const aside = region.style.transform;
    expect(aside).not.toBe('translate(256px, -16px)');
    // The page scrolls it away: the stack stays where it is, clear.
    document.body.lastElementChild!.remove();
    add({ left: 400, right: 560, top: 100, bottom: 140, width: 160, height: 40 });
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      // Placed again once the scroll has stopped (qa-breaker B14), then a frame.
      await new Promise((resolve) => setTimeout(resolve, 200));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).toBe(aside);
    vi.unstubAllGlobals();
  });

  // Designer review of ebc0c6ecb: Proof's notes rows, Story Bible's entries and Master & QC's files were covered. A row a narrator presses (`Table`'s `data-row`, a
  // selectable row) is a control, whatever it holds.
  it('keeps off a table row a narrator presses, as it keeps off a button', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    const table = document.createElement('table');
    const body = document.createElement('tbody');
    const row = document.createElement('tr');
    row.setAttribute('data-row', '');
    row.innerHTML = '<td>Chapter 9</td><td><button>Play</button></td>';
    body.append(row);
    table.append(body);
    add({ left: 200, right: 760, top: 530, bottom: 580, width: 560, height: 50 }, row);
    document.body.append(table);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const [x, lift] = document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform.match(/-?\d+/g)!.map(Number);
    const box = { left: x!, right: x! + 448, bottom: 600 + lift!, top: 600 + lift! - 56 };
    expect(covers(box, { left: 200, right: 760, top: 530, bottom: 580 }), JSON.stringify(box)).toBe(false);
    vi.unstubAllGlobals();
  });

  // Small-window walkthrough of #4253 (N3): the stack jumped four times in one scroll, through spots that covered the stage buttons. While the page scrolls, nothing places
  // it (the controls the scroll moves change the layout); it is placed once the page is still.
  it('holds its spot while the page scrolls, and is placed again only once it is still', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      // Mid-scroll a control passes under the stack, and the page's tree changes.
      add({ left: 200, right: 760, top: 530, bottom: 580, width: 560, height: 50 });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).toBe(before);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).not.toBe(before);
    vi.unstubAllGlobals();
  });

  // Small-window walkthrough of #4253 (M1): F6 could not reach a message that waited for a clear spot. F6 draws the top one, compact, where it covers the least, and gives
  // it focus; once focus leaves it, it waits again.
  it('F6 draws a waiting toast and gives it focus; it waits again once focus leaves', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    // A page of buttons from edge to edge, and a popover open over it: the toast waits rather than cover the popover.
    for (let top = 0; top < 600; top += 60)
      for (let left = 0; left < 960; left += 120) add({ left, right: left + 120, top, bottom: top + 60, width: 120, height: 60 });
    const popover = document.createElement('div');
    popover.setAttribute('data-popover-popup', '');
    popover.getClientRects = () => [new DOMRect(300, 100, 300, 200)] as unknown as DOMRectList;
    add({ left: 300, right: 600, top: 100, bottom: 300, width: 300, height: 200 }, popover);
    const origin = document.body.querySelector('button')!;
    render(<ToastRegion messages={[{ ...info(1), action: { label: 'Undo', onAction: vi.fn() } }]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    origin.focus();
    await act(async () => {
      expect(focusToasts()).toBe(true);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-region] [data-tone]')!.hasAttribute('data-toast-compact')).toBe(true);
    // Drawn at the height placement counts with (TypeScript review of 63f4f82c4: c1-c4).
    expect(document.querySelector<HTMLElement>('[data-toast-region] [data-tone]')!.style.height).toBe(`${TOAST_COMPACT_HEIGHT_REM}rem`);
    expect(document.activeElement?.textContent).toBe('Undo');
    await act(async () => {
      expect(leaveToasts()).toBe(true);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(document.activeElement).toBe(origin);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    vi.unstubAllGlobals();
  });

  /** A page of buttons from edge to edge, below a 52 px band: no spot is clear for any toast, compact or not. */
  const tiled = (add: (rect: Partial<DOMRect>, el?: Element) => void, w: number, h: number) => {
    for (let top = 0; top < h; top += 40)
      for (let left = 0; left < w; left += 120) add({ left, right: left + 120, top, bottom: top + 40, width: 120, height: 40 });
  };

  // TypeScript review of ebc0c6ecb (H1): the strict path at the hook. Owner rule, restored after the designer, TypeScript and qa-breaker reviews of f49600f8e: from 960
  // wide no toast covers a control; with no clear spot anywhere it waits (counted and read out) and shows when one clears. Below 960 one stands where it covers the least.
  it('waits from 960 px wide with no clear spot; below it one stands where it covers the least', async () => {
    tiled(
      page([], () => 448, { w: 960, h: 600 }),
      960,
      600,
    );
    const { unmount } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    expect(document.querySelector('[data-toast-region]')!.getAttribute('data-toasts-waiting')).toBe('1');
    unmount();
    cleanup();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    tiled(
      page([], () => 448, { w: 959, h: 600 }),
      959,
      600,
    );
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-region] [data-tone]')!.hasAttribute('data-toast-compact')).toBe(false);
    vi.unstubAllGlobals();
  });

  // qa-breaker B20 on #4253: below 960 wide a toast stood over an open popover. An open menu or popover is never covered at any width: the toast waits.
  it('below 960 px a toast waits rather than stand over an open popover', async () => {
    const add = page([], () => 448, { w: 720, h: 500 });
    tiled(add, 720, 500);
    const popover = document.createElement('div');
    popover.setAttribute('data-popover-popup', '');
    popover.getClientRects = () => [new DOMRect(100, 16, 336, 280)] as unknown as DOMRectList;
    add({ left: 100, right: 436, top: 16, bottom: 296, width: 336, height: 280 }, popover);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    vi.unstubAllGlobals();
  });

  // qa-breaker B18 on #4253: a stack held through a page change stood over its controls after the pointer left. It is placed again when the hold ends. Below 960 px
  // wide: from 960 a control under a held stack moves it at once (next test).
  it('placement runs again when the hold ends', async () => {
    const add = page([], () => 448, { w: 959, h: 600 });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    fireEvent.pointerMove(region);
    add({ left: 200, right: 760, top: 500, bottom: 600, width: 560, height: 100 });
    await nextFrame();
    expect(region.style.transform).toBe(before);
    // Nothing else happens: no resize, no scroll, no change to the page. The hold ending alone places it again.
    await act(async () => {
      fireEvent.pointerLeave(region);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).not.toBe(before);
    vi.unstubAllGlobals();
  });

  // Designer review of #4253: a narrower stack fits a gap the widest does not; the hook tries 28, 24 and 20 rem.
  it('draws the stack narrower to fit a gap the widest does not', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    // Controls either side of a 400 px gap along the whole height: 448 does not fit it, 384 does.
    for (let top = 0; top < 600; top += 100) {
      add({ left: 0, right: 280, top, bottom: top + 100, width: 280, height: 100 });
      add({ left: 680, right: 960, top, bottom: top + 100, width: 280, height: 100 });
    }
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector<HTMLElement>('[data-toast-region]')!.style.maxWidth).toBe('384px');
    vi.unstubAllGlobals();
  });

  // qa-breaker B19 on #4253: a popover opened by keyboard under a held stack was drawn under the toasts. The hold gives way to it.
  it('a popover opened under a held stack moves the stack off it', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    fireEvent.pointerMove(region);
    const popover = document.createElement('div');
    popover.setAttribute('data-popover-popup', '');
    popover.getClientRects = () => [new DOMRect(200, 400, 560, 190)] as unknown as DOMRectList;
    add({ left: 200, right: 760, top: 400, bottom: 590, width: 560, height: 190 }, popover);
    await nextFrame();
    expect(region.style.transform).not.toBe(before);
    vi.unstubAllGlobals();
  });

  // qa-breaker B24 on #4253: a resize during a scroll, or within 150 ms of one, was never placed (the stack stood outside a smaller window, or over a dialog's buttons).
  it('a resize while scrolling places the stack at once', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      // Mid-scroll the window shrinks and a control comes under the stack.
      add({ left: 200, right: 760, top: 530, bottom: 580, width: 560, height: 50 });
      window.dispatchEvent(new Event('resize'));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).not.toBe(before);
    vi.unstubAllGlobals();
  });

  // qa-breaker B12 on #4253: a toast arriving while the pointer rested on the stack moved it. Placement is held until the pointer leaves, below 960 px wide.
  it('is not placed again while the pointer rests on the stack', async () => {
    const add = page([], () => 448, { w: 959, h: 600 });
    const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    fireEvent.pointerMove(region);
    // A control comes under the stack and a second toast arrives: neither moves what is under the pointer.
    add({ left: 200, right: 760, top: 500, bottom: 600, width: 560, height: 100 });
    rerender(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(region.style.transform).toBe(before);
    expect(drawnCount()).toBe(1);
    vi.unstubAllGlobals();
  });

  // qa-breaker B1 on b32bfd567, owner rule: from 960 px wide no toast covers a control, held or not. A control drawn under a stack the pointer holds moves the stack at
  // once; a toast that arrives still waits (the count is held).
  it('from 960 px wide a control drawn under a held stack moves it at once', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    const { rerender } = render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const before = region.style.transform;
    fireEvent.pointerMove(region);
    add({ left: 200, right: 760, top: 500, bottom: 600, width: 560, height: 100 });
    rerender(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(region.style.transform).not.toBe(before);
    expect(drawnCount()).toBe(1);
    vi.unstubAllGlobals();
  });

  // #4246 item 4: a clickable label ("Master before encoding") counts as a control, though it holds the input it sets.
  it('keeps off a label bound to a control as it keeps off a button', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    label.append(box, 'Master before encoding');
    add({ left: 300, right: 700, top: 540, bottom: 580, width: 400, height: 40 }, label);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    // Bottom-centre (256 to 704 across, 528 to 584 down) would cover the label: the stack stands elsewhere.
    expect(document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform).not.toBe('translate(256px, -16px)');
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
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('2 more');
    vi.unstubAllGlobals();
  });

  // Designer review of #4253: toasts kept because they were showing covered Find in the manuscript, Lock entry and Edit this entry. A toast is never kept where it covers a
  // control: when the page changes under the stack, those that no longer have room go back to waiting, the lowest first (a notice, an offer, an Undo, an error).
  it('a toast that shows goes back to waiting when the page draws controls under the stack, the lowest first', async () => {
    const add = page([], () => 300, { w: 960, h: 600 });
    const undo: ToastMessage = { ...info(2), action: { label: 'Undo', onAction: vi.fn() }, undo: { entry: 1 } };
    render(<ToastRegion messages={[info(1), undo, { ...info(3), tone: 'error' }]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(3);
    // Rows 100 px apart from top to bottom: a gap holds one toast, not two.
    for (let i = 0; i < 7; i += 1) add({ left: 0, right: 960, top: i * 100, bottom: 30 + i * 100, width: 960, height: 30 });
    await nextFrame();
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-region] [data-tone]')!.getAttribute('data-tone')).toBe('error');
    expect(document.querySelector('[data-toast-more]')?.textContent).toBe('2 more');
    vi.unstubAllGlobals();
  });

  // TypeScript review of b32bfd567 (block 3): through the hook, the spot only the fine scan finds is used, and the toast shows rather than wait.
  it('through placement, a toast shows in a gap only the fine scan finds', async () => {
    const add = page([], () => 448, { w: 960, h: 600 });
    // Each wall tiled with buttons 120x40 (a box as big as a wall would be a reading area, not a control).
    for (const wall of walls37)
      for (let top = wall.top; top < wall.bottom; top += 40)
        for (let left = 0; left < 960; left += 120) {
          const bottom = Math.min(top + 40, wall.bottom);
          add({ left, right: left + 120, top, bottom, width: 120, height: bottom - top });
        }
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(1);
    expect(document.querySelector('[data-toast-region] [data-tone]')!.hasAttribute('data-toast-compact')).toBe(true);
    const [, lift] = document.querySelector<HTMLElement>('[data-toast-region]')!.style.transform.match(/-?\d+/g)!.map(Number);
    expect([260, 261]).toContain(-lift!);
    vi.unstubAllGlobals();
  });

  // qa-breaker B3 on b32bfd567: a control drawn under a showing toast was avoided only after a resize. A control added under the placed stack (a new element, or an
  // element given a control's role) places it again, with no resize.
  it.each(['childList', 'role and tabindex'] as const)('a control added under the placed stack places it again (%s)', async (how) => {
    const add = page([], () => 300, { w: 960, h: 600 });
    const text = document.createElement('p');
    add({ left: 0, right: 960, top: 520, bottom: 600, width: 960, height: 80 }, text);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    expect(region.style.transform).toBe('translate(330px, -16px)');
    if (how === 'childList') add({ left: 300, right: 660, top: 540, bottom: 590, width: 360, height: 50 });
    else {
      text.setAttribute('role', 'button');
      text.setAttribute('tabindex', '0');
    }
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).not.toBe('translate(330px, -16px)');
    vi.unstubAllGlobals();
  });

  // Small-window walkthrough of f49600f8e (B1, B2): a toast already showing stayed over Script's Chapters panel and the navigation drawer, which open by an attribute
  // and a slide, not by being added. Either places the stack again at once.
  it('a panel that opens by an attribute places the stack again, off its controls, without a resize', async () => {
    const add = page([], () => 300, { w: 960, h: 400 });
    const panel = document.createElement('aside');
    panel.setAttribute('data-closed', '');
    document.body.append(panel);
    const row = document.createElement('button');
    panel.append(row);
    // Closed, its row is off the window; open, it stands where the stack is.
    let open = false;
    add({}, row);
    const spy = vi.mocked(Element.prototype.getBoundingClientRect);
    const base = spy.getMockImplementation()!;
    spy.mockImplementation(function (this: Element) {
      if (this === row)
        return (
          open
            ? { left: 0, right: 960, top: 300, bottom: 400, width: 960, height: 100 }
            : { left: -400, right: -100, top: 0, bottom: 40, width: 300, height: 40 }
        ) as DOMRect;
      return base.call(this);
    });
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    expect(region.style.transform).toBe('translate(330px, -16px)');
    open = true;
    panel.removeAttribute('data-closed');
    panel.setAttribute('data-open', '');
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    const [, lift] = region.style.transform.match(/-?\d+/g)!.map(Number);
    // Above the panel's row (top 300 of 400): lifted at least 100 px.
    expect(-lift).toBeGreaterThanOrEqual(100);
    // And once its slide has ended, again, from where it came to rest.
    open = false;
    await act(async () => {
      panel.dispatchEvent(new Event('transitionend', { bubbles: true }));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect(region.style.transform).toBe('translate(330px, -16px)');
    vi.unstubAllGlobals();
  });

  // qa-breaker B32 on f49600f8e: a focused Dismiss slid sideways as toasts joined and left, because the stack was centred again on its new width.
  it('the control with focus in a toast does not move when toasts join or leave', async () => {
    page([], (count) => 200 + 100 * count, { w: 960, h: 600 });
    const { rerender } = render(<ToastRegion messages={[info(1), info(2), info(3)]} dismiss={vi.fn()} />);
    await nextFrame();
    const region = document.querySelector<HTMLElement>('[data-toast-region]')!;
    const dismiss = document.querySelector<HTMLElement>('[data-toast-id="1"] [data-toast-dismiss]')!;
    act(() => dismiss.focus());
    const before = region.style.transform;
    rerender(<ToastRegion messages={[info(1), info(2)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(region.style.transform).toBe(before);
    rerender(<ToastRegion messages={[info(1), info(2), info(4)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(region.style.transform).toBe(before);
    // The newcomer stood above the focused toast: nothing came in under it.
    const ids = [...region.querySelectorAll<HTMLElement>('[data-tone]')].map((el) => el.dataset.toastId);
    expect(ids.indexOf('1')).toBe(ids.length - 1);
    expect(document.activeElement).toBe(dismiss);
    vi.unstubAllGlobals();
  });

  // TypeScript review of f49600f8e (t2): from a text field a plain F6 is the field's, so the waiting line names no key there.
  it('the waiting line names F6 only where the key works', async () => {
    act(() => setToastFocusKeys(['F6']));
    const add = page([], () => 448, { w: 960, h: 600 });
    tiled(add, 960, 600);
    const field = document.createElement('input');
    const button = document.createElement('button');
    document.body.append(field, button);
    render(<ToastRegion messages={[info(1)]} dismiss={vi.fn()} />);
    await nextFrame();
    expect(drawnCount()).toBe(0);
    act(() => button.focus());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, WAITING_SAY_MS + 50))));
    expect(document.querySelector('[data-toast-waiting]')?.textContent).toBe('1 message waiting; F6 shows the first.');
    act(() => field.focus());
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, WAITING_SAY_MS + 50))));
    expect(document.querySelector('[data-toast-waiting]')?.textContent).toBe('1 message waiting.');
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
