import { expect, test } from '@playwright/test';
import { boothDrivers } from './drivers/booth';

// #4846: the Record options menu scrolls in a short window, and the pre-roll's note opens under its last row. All of it is brought into view.
for (const size of [
  { width: 1024, height: 768 },
  { width: 960, height: 600 },
]) {
  test(`Booth / the pre-roll note opens in view / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await boothDrivers['levels-menu-preroll-about']!(page);
    await expect(page.getByText(/Pre-roll: Toggle pre-roll on record/)).toBeInViewport({ ratio: 1 });
  });
}

// The narrowest window the app supports: note and button do not both fit, and the button that has the keyboard stays in view.
test('Booth / the pre-roll note opened at 320x300 keeps its button in view, and the page still', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 300 });
  await boothDrivers['levels-menu-preroll-about']!(page);
  await expect(page.getByRole('button', { name: 'About REAPER’s pre-roll' })).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
