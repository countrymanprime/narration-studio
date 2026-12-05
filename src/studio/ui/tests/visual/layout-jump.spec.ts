// #4060: no layout jump. Arriving at a page, and the DAW dropping and answering again, must not move what the page already shows: whatever
// appears (the "REAPER linked" card on Settings, the "Connecting to REAPER…" chip) has its space reserved. The page's landmarks (headings,
// sections, groups, tables, regions) are read on every animation frame and keyed by what they are called; one that is on two frames in a row and
// has moved fails the test, with the time, the landmark and how far it moved. (The browser's own layout-shift entries are not the bar: they also
// count a right-aligned box that grows, whose content stays where it was.)
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';
import { controlsUnderToasts } from './helpers/toastQuery';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

/** How long after arriving the page is watched. */
const ARRIVAL_MS = 600;
/** A landmark that moved more than this many pixels between two frames shifted. */
const TOLERANCE_PX = 0.5;

interface Move {
  frame: number;
  at: number;
  landmark: string;
  dx: number;
  dy: number;
}
interface Watched {
  frames: number;
  moves: Move[];
}

declare global {
  interface Window {
    __layoutWatch?: { stop: () => Watched };
  }
}

/** Starts recording the layout signature on every animation frame. Call `stopWatch` to read it. */
async function startWatch(page: Page): Promise<void> {
  await page.evaluate((tolerance) => {
    const selector =
      'h1, h2, h3, section, nav, header, footer, table, [role="group"], [role="region"], [role="table"], [role="tablist"], header button, header input, header a[href]';
    const key = (el: Element): string => {
      // The controls of the bar are followed by what they are called (the project switch, Jump to or run…, the zoom chip), as headings are by their text.
      const label = el.getAttribute('aria-label') ?? (el.matches('h1, h2, h3, header button') ? (el.textContent ?? '') : '');
      return `${el.tagName.toLowerCase()}|${label.trim().slice(0, 40)}`;
    };
    // A fixed or sticky layer moves with the viewport, not with the page, and a toast or tooltip is not the page.
    const inFixedLayer = (el: Element): boolean => {
      for (let node: Element | null = el; node; node = node.parentElement) {
        const position = getComputedStyle(node).position;
        if (position === 'fixed' || position === 'sticky') return true;
      }
      return false;
    };
    const read = (): Map<string, { x: number; y: number }> => {
      const seen = new Map<string, { x: number; y: number; n: number }>();
      for (const el of document.querySelectorAll(selector)) {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0 || inFixedLayer(el)) continue;
        // A landmark or control with no name cannot be told from its neighbours when one appears, so only named ones are followed.
        if (key(el).endsWith('|')) continue;
        // The nth landmark of the same name keeps its own entry, so two sections called alike are told apart by order.
        const base = key(el);
        const count = [...seen.keys()].filter((name) => name === base || name.startsWith(`${base}#`)).length;
        seen.set(count === 0 ? base : `${base}#${count}`, { x: box.x, y: box.y, n: 0 });
      }
      return seen;
    };
    const moves: Move[] = [];
    const start = performance.now();
    const page = () => document.querySelector('h1')?.textContent ?? '';
    let previous = read();
    let was = page();
    let frames = 0;
    let running = true;
    const tick = () => {
      if (!running) return;
      frames += 1;
      const next = read();
      // Another page has replaced the one before: its landmarks are not the old page's, so the comparison starts again from it.
      const now = page();
      if (now !== was) previous = new Map();
      was = now;
      for (const [landmark, box] of next) {
        const before = previous.get(landmark);
        if (!before) continue;
        const dx = box.x - before.x;
        const dy = box.y - before.y;
        if (Math.abs(dx) > tolerance || Math.abs(dy) > tolerance) moves.push({ frame: frames, at: Math.round(performance.now() - start), landmark, dx, dy });
      }
      previous = next;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    window.__layoutWatch = {
      stop: () => {
        running = false;
        return { frames, moves };
      },
    };
  }, TOLERANCE_PX);
}

const stopWatch = (page: Page): Promise<Watched> => page.evaluate(() => window.__layoutWatch!.stop());

function expectStill(watched: Watched): void {
  expect(watched.frames, 'frames recorded').toBeGreaterThan(5);
  const shown = watched.moves.slice(0, 8).map((move) => `${move.at} ms: ${move.landmark} moved ${move.dx} px across, ${move.dy} px down`);
  expect(shown, `landmarks that moved:\n${shown.join('\n')}`).toEqual([]);
}

