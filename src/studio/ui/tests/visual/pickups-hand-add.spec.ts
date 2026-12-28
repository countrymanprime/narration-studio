import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4395: a line added by hand gave no word and could land out of sight. The closing popover hands the keyboard back first, which only a browser does.
for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 500 },
]) {
  test(`Pickups / a line added by hand is said, selected and in sight (${size.width}x${size.height})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/pickups');
    await settlePage(page);
    await page.getByRole('button', { name: 'Add a pickup by hand' }).click();
    await page.getByRole('textbox', { name: 'Time in the recording' }).fill('59:00');
    await page.getByRole('textbox', { name: 'Line to re-record' }).fill('A line added by hand');
    await page.getByRole('textbox', { name: 'Line to re-record' }).press('Enter');
    await expect(page.locator('[data-toast-region] [data-toast-text]', { hasText: /^Added to / })).toBeVisible();
    const row = page.locator('tr[data-pk]', { hasText: 'A line added by hand' });
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport({ ratio: 0.9 });
  });
}
