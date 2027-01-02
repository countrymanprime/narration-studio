// #3318: a button that takes the place of the one pressed with a key takes the keyboard too, so Cancel is under Enter without tabbing back.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

test('Enter on Download leaves the keyboard on Cancel', async ({ page }) => {
  await page.goto('/settings?mockAssets=missing');
  await settlePage(page);
  await page.getByRole('button', { name: 'Models & downloads' }).click();
  const download = page.getByRole('button', { name: /^Download .+ \(/ }).first();
  const name = (await download.getAttribute('aria-label'))!.replace(/^Download (.+) \(.*$/, '$1');
  await download.press('Enter');
  await expect(page.getByRole('button', { name: `Cancel the download of ${name}` })).toBeFocused();
});