/** Opens a page of the app without a press (a history push, as Back and Forward do). */
async function arrive(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

/**
 * Pages that still move on arrival, with what moves (measured 2026-11-27): an expected failure, so the change that fixes it has to take the entry out.
 * Settings arrival no longer moves on main (checked 2026-12-05, three runs); Settings still moves when the DAW DROPS (below).
 * Story Bible: the entry's voice samples, reference clips and dialogue cues each read the host after the entry is drawn, and the Relationships table
 * below them moves down 207 px when they arrive (#4060, F6's second half). Each of the three is a self-fetching section that draws an empty or no
 * state first; the fix reserves their room or holds what is below them, and needs the three sections' loaded sizes, which depend on the entry.
 */
const KNOWN: Partial<Record<string, string>> = {
  'Story Bible': 'Relationships moves 207 px when the voice samples, reference clips and dialogue cues arrive',
};

for (const { name, path } of [
  { name: 'Settings', path: '/settings' },
  { name: 'Story Bible', path: '/story-bible' },
] as const) {
  test(`arriving at ${name} moves nothing the page already shows`, async ({ page }) => {
    test.fail(KNOWN[name] !== undefined, `#4060, known: ${KNOWN[name]}`);
    await page.goto('/');
    await settlePage(page);
    await page.waitForTimeout(500);
    await startWatch(page);
    await arrive(page, path);
    await page.waitForTimeout(ARRIVAL_MS);
    expectStill(await stopWatch(page));
    await expect(page.getByRole('heading', { level: 1, name, exact: true })).toBeVisible();
  });
}

/** The windows the DAW's toast is checked in: wide, the small desktop, the 390 px reflow width, the app's smallest window (960x640, desktop/main.go), and a window 400 px tall (where the toast waits, read out, when no spot is clear of the controls). */
const KNOWN_DAW: Partial<Record<string, string>> = {
  // The off-reason line under Start session ("REAPER is not answering…") wraps the page header, so everything below it moves (qa-breaker B3).
  'Production at 390': 'the Start session off-reason line wraps the page header and moves the page 45 px',
  'Production at minimum': 'at 960x640 the off-reason line under Start session wraps the page header and moves the page 77.5 px (also at 1024x640)',
  'Production at short': 'at 1024x400 the off-reason line under Start session wraps the page header and moves the page 77.5 px, as at 960x640',
  // Below about 640 px tall the script area is at its min-h-32 floor, so the edit-off notice pushes the waveform down.
  'Editing at short': 'at 1024x400 the 57 px "Delete, Mute and Add FX are off" notice is inserted above the waveform, which moves 37 px',
};

const WINDOWS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1100', width: 1100, height: 800 },
  { name: '390', width: 390, height: 800 },
  { name: 'minimum', width: 960, height: 640 },
  { name: 'short', width: 1024, height: 400 },
] as const;

/**
 * The owner's rule for where a toast stands (#4253): from 960 px wide no toast covers a control, and one that finds no clear spot waits, read out and counted; below
 * 960 one stands where it covers the least. So what the toast covers is checked from 960 px wide, with the toast stack's own hit test (`controlsUnderToasts`).
 */
const STRICT_MIN_WIDTH = 960;
const underTheToast = (page: Page): Promise<string[]> => page.evaluate(controlsUnderToasts);

const toastText = (page: Page, text: string) => page.locator('[data-toast-region] [data-toast-text]', { hasText: text }).first();
/** The DAW's word, said: drawn, or waiting for a clear spot and read out from its line (`data-toast-announce`). */
const toastSaid = (page: Page, text: string) =>
  page
    .locator('[data-toast-region] [data-toast-text]', { hasText: text })
    .or(page.locator('[data-toast-announce]', { hasText: text }))
    .first();

