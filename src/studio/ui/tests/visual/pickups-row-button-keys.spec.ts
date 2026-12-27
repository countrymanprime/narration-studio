import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4395: with the keyboard on a row's button, Down scrolled the page, and a Remove scrolled out of sight could still be pressed. A checked line's
// removal has no Undo. Only a browser lays the list out, so only here is a button out of sight.
for (const size of [
  { width: 1440, height: 420 },
  { width: 960, height: 420 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`Pickups / the line keys move from a row's button, and a Remove out of sight is shown before it is pressed (${at})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/pickups');
    await settlePage(page);
    const rows = page.locator('tr[data-pk]');
    const count = await rows.count();
    await rows
      .first()
      .getByRole('button', { name: /^Mark recorded/ })
      .focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toBeFocused();

    const remove = rows.first().getByRole('button', { name: /^Remove from pickups/ });
    await remove.focus();
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 4000);
    await expect(remove).not.toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(remove).toBeInViewport({ ratio: 0.9 });
    await expect(rows).toHaveCount(count);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(count - 1);
  });
}
