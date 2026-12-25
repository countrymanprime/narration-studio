// Tab can reach a speaker chip far above or below the lines in view. The Booth's text moves by a transform, so the browser cannot scroll to it: the
// view shows the chip's paragraph itself, and the list the chip opens is on screen (#3970).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const onScreen = (page: Page, selector: string) =>
  page.evaluate((css) => {
    const box = document.querySelector(css)?.getBoundingClientRect();
    if (!box) return null;
    return box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
  }, selector);

const wordInBox = (page: Page) =>
  page.evaluate(() => {
    const box = document.querySelector('[data-booth-text]')?.getBoundingClientRect();
    const word = document.querySelector('[data-current]')?.getBoundingClientRect();
    return !!box && !!word && word.top >= box.top && word.bottom <= box.bottom;
  });

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`a chip reached by Tab is on screen, and the list it opens is, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    for (let presses = 0; presses < 30; presses += 1) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.hasAttribute('data-speaker-chip'))) break;
    }
    await expect(page.locator('[data-speaker-chip]:focus')).toHaveCount(1);
    // The view moves with a short transition and settles a moment later.
    await expect.poll(() => onScreen(page, '[data-speaker-chip]:focus'), { timeout: 3_000 }).toBe(true);
    await page.keyboard.press('Shift+Enter');
    const list = page.getByRole('dialog', { name: 'Speaker' });
    await expect(list).toBeVisible();
    await expect.poll(() => onScreen(page, '[data-popover-popup]'), { timeout: 3_000 }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
    // Focus is back on the chip, which is in view: a take that starts now follows the word being read, not the chip's paragraph.
    await expect(page.locator('[data-speaker-chip]:focus')).toHaveCount(1);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await page.waitForTimeout(1_500);
    // The sentence being read can be taller than the box: its first line being in the window is what matters.
    const where = await page.evaluate(() => {
      const top = document.querySelector('[data-current]')?.getBoundingClientRect().top ?? null;
      return { top, height: window.innerHeight, recording: document.body.innerText.includes('REC') };
    });
    expect(where.top, JSON.stringify(where)).not.toBeNull();
    expect(where.top! >= 0 && where.top! < where.height, JSON.stringify(where)).toBe(true);
  });
}

test('a focus that only passes through an off-screen chip does not move the view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.keyboard.press('Shift');
  const moved = async () =>
    page.evaluate(() => {
      const chip = document.querySelector('[data-speaker-chip]') as HTMLElement | null;
      return chip ? Math.round(chip.getBoundingClientRect().top) : null;
    });
  const before = await moved();
  await page.evaluate(() => {
    const chip = document.querySelector('[data-speaker-chip]') as HTMLElement | null;
    chip?.focus({ preventScroll: true });
    chip?.blur();
  });
  await page.waitForTimeout(1_500);
  expect(await moved()).toBe(before);
});

// A take brings the word being read back into the text box, however the view was moved away from it (#4264).
for (const [how, away] of [
  [
    'the wheel',
    async (page: Page) => {
      await page.locator('[data-booth-text]').hover();
      await page.mouse.wheel(0, 2_000);
    },
  ],
  [
    'a chip reached by Tab',
    async (page: Page) => {
      for (let presses = 0; presses < 40; presses += 1) {
        await page.keyboard.press('Tab');
        if (await page.evaluate(() => document.activeElement?.hasAttribute('data-speaker-chip') && !document.querySelector('[data-current]:focus'))) {
          await page.waitForTimeout(1_000);
          if (!(await wordInBox(page))) return;
        }
      }
    },
  ],
] as const) {
  test(`Record brings the word being read back after ${how} took the view away`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect.poll(() => wordInBox(page)).toBe(true);
    await away(page);
    await expect.poll(() => wordInBox(page)).toBe(false);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect.poll(() => wordInBox(page), { timeout: 5_000 }).toBe(true);
    // And it stays there while the take runs.
    await page.waitForTimeout(1_500);
    expect(await wordInBox(page)).toBe(true);
  });
}
