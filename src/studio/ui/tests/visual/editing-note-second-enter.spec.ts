// A second Enter pressed straight after Save note must not keep the take the keys were on (#3495).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

/** The takes of the first line with takes that still offer Keep, by id. */
const offered = (page: Page) => page.locator('[data-tkeep]').evaluateAll((buttons) => buttons.map((button) => button.getAttribute('data-tkeep')).join(' '));

async function saveNoteByKeys(page: Page): Promise<string> {
  await page.goto('/editing/chapter-1?mockChapterLink=confirmed');
  await settlePage(page);
  // The cursor on a word of the first line with takes.
  const line = page
    .locator('[data-pid]')
    .filter({ has: page.locator('[data-tchip]') })
    .first();
  await line.locator('[data-kind="w"][data-k]').first().click();
  // T twice puts the keys on the take after the kept one.
  await page.keyboard.press('t');
  await page.locator('[data-takes-footer]').first().waitFor();
  await page.keyboard.press('t');
  const before = await offered(page);
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Add note…' }).click();
  await page.getByRole('textbox', { name: 'Note' }).fill('Check the stress.');
  await page.getByRole('button', { name: 'Save note' }).focus();
  await page.keyboard.press('Enter');
  return before;
}

test('a second Enter straight after Save note keeps no take', async ({ page }) => {
  const before = await saveNoteByKeys(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(800);
  expect(await offered(page)).toBe(before);
});

test('an Enter pressed a moment later does keep the take the keys are on', async ({ page }) => {
  const before = await saveNoteByKeys(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  await expect.poll(() => offered(page)).not.toBe(before);
});
