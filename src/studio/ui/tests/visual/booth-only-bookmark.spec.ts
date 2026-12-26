// A bookmark step with only the bookmark the narrator is on says so, rather than that there is none (#4788).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

for (const where of ['Booth', 'Script'] as const) {
  test(`${where}: after B, Alt+] and Alt+[ never say there are no bookmarks`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, where);
    if (where === 'Booth') await boothChapterReady(page);
    else await expect(page.locator('[data-para]').first()).toBeVisible();
    await page.keyboard.press('b');
    if (where === 'Script') await page.keyboard.press('Escape');
    await expect(page.locator('[data-bm]').first()).toBeVisible();
    // The pulse of the bookmark just made, if it has one, has ended.
    await expect(page.locator('[data-just-changed]')).toHaveCount(0, { timeout: 10_000 });
    for (const key of ['Alt+BracketRight', 'Alt+BracketRight', 'Alt+BracketLeft']) await page.keyboard.press(key);
    await expect(page.getByText('You are at your only bookmark.').first()).toBeAttached();
    // Its ribbon pulses, as when it is gone to.
    await expect(page.locator('[data-just-changed]').first()).toBeAttached();
    await expect(page.getByText('No bookmarks yet.')).toHaveCount(0);
  });
}
