// #4060: no layout jump. Arriving at a page, and the DAW dropping and answering again, must not move what the page already shows: whatever
// appears (the "REAPER linked" card on Settings, the "Connecting to REAPER…" chip) has its space reserved. The page's landmarks (headings,
// sections, groups, tables, regions) are read on every animation frame and keyed by what they are called; one that is on two frames in a row and
// has moved fails the test, with the time, the landmark and how far it moved. (The browser's own layout-shift entries are not the bar: they also
// count a right-aligned box that grows, whose content stays where it was.)
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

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
 * Settings: the Recording tool section draws a one-line "Reading how this project records…" note until the host answers; the card that replaces it
 * (and the Microphone row's answer) is as tall as its state, which differs from one DAW state to the next, so no one reserved height fits them all.
 * Settings also moves 26 to 45 px when the DAW DROPS (the in-flow "REAPER is not answering…" line under the REAPER radio); not in this change, not guarded here.
 * Story Bible: the entry's voice samples, reference clips and dialogue cues each read the host after the entry is drawn, and the Relationships table
 * below them moves down 207 px when they arrive (#4060, F6's second half). Each of the three is a self-fetching section that draws an empty or no
 * state first; the fix reserves their room or holds what is below them, and needs the three sections' loaded sizes, which depend on the entry.
 */
const KNOWN: Partial<Record<string, string>> = {
  'Story Bible': 'Relationships moves 207 px when the voice samples, reference clips and dialogue cues arrive',
  Settings: 'the "REAPER linked" card pushes the rows below it down 184 px, and the Microphone answer 2.6 px, when the host answers',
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

/** The windows the DAW's toast is checked in: wide, the small desktop, the 390 px reflow width, the app's smallest window (960x640, desktop/main.go), and a window 400 px tall (where the toast floats at the edge). */
const KNOWN_DAW: Partial<Record<string, string>> = {
  // The off-reason line under Start session ("REAPER is not answering…") wraps the page header, so everything below it moves (qa-breaker B3).
  'Production at 390': 'the Start session off-reason line wraps the page header and moves the page 45 px',
  'Production at minimum': 'at 960x640 the off-reason line under Start session wraps the page header and moves the page 77.5 px (also at 1024x640)',
  'Editing at minimum':
    'at 960x640 the 57 px "Delete, Mute and Add FX are off" notice is inserted above the waveform, which moves 40 px (the script area is at its min-h-32 floor below about 640 px tall)',
  // Below 520 px tall the shell keeps no toast slot (`SHORT_WINDOW_PX`, Toast.tsx), far under the product's minimum window: the toast floats over the page.
  'Production at short':
    'a 400 px tall window keeps no toast slot, so the toast covers the figures buttons (depends on the Toast region rework: placement is not decided here)',
  'Proof at short':
    'a 400 px tall window keeps no toast slot, so the toast covers the notes toolbar (depends on the Toast region rework: placement is not decided here)',
  'Pickups at short':
    "a 400 px tall window keeps no toast slot, so the toast covers the pickup rows' buttons (depends on the Toast region rework: placement is not decided here)",
  'Editing at short':
    'a 400 px tall window moves the waveform 37 px when the DAW drops (the edit-off notice, 57 px, inserted above it) (depends on the Toast region rework: placement is not decided here)',
};

const WINDOWS = [
  { name: '1440', width: 1440, height: 900 },
  { name: '1100', width: 1100, height: 800 },
  { name: '390', width: 390, height: 800 },
  { name: 'minimum', width: 960, height: 640 },
  { name: 'short', width: 1024, height: 400 },
] as const;

/** The buttons, links and fields the toast covers any part of: it is drawn in a slot of its own and must cover none. */
async function underTheToast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const region = document.querySelector('[data-toast-region]');
    const toast = region?.querySelector('[data-toast-text]')?.closest('[role="status"], [role="alert"]') ?? region;
    if (!toast) return ['no toast on the page'];
    const box = toast.getBoundingClientRect();
    const covered: string[] = [];
    for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"]')) {
      if (region?.contains(el)) continue;
      if (getComputedStyle(el).visibility === 'hidden') continue;
      // Only the part of the control a narrator can see: what a scrolling area or the window clips is not under the toast.
      let { left, right, top, bottom } = el.getBoundingClientRect();
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflow === 'visible') continue;
        const clip = up.getBoundingClientRect();
        left = Math.max(left, clip.left);
        right = Math.min(right, clip.right);
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
      }
      if (right <= left || bottom <= top) continue;
      if (left < box.right && right > box.left && top < box.bottom && bottom > box.top) {
        covered.push(`${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 30)}"`);
      }
    }
    return covered;
  });
}

const toastText = (page: Page, text: string) => page.locator('[data-toast-region] [data-toast-text]', { hasText: text }).first();

