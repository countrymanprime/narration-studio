import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4386 item 4: Escape in the Booth, opened from Pickups, returns as Back does: the line selected, with the keyboard on it.
for (const [name, leave] of [
  ['Escape', 'Escape'],
  ['the browser’s Back', null],
] as const) {
  test(`Pickups / leaving the Booth by ${name} comes back to the line`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    const line = page.locator('tr[data-pk]').nth(2);
    const id = await line.getAttribute('data-pk');
    await line.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/booth|teleprompter/);
    await expect(page.locator('[data-booth-text] [data-word]').first()).toBeVisible();
    if (leave) await page.keyboard.press(leave);
    else await page.goBack();
    await expect(page).toHaveURL(/pickups/);
    const back = page.locator(`tr[data-pk="${id}"]`);
    await expect(back).toBeFocused();
    await expect(back).toHaveAttribute('aria-selected', 'true');
  });
}

test('Pickups / leaving a whole session by Escape comes back to the button that opened it', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  await page.locator('tr[data-pk]').first().waitFor();
  await page.locator('[data-pickup-session-open]').click();
  await expect(page.locator('[data-booth-text] [data-word]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/pickups/);
  await expect(page.locator('[data-pickup-session-open]')).toBeFocused();
});
