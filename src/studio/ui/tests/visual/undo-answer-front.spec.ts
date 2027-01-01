// A small window shows one message at a time: the answer to an undo takes its place at once, over an older message still up (#4781).
import { expect, test, type Page } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 960, height: 640 } });
test.setTimeout(60_000);

const shown = (page: Page) => page.locator('[data-toast-region] [data-toast-text]');
const older = (page: Page) => expect(shown(page)).toHaveText(['Bookmark added.']);
const answers = (page: Page, sentence: RegExp) => expect(shown(page)).toHaveText([sentence], { timeout: 500 });

/** A take, then a bookmark whose message is still up. */
async function takeThenBookmark(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  await expect(shown(page)).toHaveText([/^Take saved/]);
  await page.getByRole('button', { name: 'Dismiss message' }).click();
  await page.mouse.move(0, 0); // a pointer resting on the stack keeps what is under it
  await page.keyboard.press('b');
  await older(page);
}

test('Ctrl+Z is answered in front of the message still up', async ({ page }) => {
  await takeThenBookmark(page);
  await page.keyboard.press('Control+z');
  await answers(page, /^Undone: Added (a|the) bookmark/);
  await page.keyboard.press('Control+z');
  await answers(page, /^Removed the last take/);
});

test('a refused undo is answered in front too', async ({ page }) => {
  await takeThenBookmark(page);
  await page.keyboard.press('Control+z'); // the bookmark
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet());
  await page.keyboard.press('b'); // an older message again
  await page.keyboard.press('Control+z'); // the bookmark
  await page.keyboard.press('b');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z'); // the take, which the DAW cannot answer for
  await answers(page, /REAPER|take/i);
  await expect(shown(page)).not.toHaveText([/^Removed the last take/]);
});

test('Undo in the Undo history is answered in front', async ({ page }) => {
  await takeThenBookmark(page);
  await page.keyboard.press('Control+Shift+H');
  await page
    .getByRole('dialog', { name: /history/i })
    .getByRole('button', { name: /^Undo/ })
    .first()
    .click();
  await answers(page, /^Undone: Added (a|the) bookmark/);
});

test("a later answer takes the place of the one from a message's own Undo", async ({ page }) => {
  await takeThenBookmark(page);
  await page.keyboard.press('Control+z'); // the bookmark
  await page.getByRole('button', { name: 'Dismiss message' }).click();
  await page.mouse.move(0, 0);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  await page.keyboard.press('b');
  await page.locator('[data-toast-region]').getByRole('button', { name: 'Undo' }).click(); // the bookmark, from its message
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+z'); // the take
  await answers(page, /^Removed the last take/);
});

test("the mouse's Undo on a message is answered in its place, the pointer left there", async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.keyboard.press('b');
  await older(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  await expect(shown(page)).toHaveText([/^Take saved/]);
  await page
    .locator('[data-toast-region]')
    .getByRole('button', { name: /^(Undo|Remove the take)$/ })
    .click();
  await answers(page, /^Removed the last take/);
});

for (const by of ['the mouse', 'F6 and Shift+Enter'])
  test(`Undo on "Bookmark added." by ${by} is answered by name in its place (#4791)`, async ({ page }) => {
    await takeThenBookmark(page);
    const undo = page.locator('[data-toast-region]').getByRole('button', { name: 'Undo' });
    if (by === 'the mouse') await undo.click();
    else {
      // In the Booth a plain Enter is the take's, on a message too: Shift+Enter presses its button.
      await page.keyboard.press('F6');
      await expect(undo).toBeFocused();
      await page.keyboard.press('Shift+Enter');
    }
    await answers(page, /^Undone: Added the bookmark “.+”$/);
  });
