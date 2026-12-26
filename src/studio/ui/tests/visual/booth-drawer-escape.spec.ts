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

test('Escape closes a hint on one of the panel’s buttons first, then the drawer', async ({ page }) => {
  await openDrawer(page);
  await panel(page).locator('button').first().hover();
  await escapeTwice(page, page.locator('[data-hint-popup]'));
});
