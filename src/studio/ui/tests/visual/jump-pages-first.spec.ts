// A page asked for by name in Ctrl+K comes first, so Enter at once opens it and not a word found in the text (#4642).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

test('on Script, "proof" and Enter at once opens Proof', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await page.keyboard.press('Control+K');
  await page.keyboard.type('proof');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Proof' })).toBeVisible();
});

test('on Script, "script" and Enter closes the menu and stays', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await page.keyboard.press('Control+K');
  await page.keyboard.type('script');
  await expect(page.getByRole('option').first()).toHaveText(/Go to Script/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/script/);
});
