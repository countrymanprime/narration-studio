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

const search = (page: Page) => page.getByLabel('Search entries', { exact: true });

for (const [width, height] of [
  [960, 640],
  [1440, 420],
] as const) {
  const open = async (page: Page) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Story Bible');
    await page.locator('[data-entry-id]').first().waitFor();
  };

  test(`Back keeps the search, so the open entry's row is where it was, at ${width}`, async ({ page }) => {
    await open(page);
    await search(page).fill('a');
    await page.locator('[data-entry-id]').last().click();
    const row = await page.locator('[data-entry-id]').last().getAttribute('data-entry-id');
    await page.waitForTimeout(300);
    const was = await tops(page);
    // Where the row stands, in sight or (below the two-pane width, where opening an entry scrolls down to it) above the window.
    const stands = async () => Math.round((await page.locator(`[data-entry-id="${row}"]`).boundingBox())!.y);
    const stood = await stands();
    await goToPage(page, 'Schedule');
    await page.goBack();
    await expect(search(page)).toHaveValue('a');
    await expect.poll(() => tops(page)).toEqual(was);
    expect(await stands()).toBe(stood);
  });

  test(`the menu pressed while on the page leaves a step Back can put back, at ${width}`, async ({ page }) => {
    await open(page);
    await page.locator('[data-entry-id]').last().click();
    await page.waitForTimeout(300);
    const was = await tops(page);
    await goToPage(page, 'Story Bible');
    await page.waitForTimeout(300);
    await goToPage(page, 'Schedule');
    await page.goBack();
    await expect.poll(() => tops(page)).toEqual(was);
  });

  test(`an entry opened again stands where it was left, not where it once was, at ${width}`, async ({ page }) => {
    await open(page);
    const rows = page.locator('[data-entry-id]');
    await rows.nth(1).click();
    await page.locator(BOXES.entry).evaluate((el) => (el.scrollTop = 200));
    await page.waitForTimeout(300);
    // Another entry, then the first again: its box is drawn anew at its top, and nothing scrolls it before the page is left.
    await rows.nth(2).click();
    await rows.nth(1).click();
    await page.waitForTimeout(300);
    expect((await tops(page)).entry).toBe(0);
    await goToPage(page, 'Schedule');
    await page.goBack();
    await page.locator(BOXES.entry).waitFor();
    await page.waitForTimeout(500);
    expect((await tops(page)).entry).toBe(0);
  });

  test(`an entry deleted meanwhile leaves the page, the list and the entry at the top, at ${width}`, async ({ page }) => {
    await open(page);
    await page.locator('[data-entry-id]').last().click();
    const row = await page.locator('[data-entry-id]').last().getAttribute('data-entry-id');
    await page.locator(BOXES.entry).waitFor();
    for (const selector of Object.values(BOXES))
      await page
        .locator(selector)
        .first()
        .evaluate((el) => (el.scrollTop = 200));
    await page.waitForTimeout(300);
    await goToPage(page, 'Schedule');
    await goToPage(page, 'Story Bible');
    await page.locator(`[data-entry-id="${row}"]`).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete entry' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Delete/ })
      .click();
    await expect(page.locator(`[data-entry-id="${row}"]`)).toHaveCount(0);
    await page.goBack();
    await page.goBack();
    await page.locator(BOXES.entry).waitFor();
    await page.waitForTimeout(500);
    expect(await tops(page)).toEqual({ page: 0, list: 0, entry: 0 });
  });
}
