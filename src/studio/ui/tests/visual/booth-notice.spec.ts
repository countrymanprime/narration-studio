// The setup notice's chip stands in the top bar while Record cannot start (#4045). The word being read stays in view at any window size or Text size.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';
import { boothChapterReady } from './helpers/viewTop';
import { statuses } from './helpers/toastQuery';

type Case = { name: string; width: number; height: number; larger: number; query: string; chip?: false };
const CASES: Case[] = [
  { name: 'turn-on notice at 1440x900', width: 1440, height: 900, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 400x700', width: 400, height: 700, larger: 0, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x900, Text size 72', width: 1440, height: 900, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 1440x500, Text size 72', width: 1440, height: 500, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'turn-on notice at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDaw=live', chip: false },
  { name: 'connect mark at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDawConnected=0', chip: false },
  { name: 'connect mark at 400x700', width: 400, height: 700, larger: 0, query: '?mockDawConnected=0', chip: false },
  { name: 'connect mark at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDawConnected=0', chip: false },
  // The DAW answers with another project open (the heartbeat's project is not the linked file): the open-project notice (Booth pass 3).
  { name: 'open-project notice at 1440x500', width: 1440, height: 500, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 800x600', width: 800, height: 600, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 400x700', width: 400, height: 700, larger: 0, query: '?mockDawMismatch=1' },
  { name: 'open-project notice at 400x700, Text size 72', width: 400, height: 700, larger: 14, query: '?mockDawMismatch=1' },
];

/** Rects (viewport px) of the word being read, the text scroller and the notice. */
async function geometry(page: Page) {
  return page.evaluate(() => {
    const box = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
    const cursor = document.querySelector('[data-current]');
    let scroller: Element | null = cursor?.parentElement ?? null;
    while (scroller && !(/(auto|scroll|hidden)/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight))
      scroller = scroller.parentElement;
    const notice = document.querySelector('#brec-setup');
    const r = (b: DOMRect | null) => (b ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right, height: b.height } : null);
    return { cursor: r(box(cursor)), scroller: r(box(scroller)), notice: r(box(notice)), vh: innerHeight };
  });
}

for (const c of CASES) {
  test(`the notice never hides the reading position: ${c.name}`, async ({ page }) => {
    // The DAW's connect state is a toast, not a notice above the footer (#4060): those cases check that nothing is drawn there and the reading has the whole area.
    const drawsNotice = c.chip !== false;
    await page.setViewportSize({ width: c.width, height: c.height });
    await page.goto(`/${c.query}`);
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    if (drawsNotice) await expect(page.locator('#brec-setup')).toBeVisible();
    else await expect(page.locator('#brec-setup')).toHaveCount(0);
    // The connect case is a toast and a dialog that opened by itself: the narrator closes it to read on.
    const dialog = page.getByRole('dialog');
    if (await dialog.isVisible()) {
      await dialog.getByRole('button', { name: 'Close' }).click();
      await dialog.waitFor({ state: 'detached' });
    }
    for (let i = 0; i < c.larger; i++) await page.keyboard.press('Equal');
    // Read on: move the reading position down a few phrases, as a narrator would, so the page has to follow it.
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(600);
    const g = await geometry(page);
    expect(g.cursor, 'a reading position is shown').not.toBeNull();
    expect(g.scroller).toBeTruthy();
    const cursor = g.cursor!;
    const scroller = g.scroller!;
    if (!drawsNotice) {
      expect(g.notice, 'no notice above the footer').toBeNull();
      expect(cursor.top).toBeGreaterThanOrEqual(scroller.top - 1);
      expect(cursor.bottom).toBeLessThanOrEqual(scroller.bottom + 1);
      return;
    }
    expect(g.notice).toBeTruthy();
    const notice = g.notice!;
    expect(notice.bottom, 'the chip is above the text, in the top bar').toBeLessThanOrEqual(scroller.top + 1);
    expect(cursor.top, 'cursor below the top of the text area').toBeGreaterThanOrEqual(scroller.top - 1);
    expect(cursor.bottom, 'cursor above the bottom of the text area').toBeLessThanOrEqual(scroller.bottom + 1);
  });
}

