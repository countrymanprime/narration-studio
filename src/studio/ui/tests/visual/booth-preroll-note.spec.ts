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
