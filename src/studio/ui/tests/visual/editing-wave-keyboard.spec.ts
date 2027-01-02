import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4844: a range on Editing's waveform is made, moved and cleared with the keyboard alone, and the keys, once shown, say what the arrows do there.

const script = (page: Page) => page.getByRole('textbox', { name: 'Script with what was heard' });
const waveform = (page: Page) => page.getByRole('group', { name: 'Waveform' });
const start = (page: Page) => page.getByRole('slider', { name: 'Start of range' });
const layer = (page: Page) => page.locator('[data-keys-layer]');
/** The labels as they read while Alt is held, with the keyboard left where it is. */
async function expectKeys(page: Page, words: string): Promise<void> {
  await page.keyboard.down('Alt');
  await expect(layer(page)).toContainText(words);
  await page.keyboard.up('Alt');
}

async function open(page: Page): Promise<void> {
  await page.goto('/?mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, 'Editing');
  // A word with audio, a few in from the top (the heading has none): the one press with a pointer, to put the cursor there.
  await script(page).locator('[data-k][data-kind="w"]').nth(8).click();
  await expect(waveform(page)).toBeVisible();
}

async function selectThree(page: Page): Promise<void> {
  await script(page).focus();
  for (let press = 0; press < 3; press += 1) await page.keyboard.press('Shift+ArrowRight');
}

async function fromJumpMenu(page: Page): Promise<void> {
  await page.keyboard.press('Control+k');
  await page.keyboard.type('make a range');
  await page.keyboard.press('Enter');
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${size.width}`, () => {
    test.use({ viewport: size });

    test('Editing makes a range from the jump menu, moves an edge, opens the waveform’s menu and clears with Escape, by keyboard', async ({ page }) => {
      await open(page);
      await selectThree(page);
      await fromJumpMenu(page);
      await expect(start(page)).toBeFocused();
      await expectKeys(page, 'Edge');
      const before = await start(page).getAttribute('aria-valuenow');
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => start(page).getAttribute('aria-valuenow')).not.toBe(before);
      await page.keyboard.press('Shift+F10');
      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: /Clear the range/ })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      await expect(start(page)).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(start(page)).toHaveCount(0);
      await expect(waveform(page)).toBeFocused();
      await expectKeys(page, 'Scroll, large step');
    });

    test('Editing’s waveform opens its own menu on Shift+F10, and makes a range from it', async ({ page }) => {
      await open(page);
      await selectThree(page);
      await waveform(page).focus();
      await expectKeys(page, 'Scroll');
      await page.keyboard.down('Alt');
      await expect(layer(page)).toBeVisible();
      await expect(layer(page)).not.toContainText('Select words');
      await page.keyboard.up('Alt');
      await page.keyboard.press('Shift+F10');
      const menu = page.getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: /Show the whole recording/ })).toBeVisible();
      await menu.getByRole('menuitem', { name: 'Make a range of the selected words' }).focus();
      await page.keyboard.press('Enter');
      await expect(start(page)).toBeFocused();
    });

    test('Editing says why it cannot make a range with nothing selected', async ({ page }) => {
      await open(page);
      await waveform(page).focus();
      await page.keyboard.press('Shift+F10');
      await expect(page.getByRole('menu').getByRole('menuitem', { name: /Make a range of the selected words/ })).toBeDisabled();
      await expect(page.getByRole('menu')).toContainText('Select words in the script first.');
    });
  });
}