// A message never covers the chip, in the narrow and short windows (walkthrough 4 item 12).
for (const c of [
  { width: 800, height: 600 },
  { width: 400, height: 700 },
  { width: 1440, height: 500 },
]) {
  test(`a toast does not cover the notice chip: ${c.width}x${c.height}`, async ({ page }) => {
    await page.setViewportSize(c);
    await page.goto('/?mockDawMismatch=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect(page.locator('#brec-setup')).toBeVisible();
    // The open-project dialog opens by itself; the narrator closes it and reads on with the chip in the top bar.
    const dialog = page.getByRole('dialog', { name: 'REAPER has a different project open' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    // Any message will do: Next bookmark with none says so as a toast.
    await page.keyboard.press('Alt+BracketRight');
    const toast = statuses(page).getByText('No bookmarks yet.').first();
    await expect(toast).toBeVisible();
    const topmost = await page.evaluate(() => {
      const el = document.querySelector('#brec-setup')!;
      const r = el.getBoundingClientRect();
      const points = [
        [r.left + 8, r.top + 8],
        [r.right - 8, r.top + 8],
        [r.left + 8, r.bottom - 8],
        [r.right - 8, r.bottom - 8],
      ];
      return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    });
    expect(topmost, 'nothing is drawn over the notice at its corners').toBe(true);
  });
}

// The chip is one of the top bar's tools, so nothing is added under the text and the side panel runs down to the footer; the footer does not
// draw the reason a second time; the top bar's setup chip warns as the notice does (alignment audit XBO-4, XBO-5, R4BO2-1).
for (const c of [
  { width: 1440, height: 900 },
  { width: 1024, height: 768 },
  { width: 768, height: 1024 },
  { width: 360, height: 740 },
  { width: 960, height: 400 },
]) {
  test(`the notice chip is in the top bar and is said once: ${c.width}x${c.height}`, async ({ page }) => {
    await page.setViewportSize(c);
    await page.goto('/?mockDawMismatch=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    const dialog = page.getByRole('dialog', { name: 'REAPER has a different project open' });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await expect(page.locator('#brec-setup')).toBeVisible();
    const g = await page.evaluate(() => {
      const why = document.getElementById('brec-why');
      return {
        inBar: document.querySelector('#brec-setup')!.closest('[data-booth-tools]') !== null,
        overflow: document.documentElement.scrollWidth - innerWidth,
        whyDrawn: why ? why.getBoundingClientRect().width > 1 : false,
        whyText: why?.textContent ?? '',
        recordDescribedBy: document.querySelector('[aria-describedby="brec-why"]') !== null,
      };
    });
    expect.soft(g.inBar).toBe(true);
    expect.soft(g.overflow, 'the bar does not leave the window').toBeLessThanOrEqual(0);
    expect.soft(g.whyDrawn, 'the footer does not draw the reason the notice already gives').toBe(false);
    expect.soft(g.whyText, 'Record keeps its description').toContain('different project open');
    expect.soft(g.recordDescribedBy).toBe(true);
    await expect.soft(page.getByRole('button', { name: /^Recording setup: REAPER, other project/ })).toBeVisible();
  });
}

// Below 1280 px the chip is a dot: its words are its hint, under the pointer and on keyboard focus (#4045).
test('the notice chip says its words on hover and on focus while it is a dot', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockDawMismatch=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  const dialog = page.getByRole('dialog', { name: 'REAPER has a different project open' });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await dialog.waitFor({ state: 'detached' });
  const chip = page.locator('#brec-setup button');
  const hint = page.getByRole('tooltip').filter({ hasText: 'REAPER has another project open' });
  await page.mouse.move(0, 0);
  await chip.hover();
  await expect(hint).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(hint).toBeHidden();
  await chip.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(chip).toBeFocused();
  await expect(hint).toBeVisible();
});

// A refused Record says one thing, the refusal, and not also that the text cannot follow (#4045).
test('a refused Record start raises one message', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/?mockNoDevices=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  const region = page.locator('[data-toast-region]');
  await expect(region.getByText(/^Recording did not start/).first()).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(region.getByText(/cannot follow your voice/)).toHaveCount(0);
  await expect(region.getByText(/\d+ more/i)).toHaveCount(0);
});

// The Companion's refused Pause is said again on the next press, and a text that was not read is said in the script box (#4045).
test('the Companion says a second refused Pause, and an unread text', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
      teleprompterPause: () => Promise.reject(new Error('no teleprompter session is running')),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.keyboard.press('Control+Alt+KeyC');
  await page.getByRole('button', { name: 'Play' }).click();
  const said = page.locator('[data-toast-region]').getByText(/no teleprompter session is running/);
  for (let press = 0; press < 2; press++) {
    await page.getByRole('button', { name: 'Pause' }).click();
    await expect(said.first()).toBeVisible();
    await page.locator('[data-toast-region]').getByRole('button', { name: 'Dismiss' }).first().click();
    await expect(said).toHaveCount(0);
  }
});

test('the Companion says an unread chapter text in the script box, with Retry and Play off', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
      manuscriptParagraphs: () => Promise.reject(new Error('the database is locked')),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.keyboard.press('Control+Alt+KeyC');
  const script = page.locator('#companion-script');
  await expect(script.getByText('The text was not read.')).toBeVisible();
  await expect(script.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('Checking where you stopped')).toHaveCount(0);
});

