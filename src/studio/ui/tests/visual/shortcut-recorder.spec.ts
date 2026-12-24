import { expect, test } from '@playwright/test';
import { openSettings } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4232: the recorder grows as its prompt goes in and again with a clash, under a row that can be near the window's foot.
test('the shortcut recorder stays wholly in a 960x600 window as it grows', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Appearance & keys');
  const change = page.getByRole('button', { name: 'Change the shortcut for Next paragraph' });
  // At the foot of the window, where the box has the least room.
  await change.evaluate((button) => button.scrollIntoView({ block: 'end' }));
  await change.focus();
  await page.keyboard.press('Enter');
  const box = page.locator('[data-gesture-recorder]');
  await expect(box.getByRole('button', { name: 'Cancel' })).toBeInViewport({ ratio: 1 });
  await expect(box).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('ArrowRight');
  await expect(box.getByRole('button', { name: 'Try another key' })).toBeInViewport({ ratio: 1 });
  await expect(box).toBeInViewport({ ratio: 1 });
});
