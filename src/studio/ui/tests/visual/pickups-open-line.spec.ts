import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4386 item 6, the design ruling: an open line closes by a press on it or by Escape, and by nothing else that happens on it.
async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Pickups');
  const rows = page.locator('tr[data-pk]');
  const where = page.locator('tr[data-show-where]');
  const line = rows.first();
  // Its time: a part of the line that is no control.
  const press = () => line.locator('td').nth(1).click();
  await press();
  await expect(where).toHaveCount(1);
  return { rows, where, line, press };
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`Pickups / an open line closes by press and by Escape / ${size.width}x${size.height}`, async ({ page }) => {
    const { rows, where, line, press } = await open(page, size);
    await press();
    await expect(where).toHaveCount(0);
    await expect(line).toHaveAttribute('aria-selected', 'false');
    await expect(line).toBeFocused();
    await press();
    await expect(where).toHaveCount(1);
    // A control in the line keeps it open.
    await line.getByRole('checkbox').click();
    await expect(where).toHaveCount(1);
    // Escape closes it, the keyboard stays, and Down goes on to the line after.
    await line.focus();
    await page.keyboard.press('Escape');
    await expect(where).toHaveCount(0);
    await expect(line).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    // A menu takes Escape first.
    await rows.nth(1).click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(where).toHaveCount(1);
  });

  test(`Pickups / a double click opens a line and leaves it open, and Enter opens it in the Booth / ${size.width}x${size.height}`, async ({ page }) => {
    const { rows, where } = await open(page, size);
    await rows.nth(1).locator('td').nth(1).dblclick();
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(where).toHaveCount(1);
    await rows.nth(1).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/booth|record|teleprompter/i);
  });
}
