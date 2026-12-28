// Back puts the Story Bible where it was (#4980): its entry list and its entry scroll in boxes of their own, and below the two-pane width the shell scrolls
// the page. Each is left scrolled, the page is left, and Back finds them all again.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

test.setTimeout(60_000);

const BOXES = { page: 'main > div.overflow-y-auto', list: '[data-keep-scroll="entries"]', entry: '[data-keep-scroll^="entry:"]' };
const tops = (page: Page) =>
  page.evaluate(
    (boxes) => Object.fromEntries(Object.entries(boxes).map(([name, selector]) => [name, Math.round(document.querySelector(selector)?.scrollTop ?? -1)])),
    BOXES,
  );

for (const [width, height] of [
  [960, 640],
  // Short, so that the mock book's few entries are more than the list shows.
  [1440, 420],
] as const) {
  for (const away of ['Schedule', 'Booth'] as const) {
    test(`Back from ${away} puts the Story Bible where it was at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Story Bible');
      await page.locator('[data-entry-id]').nth(1).click();
      await page.locator(BOXES.entry).waitFor();
      await page.waitForTimeout(500);
      // As far as 200 px, or to the foot of a shorter box.
      for (const selector of Object.values(BOXES))
        await page
          .locator(selector)
          .first()
          .evaluate((el) => (el.scrollTop = 200));
      await page.waitForTimeout(300);
      const was = await tops(page);
      const open = () => page.locator(BOXES.entry).getAttribute('data-keep-scroll');
      const chosen = await open();
      // The entry, and the list or the page under it, have something to scroll: the test is of nothing otherwise.
      expect(was.entry! + was.page!, JSON.stringify(was)).toBeGreaterThan(0);
      expect(was.list, JSON.stringify(was)).toBeGreaterThan(0);
      await goToPage(page, away);
      if (away === 'Booth') await boothChapterReady(page);
      await page.goBack();
      await expect.poll(() => tops(page)).toEqual(was);
      await page.waitForTimeout(500);
      expect(await tops(page)).toEqual(was);
      expect(await open()).toBe(chosen);
      // From the menu the page starts at its top again.
      await goToPage(page, 'Schedule');
      await goToPage(page, 'Story Bible');
      await page.waitForTimeout(500);
      expect((await tops(page)).list).toBe(0);
    });
  }
}
