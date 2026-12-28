// Escape over the Booth's side drawer closes the top layer only, and the drawer is the last to go (#4787).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

test.use({ viewport: { width: 960, height: 640 } });

const panel = (page: Page) => page.locator('#booth-side');

async function openDrawer(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.getByRole('button', { name: 'Toggle the side panel' }).click();
  await expect(panel(page)).toBeVisible();
}

async function escapeTwice(page: Page, layer: ReturnType<Page['getByRole']>): Promise<void> {
  await expect(layer).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(layer).toBeHidden();
  await expect(panel(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
}

for (const [name, key] of [
  ['the jump menu by Ctrl+F', 'Control+f'],
  ['the jump menu by Ctrl+K', 'Control+k'],
  ['the shortcut sheet', 'Shift+Slash'],
] as const) {
  test(`Escape closes ${name} first, then the drawer`, async ({ page }) => {
    await openDrawer(page);
    await page.locator('#booth-side').focus();
    await page.keyboard.press(key);
    await escapeTwice(page, page.getByRole('dialog'));
  });
}

test('Escape closes “Stop recording?” first, then the drawer', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  // Somewhere for Back to go.
  await goToPage(page, 'Proof');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
  await page.getByRole('button', { name: 'Toggle the side panel' }).click();
  await expect(panel(page)).toBeVisible();
  await page.locator('#booth-side').focus();
  await page.keyboard.press('Alt+ArrowLeft');
  await escapeTwice(page, page.getByRole('alertdialog', { name: 'Stop recording?' }));
  await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
});

const hint = (page: Page) => page.locator('[data-hint-popup]');
const inBooth = (page: Page) => expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();

test('a hint under a resting mouse goes with the drawer on the first Escape, and a quick second one stays in the Booth', async ({ page }) => {
  await openDrawer(page);
  await panel(page).locator('button').first().hover();
  await expect(hint(page)).toBeVisible();
  // The first press takes both; the second, sent at once as a narrator used to two layers would, must not leave.
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden({ timeout: 300 });
  await page.keyboard.press('Escape');
  await expect(hint(page)).toHaveCount(0);
  await inBooth(page);
  // A press of the narrator's own, later, leaves the Booth as ever.
  await page.waitForTimeout(700);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('heading', { level: 1, name: 'Script', exact: true })).toBeVisible();
});

test('a held Escape that closed the drawer and a hint stays in the Booth', async ({ page }) => {
  await openDrawer(page);
  await panel(page).locator('button').first().hover();
  await expect(hint(page)).toBeVisible();
  await page.keyboard.down('Escape');
  await page.waitForTimeout(700);
  for (let i = 0; i < 3; i++) await page.keyboard.down('Escape');
  await page.keyboard.up('Escape');
  await expect(panel(page)).toBeHidden();
  await inBooth(page);
});

for (const where of ['the drawer itself', 'nothing'] as const) {
  for (const take of [false, true]) {
    test(`with the keyboard on ${where}${take ? ' during a take' : ''}, one Escape closes the drawer and its hint and no more`, async ({ page }) => {
      await openDrawer(page);
      if (take) {
        await page.keyboard.press('Enter');
        await expect(page.getByRole('button', { name: /^Stop/ })).toBeVisible();
      }
      await panel(page).focus();
      if (where === 'nothing') await panel(page).evaluate((el) => (el as HTMLElement).blur());
      await panel(page).locator('button').first().hover();
      await expect(hint(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel(page)).toBeHidden();
      await expect(hint(page)).toHaveCount(0);
      await page.waitForTimeout(700);
      await expect(page.getByRole('button', { name: take ? /^Stop/ : /^Record$/ })).toBeVisible();
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
    });
  }
}

test('Escape closes the hint of the button the keyboard is on first, then the drawer', async ({ page }) => {
  await openDrawer(page);
  await panel(page).focus();
  await page.keyboard.press('Tab');
  await escapeTwice(page, hint(page));
});