for (const size of WINDOWS) {
  for (const name of ['Production', 'Proof', 'Editing', 'Pickups', 'Master & QC'] as const) {
    test(`a DAW that drops and answers again moves nothing on ${name} at ${size.name}, and its toast covers no control from 960 px wide`, async ({ page }) => {
      test.fail(KNOWN_DAW[`${name} at ${size.name}`] !== undefined, `#4060, known: ${KNOWN_DAW[`${name} at ${size.name}`]}`);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      await page.waitForTimeout(800);
      await startWatch(page);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      // The state is said in a toast (#4060): nothing is drawn in the page or its header.
      await expect(toastSaid(page, 'Connecting to REAPER')).toBeAttached({ timeout: 15_000 });
      await page.waitForTimeout(300);
      const strict = size.width >= STRICT_MIN_WIDTH;
      if (strict) expect(await underTheToast(page), 'what the connecting toast covers').toEqual([]);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.heartbeat());
      await expect(toastSaid(page, 'REAPER is connected.')).toBeAttached({ timeout: 15_000 });
      await page.waitForTimeout(300);
      if (strict) expect(await underTheToast(page), 'what the connected toast covers').toEqual([]);
      expectStill(await stopWatch(page));
      // The transport stays reachable: Editing's Play is inside the window after the DAW drops (the 960x640 case cuts it, listed in KNOWN_DAW).
      if (name === 'Editing') {
        await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
        await expect(toastSaid(page, 'REAPER is not connected.').or(toastSaid(page, 'Connecting to REAPER')).first()).toBeAttached({ timeout: 15_000 });
        const play = await page.getByRole('button', { name: /^Play/ }).first().boundingBox();
        expect(play && play.y + play.height <= size.height, 'Play is inside the window while the DAW is off').toBe(true);
      }
    });
  }
}

test.describe('the bar keeps its controls where they were when the DAW drops and answers', () => {
  for (const size of WINDOWS.filter((w) => ['1440', '1100', '390'].includes(w.name))) {
    test(`header controls keep their place at ${size.name}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Production');
      await page.waitForTimeout(800);
      const jump = page.getByRole('button', { name: /^Jump to or run/ });
      const before = await jump.boundingBox();
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      await expect(page.getByRole('button', { name: /^REAPER: Not running/ })).toBeVisible({ timeout: 15_000 });
      expect((await jump.boundingBox())?.x, 'Jump to or run… stays put when the chip says Not running').toBe(before?.x);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.heartbeat());
      await expect(page.getByRole('button', { name: /^REAPER: Linked/ })).toBeVisible();
      await page.waitForTimeout(400);
      expect((await jump.boundingBox())?.x, 'and when it answers again').toBe(before?.x);
    });
  }
});

test.describe('the Booth frame keeps its place when the DAW drops and its toast joins the stack', () => {
  for (const size of WINDOWS.filter((w) => ['1440', '1100', 'minimum'].includes(w.name))) {
    test(`Record bar and reading column at ${size.name}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Booth');
      await page.waitForTimeout(1_000);
      const record = page.locator('#brec');
      const before = await record.boundingBox();
      // The reading column (the page's own main and the first words in it), not only the Record bar: a toast slot that grew would push the text.
      const column = page.locator('main').first();
      const firstLine = page.locator('main :is(h1, h2, p)').first();
      const columnBefore = await column.boundingBox();
      const lineBefore = await firstLine.boundingBox();
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      // The drop raises the Booth's own error (the unsolo) and the DAW's state: the toasts float over the page (#4253) and take no room from it.
      await expect(toastText(page, 'Connecting to REAPER').or(page.locator('[data-toast-region] [data-toast-text]').first())).toBeVisible({ timeout: 15_000 });
      // The Booth's own error does not hide the DAW's state: the stack shows both, the error on top, and the state is said once it has held a second.
      await expect(toastSaid(page, 'Connecting to REAPER')).toBeAttached({ timeout: 9_000 });
      const after = await record.boundingBox();
      expect(after?.y, 'Record keeps its place while toasts queue').toBe(before?.y);
      expect(await column.boundingBox(), 'the reading column keeps its box').toEqual(columnBefore);
      expect(await firstLine.boundingBox(), 'the first line of the reading column keeps its place').toEqual(lineBefore);
    });
  }
});

