import { expect, test, type Page } from '@playwright/test';
import { proofDrivers } from './drivers/proof';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4090: while a check runs, the Check recordings dialog only shows it. Escape closes it as X does, and in the Booth the take key closes it
// and acts, so it never blocks Stop.

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Check recordings' });
const chip = (page: Page) => page.getByRole('button', { name: /^Recording check:/ });
const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });

/** A check held running, its dialog closed. */
async function runningCheck(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await proofDrivers['check-checking'](page);
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await expect(chip(page)).toBeVisible();
}

/** In a take in the Booth, with the check's dialog opened again from the chip. */
async function showDuringTake(page: Page): Promise<void> {
  await runningCheck(page);
  await goToPage(page, 'Booth');
  await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  await page.keyboard.press('Space');
  await stop(page).waitFor();
  // Past the start of the take: a second press within its first second is taken for a bounce of the one that started it.
  await page.waitForTimeout(1500);
  await chip(page).click();
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(dialog(page).getByRole('button', { name: 'Stop checking' })).toBeVisible();
}

test('Booth / Space closes the running check dialog and stops the take, and the check goes on', async ({ page }) => {
  await showDuringTake(page);
  await page.keyboard.press('Space');
  await expect(dialog(page)).toHaveCount(0);
  await expect(record(page)).toBeVisible();
  await expect(chip(page)).toBeVisible();
});

test('Booth / Escape closes the running check dialog only, and the next Space stops the take', async ({ page }) => {
  await showDuringTake(page);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(stop(page)).toBeVisible();
  await expect(chip(page)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(record(page)).toBeVisible();
});

test('Proof / Escape closes the running check dialog and the chip is back', async ({ page }) => {
  await runningCheck(page);
  await chip(page).click();
  await page.getByRole('button', { name: 'Show', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(chip(page)).toBeVisible();
});
