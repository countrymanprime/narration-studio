// One spacing for the "or" between alternative keys (designer review of f1578a213, B2): the same gap on both sides of the word, the same on the Booth's Record key (with the keys shown), in a key line (the Record options
// popover's) and in the shortcut sheet. `KeyAlternatives` owns it; the row that holds the alternatives adds no gap before them.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

async function openBooth(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
}

/** The pixels left and right of every "or" inside `scope`: the word's box against the keys on each side (the named images drawn before and after it, in the same row). */
async function orGaps(page: Page, scope: string): Promise<{ count: number; gaps: number[] }> {
  return page.evaluate((css) => {
    const root = document.querySelector(css);
    if (!root) return { count: 0, gaps: [] };
    const words = [...root.querySelectorAll('span')].filter((el) => el.children.length === 0 && el.textContent === 'or');
    const gaps: number[] = [];
    for (const word of words) {
      const box = word.getBoundingClientRect();
      const images = [...root.querySelectorAll('[role="img"], kbd')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.height > 0 && Math.abs(r.top + r.height / 2 - (box.top + box.height / 2)) < 12);
      const before = images.filter((r) => r.right <= box.left + 0.5).sort((a, b) => b.right - a.right)[0];
      const after = images.filter((r) => r.left >= box.right - 0.5).sort((a, b) => a.left - b.left)[0];
      if (before) gaps.push(Math.round((box.left - before.right) * 10) / 10);
      if (after) gaps.push(Math.round((after.left - box.right) * 10) / 10);
    }
    return { count: words.length, gaps };
  }, scope);
}

test('the "or" has the same gap on both sides on the Record key, a key line and the shortcut sheet', async ({ page }) => {
  await openBooth(page, 1500, 900);
  await page.getByRole('button', { name: 'Keys', exact: true }).click();
  const strip = await orGaps(page, '[data-keys-for*="record"]');
  expect(strip.count, 'the Record key names the other take key').toBeGreaterThanOrEqual(1);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Record options' }).click();
  const popup = page.getByRole('dialog', { name: 'Record options' });
  await expect(popup).toBeVisible();
  const line = await orGaps(page, '[data-popover-popup]');
  expect(line.count, 'the Record options line names the other take keys').toBeGreaterThanOrEqual(2);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();

  await page.keyboard.press('Shift+/');
  const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
  await expect(sheet).toBeVisible();
  const list = await orGaps(page, '[role="dialog"]');
  expect(list.count, 'the sheet lists commands with alternatives').toBeGreaterThanOrEqual(2);

  const all = [...strip.gaps, ...line.gaps, ...list.gaps];
  expect(all.length).toBeGreaterThan(0);
  expect(new Set(all).size, JSON.stringify({ strip: strip.gaps, line: line.gaps, sheet: list.gaps })).toBe(1);
});