test.describe('the DAW toast never stands over the open navigation drawer or engine panel', () => {
  // The toast region's own rule (#4253) does this job: it keeps off the whole of the open drawer, and off every control of an open panel from 960 px wide. Nothing
  // here holds the toasts; these check the DAW's toast against that rule while the state changes under the drawer and the panel. The hit test reaches only what is on
  // top, so with the drawer or panel open it is their controls that are looked for.

  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 500 },
  ]) {
    test(`the toast covers no drawer item while the drawer is open and the state changes under it: ${size.width}x${size.height}`, async ({ page }) => {
      // The drawer is only drawn below 860 px wide, under the 960 px from which no toast covers a control (owner rule, #4253). Below it the region stands the toast
      // where it covers the least; at 360x500 no spot clears the drawer, and the toast covers three of its items (measured 2026-12-05).
      test.fail(
        size.height < 600,
        '#4060, known: at 360x500 no spot clears the drawer and the region stands the toast over three drawer items (below 960 px wide)',
      );
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Production');
      await page.waitForTimeout(800);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      await expect(toastSaid(page, 'Connecting to REAPER')).toBeAttached({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const drawer = page.getByRole('dialog', { name: 'Navigation' });
      await expect(drawer).toBeVisible();
      await page.waitForTimeout(400);
      expect(await underTheToast(page), 'at once').toEqual([]);
      await page.waitForTimeout(12_500);
      expect(await underTheToast(page), 'after the grace ran out and the next word was said').toEqual([]);
      const connect = page.getByRole('dialog', { name: /is not connected/ });
      if (await connect.isVisible()) await connect.getByRole('button', { name: 'Close' }).click();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(toastSaid(page, 'REAPER is not connected.')).toBeAttached({ timeout: 5_000 });
    });
  }

  // Every window at least 960 wide, where no toast may cover a control (qa-breaker B2 on #4186: at 400 px tall the connecting toast stood over the panel's Check again).
  for (const size of WINDOWS.filter((w) => w.width >= STRICT_MIN_WIDTH)) {
    test(`the toast covers no control of the open engine panel at ${size.name} while the state changes under it`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Production');
      await page.waitForTimeout(800);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      await expect(toastSaid(page, 'Connecting to REAPER')).toBeAttached({ timeout: 15_000 });
      await page.locator('[data-engine-chip] button').click();
      const panel = page.getByRole('dialog', { name: 'Audio engine' });
      await expect(panel).toBeVisible();
      // Read on every check for two seconds, not once: the toast must never stand over a control while the panel slides in.
      for (let at = 0; at < 2_000; at += 100) {
        expect(await underTheToast(page), `${at} ms after the panel opened`).toEqual([]);
        await page.waitForTimeout(100);
      }
      await page.waitForTimeout(11_000);
      expect(await underTheToast(page), 'after the grace ran out and the next word was said').toEqual([]);
      const connect = page.getByRole('dialog', { name: /is not connected/ });
      if (await connect.isVisible()) await connect.getByRole('button', { name: 'Close' }).click();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(toastSaid(page, 'REAPER is not connected.')).toBeAttached({ timeout: 5_000 });
    });
  }

  test('closing the not-connected dialog opened from Show details over the engine panel returns focus inside the panel', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Production');
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
    await expect(toastText(page, 'Connecting to REAPER')).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-engine-chip] button').click();
    const panel = page.locator('[data-slide-over]');
    await expect(panel).toBeVisible();
    await page.locator('[data-toast-region] button', { hasText: 'Show details' }).click();
    const connect = page.getByRole('dialog', { name: /Connecting to REAPER|is not connected/ });
    await expect(connect).toBeVisible();
    for (const close of ['Escape', 'Close'] as const) {
      if (close === 'Escape') await page.keyboard.press('Escape');
      else await connect.getByRole('button', { name: 'Close' }).click();
      await expect(connect).toHaveCount(0);
      await expect
        .poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-slide-over]')), { message: `focus inside the panel after ${close}` })
        .toBe(true);
      if (close === 'Escape') {
        await page.locator('[data-toast-region] button', { hasText: 'Show details' }).click();
        await expect(connect).toBeVisible();
      }
    }
    // Escape then closes the panel, as it would with no dialog opened over it.
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
});

/**
 * Settings when the DAW DROPS (measured 2026-12-01, not fixed in this change): the REAPER radio's in-flow "REAPER is not answering…" line appears under it and the
 * recording card grows with Start REAPER, so the rows below move. Expected failure; the change that reserves that room takes the entry out.
 */
const KNOWN_SETTINGS_DROP: Record<string, string> = {
  '1440': '26 px',
  '1100': '50 px',
  '390': '50 px',
  minimum: '74 px at 960x640',
};
for (const size of WINDOWS.filter((w) => w.name !== 'short')) {
  test(`a DAW that drops moves nothing on Settings at ${size.name}`, async ({ page }) => {
    test.fail(
      true,
      `#4060, known: the in-flow "REAPER is not answering…" line and the Start REAPER card move the rows below by ${KNOWN_SETTINGS_DROP[size.name]}`,
    );
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.goto('/settings');
    await settlePage(page);
    await page.waitForTimeout(1_500);
    await startWatch(page);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
    await page.waitForTimeout(4_000);
    expectStill(await stopWatch(page));
  });
}
