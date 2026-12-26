// A message names the Undo key only while the key would take back its own change; its Undo button stays put and still does (#4740).
import { expect, test, type Page } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 960, height: 640 } });
test.setTimeout(60_000);

const message = (page: Page, text: RegExp) => page.locator('[data-toast-region] [data-tone]', { hasText: text });
const ribbons = (page: Page) => page.locator('[data-bm]');

async function bookmarked(page: Page) {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.keyboard.press('b');
  const added = message(page, /^Bookmark added\./);
  const undo = added.getByRole('button', { name: 'Undo' });
  await expect(undo).toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  return { added, undo };
}

/** A newer change with no message of its own: the bookmark is given a label. */
async function relabel(page: Page): Promise<void> {
  await ribbons(page).first().click();
  const editor = page.getByRole('dialog', { name: 'Edit bookmark' });
  await editor.getByRole('textbox', { name: 'Label' }).fill('Roses');
  await page.keyboard.press('Escape'); // closing keeps what was typed
  await expect(editor).toBeHidden();
}

test('the key goes with a newer change and comes back when it is undone, and nothing moves', async ({ page }) => {
  const { added, undo } = await bookmarked(page);
  const before = await undo.boundingBox();
  await relabel(page);
  await expect(undo).not.toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  await expect(added.locator('kbd').first()).toBeHidden();
  expect(await undo.boundingBox()).toEqual(before);
  await page.keyboard.press('Control+z'); // the label, not the bookmark
  await expect(ribbons(page)).toHaveCount(1);
  // The answer stands in front; with it gone, the message is back with its key.
  await message(page, /^Undone:/)
    .getByRole('button', { name: 'Dismiss message' })
    .click();
  await expect(undo).toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  await expect(added.locator('kbd').first()).toBeVisible();
});

test("the message's own Undo still takes back its change with a newer one made", async ({ page }) => {
  const { undo } = await bookmarked(page);
  // A second bookmark further on, whose message is the one on screen; then the first is relabelled, the newer change.
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await expect(ribbons(page)).toHaveCount(2);
  await relabel(page);
  await expect(undo).not.toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  await undo.click();
  await expect(page.locator('[data-toast-region] [data-toast-text]')).toHaveText([/^Undone: Added the bookmark/]);
  await expect(ribbons(page)).toHaveCount(1);
});

test('after a take, a newer change takes the key off "Take saved" and Ctrl+Z takes that change', async ({ page }) => {
  await bookmarked(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  const saved = message(page, /^Take saved/);
  const undo = saved.getByRole('button', { name: 'Undo' });
  await expect(undo).toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  await relabel(page);
  await expect(undo).not.toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-toast-region] [data-toast-text]')).toHaveText([/^Undone: Edited the bookmark/]);
  await expect(ribbons(page)).toHaveCount(1);
});

test('"Stopping place marked." and "moved." name the key too', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(page.locator('[data-word]').first()).toBeAttached();
  for (const said of [/^Stopping place marked\./, /^Stopping place moved\./]) {
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Read to here' }).press('Enter');
    await expect(message(page, said).getByRole('button', { name: 'Undo' })).toHaveAttribute('aria-keyshortcuts', /Control\+Z/);
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  }
});

test("a take's own Undo under a newer change says which to undo first, as a DAW change is undone in order", async ({ page }) => {
  await bookmarked(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  const undo = message(page, /^Take saved/).getByRole('button', { name: 'Undo' });
  await expect(undo).toBeVisible();
  await relabel(page);
  await undo.click();
  await expect(page.locator('[data-toast-region] [data-toast-text]')).toHaveText([/^Undo 'Edited the bookmark .*' first\./]);
});
