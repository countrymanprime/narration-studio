// #4400 item 1: Ctrl+K, "booth", Enter, Enter from another page started a take with no word. The second Enter of a double press does nothing and says
// so, as after a pick made inside the Booth (#4262); a press a moment later still records.
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

const SENTENCE = 'Enter came just after a choice, so nothing started. Press again to record.';

// Short of the 500 ms hold by enough that a slow runner stays inside it. A press with no gap lands before the Booth hears its keys: the case below covers one on a drawn Booth.
for (const gap of [150, 300]) {
  test(`a double Enter on the jump menu's Booth row, ${gap} ms apart, starts no take`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+KeyK');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Go to Booth');
    await expect(page.getByRole('option', { name: /^Go to Booth/ })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');
    if (gap) await page.waitForTimeout(gap);
    await page.keyboard.press('Enter');
    const record = page.getByRole('button', { name: /^Record$/, includeHidden: true });
    await expect(record).toBeEnabled();
    const stop = page.getByRole('button', { name: /^Stop$/ });
    await page.waitForTimeout(1500);
    await expect(stop).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(stop).toBeVisible({ timeout: 8000 });
  });
}

test('the ignored second Enter says why', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  // Once there and back, so the Booth is drawn at once and the second press lands on it.
  await goToPage(page, 'Booth');
  await page.keyboard.press('Escape');
  await page.getByRole('heading', { level: 1, name: 'Script' }).waitFor();
  await page.keyboard.press('Control+KeyK');
  await page.getByRole('combobox', { name: 'Jump menu' }).fill('Go to Booth');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /^Record$/, includeHidden: true }).waitFor();
  await page.keyboard.press('Enter');
  await expect(page.getByText(SENTENCE).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toHaveCount(0);
});
