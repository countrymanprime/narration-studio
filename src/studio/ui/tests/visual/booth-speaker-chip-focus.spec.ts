// Tab can reach a speaker chip far above or below the lines in view. The Booth's text moves by a transform, so the browser cannot scroll to it: the
// view shows the chip's paragraph itself, and the list the chip opens is on screen (#3970).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const onScreen = (page: Page, selector: string) =>
  page.evaluate((css) => {
    const box = document.querySelector(css)?.getBoundingClientRect();
    if (!box) return null;
    return box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth;
  }, selector);

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
]) {
  test(`a chip reached by Tab is on screen, and the list it opens is, at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    for (let presses = 0; presses < 30; presses += 1) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement?.hasAttribute('data-speaker-chip'))) break;
    }
    await expect(page.locator('[data-speaker-chip]:focus')).toHaveCount(1);
    // The view moves with a short transition and settles a moment later.
    await expect.poll(() => onScreen(page, '[data-speaker-chip]:focus'), { timeout: 3_000 }).toBe(true);
    await page.keyboard.press('Enter');
    const list = page.getByRole('dialog', { name: 'Speaker' });
    await expect(list).toBeVisible();
    await expect.poll(() => onScreen(page, '[data-popover-popup]'), { timeout: 3_000 }).toBe(true);
    await page.keyboard.press('Escape');
    await expect(list).toBeHidden();
  });
}