for (const size of WINDOWS) {
  for (const name of ['Production', 'Proof', 'Editing', 'Pickups', 'Master & QC'] as const) {
    test(`a DAW that drops and answers again moves nothing on ${name} at ${size.name}, and its toast covers no button`, async ({ page }) => {
      test.fail(KNOWN_DAW[`${name} at ${size.name}`] !== undefined, `#4060, known: ${KNOWN_DAW[`${name} at ${size.name}`]}`);
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, name);
      await page.waitForTimeout(800);
      await startWatch(page);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      // The state is said in a toast (#4060): nothing is drawn in the page or its header.
      await expect(toastText(page, 'Connecting to REAPER')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(300);
      expect(await underTheToast(page), 'what the connecting toast covers').toEqual([]);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.heartbeat());
      await expect(toastText(page, 'REAPER is connected.')).toBeVisible({ timeout: 15_000 });
      await page.waitForTimeout(300);
      expect(await underTheToast(page), 'what the connected toast covers').toEqual([]);
      expectStill(await stopWatch(page));
      // The transport stays reachable: Editing's Play is inside the window after the DAW drops (the 960x640 case cuts it, listed in KNOWN_DAW).
      if (name === 'Editing') {
        await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
        await expect(toastText(page, 'REAPER is not connected.').or(toastText(page, 'Connecting to REAPER'))).toBeVisible({ timeout: 15_000 });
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

test.describe('the Booth frame keeps its place when the DAW drops and a toast joins the queue', () => {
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
      // The drop raises the Booth's own error (the unsolo) and the DAW's state behind it: the strip the shell keeps for toasts holds both without growing.
      await expect(toastText(page, 'Connecting to REAPER').or(page.locator('[data-toast-region] [data-toast-text]').first())).toBeVisible({ timeout: 15_000 });
      // The Booth's own error does not starve the DAW's state: within a few seconds (settle time and the wait behind an error that stays) the state is said.
      await expect(toastText(page, 'Connecting to REAPER')).toBeVisible({ timeout: 9_000 });
      const after = await record.boundingBox();
      expect(after?.y, 'Record keeps its place while toasts queue').toBe(before?.y);
      expect(await column.boundingBox(), 'the reading column keeps its box').toEqual(columnBefore);
      expect(await firstLine.boundingBox(), 'the first line of the reading column keeps its place').toEqual(lineBefore);
    });
  }
});

test.describe('the DAW toast never stands over the open navigation drawer or engine panel', () => {
  for (const size of [
    { width: 390, height: 844 },
    { width: 360, height: 500 },
  ]) {
    test(`a toast that is already up goes when the drawer opens, and one raised while it is open waits: ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Production');
      await page.waitForTimeout(800);
      await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
      await expect(toastText(page, 'Connecting to REAPER')).toBeVisible({ timeout: 15_000 });
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const drawer = page.getByRole('dialog', { name: 'Navigation' });
      await expect(drawer).toBeVisible();
      // What stood is gone; and the next word (the grace runs out) is held while the drawer is open: nothing is drawn over a drawer item at any moment.
      const covered = () =>
        page.evaluate(() => {
          const drawerEl = document.querySelector('[role="dialog"]');
          const region = document.querySelector('[data-toast-region]');
          const toast = region?.querySelector('[data-tone]');
          if (!toast) return [];
          const hit = toast.getBoundingClientRect();
          const out: string[] = [];
          for (const item of drawerEl?.querySelectorAll('button') ?? []) {
            const box = item.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) continue;
            if (box.left < hit.right && box.right > hit.left && box.top < hit.bottom && box.bottom > hit.top)
              out.push((item.textContent ?? '').trim().slice(0, 24));
          }
          return out.length ? out : ['a toast is drawn'];
        });
      expect(await covered(), 'at once').toEqual([]);
      await page.waitForTimeout(12_500);
      expect(await covered(), 'after the grace ran out and the next word was due').toEqual([]);
      // The not-connected dialog opened by itself over the drawer; closing it and then the drawer lets the held word through.
      const connect = page.getByRole('dialog', { name: /is not connected/ });
      if (await connect.isVisible()) await connect.getByRole('button', { name: 'Close' }).click();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(toastText(page, 'REAPER is not connected.')).toBeVisible({ timeout: 5_000 });
    });
  }

  test('a toast raised while the engine panel is open waits for it to close, and one that stands goes when it opens', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Production');
    await page.waitForTimeout(800);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
    await expect(toastText(page, 'Connecting to REAPER')).toBeVisible({ timeout: 15_000 });
    await page.locator('[data-engine-chip] button').click();
    const panel = page.getByRole('dialog', { name: 'Audio engine' });
    await expect(panel).toBeVisible();
    await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(0);
    await page.waitForTimeout(12_500);
    await expect(page.locator('[data-toast-region] [data-tone]')).toHaveCount(0);
    const connect = page.getByRole('dialog', { name: /is not connected/ });
    if (await connect.isVisible()) await connect.getByRole('button', { name: 'Close' }).click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(toastText(page, 'REAPER is not connected.')).toBeVisible({ timeout: 5_000 });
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