// A text that fails, and fails again on Retry, moves nothing under the "Where you stopped" card, and the line is not faded; once read, the
// keyboard is on the text (#4045).
test('the Companion keeps the script box still while the text fails and is retried', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: Record<string, (...args: unknown[]) => unknown> };
    w.__TEXT_FAILS__ = true;
    w.__NARRATION_MOCK_OVERRIDES__ = {
      manuscriptParagraphs: (...args: unknown[]) =>
        new Promise((resolve, reject) =>
          setTimeout(
            () => (w.__TEXT_FAILS__ ? reject(new Error('the database is locked')) : resolve(w.__NARRATION_MOCK_BASE__!.manuscriptParagraphs!(...args))),
            1500,
          ),
        ),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.keyboard.press('Control+Alt+KeyC');
  const script = page.locator('#companion-script');
  const top = async () => (await script.boundingBox())!.y;
  await expect(script.getByText('Reading the chapter’s text…')).toBeVisible();
  const reading = await top();
  const retry = script.getByRole('button', { name: 'Retry' });
  await expect(retry).toBeVisible();
  expect(await top(), 'the box when the read fails').toBe(reading);
  expect(await page.getByRole('group', { name: 'Script text, scrollable' }).evaluate((el) => getComputedStyle(el).maskImage)).toBe('none');
  await retry.press('Enter');
  expect(await top(), 'the box while it reads again').toBe(reading);
  await expect(retry).not.toHaveAttribute('aria-busy', 'true');
  expect(await top(), 'the box when it fails again').toBe(reading);
  await page.evaluate(() => ((window as unknown as Record<string, unknown>).__TEXT_FAILS__ = false));
  await retry.press('Enter');
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Script text, scrollable' })).toBeFocused();
});

// Check again on a reason with no age still answers: the time it was checked (#4045).
test('Check again on a standing reason answers with when it was checked', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 900 });
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
      dawProjectState: async () => ({ savedAt: null, unsavedChanges: false, playState: 'recording', playPosition: 12 }),
      // As the host answers: a DAW that records says so to the lane read too.
      readAloudReaperState: async () => ({ status: 'recording_elsewhere', reason: '', message: '', armedCount: 1, playing: true, recording: true }),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  const region = page.locator('[data-toast-region]');
  const answer = region.getByText(/^Checked .*Nothing has changed\./);
  await page.locator('[data-record-why] button').click();
  await expect(answer.first()).toBeVisible();
  await region.getByRole('button', { name: 'Check again' }).first().click();
  await expect(region.getByText(/Checked .*\(2\)/).first()).toBeVisible();
});
