// Proof keeps the note a narrator chose, however it was chosen, and coming back leaves the keyboard on the page (#4909).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
/** What scrolls the page: the shell's scroller. */
const scroller = (page: Page) => page.locator('#main-content > div.overflow-y-auto, #main-content div.scroll-chrome-hidden.overflow-y-auto').first();
/** The keyboard on the page itself: on nothing, or on the page's main area. */
const onPage = (page: Page) => page.evaluate(() => document.activeElement === document.body || document.activeElement?.tagName === 'MAIN');

async function allChapters(page: Page, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await expect(rows(page)).toHaveCount(4);
  await page.locator('main').focus();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/chapter=/);
  // The address changes before the view draws: a row clicked until then is the chapter view's.
  await expect(page.getByRole('button', { name: /^Chapter: All chapters/ })).toBeVisible();
}

/** The row clicked opened its chapter: the address changes before the view draws, so both are waited for. */
async function chapterOneDrawn(page: Page): Promise<void> {
  await expect(page).toHaveURL(/chapter=chapter-1/);
  await expect(page.getByRole('button', { name: /^Chapter: Chapter 1:/ })).toBeVisible();
}

/** To Pickups and back by the rail, then the note there now: still the one chosen, with the keyboard on the page, and W decides it. */
async function awayAndBack(page: Page, time: string): Promise<void> {
  await goToPage(page, 'Pickups');
  await goToPage(page, 'Proof');
  const chosen = rows(page).filter({ hasText: time });
  await expect(chosen).toHaveAttribute('aria-current', 'true');
  await expect(chosen).toBeInViewport();
  // Waited out first: the keyboard starts on the page and it is a later move to the chapter button that this watches for.
  await page.waitForTimeout(600);
  expect(await onPage(page)).toBe(true);
  await page.keyboard.press('w');
  await expect(chosen).toContainText('Fine as read');
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const at = `${size.width}x${size.height}`;

  test(`a note clicked in All chapters is still selected on coming back (${at})`, async ({ page }) => {
    await allChapters(page, size);
    await rows(page).filter({ hasText: '00:00:12.400' }).click();
    await chapterOneDrawn(page);
    await awayAndBack(page, '00:00:12.400');
  });

  test(`Back returns the page exactly as it was left, the note out of view too (${at})`, async ({ page }) => {
    await allChapters(page, size);
    await rows(page).filter({ hasText: '00:00:12.400' }).click();
    await chapterOneDrawn(page);
    await scroller(page).evaluate((element) => (element.scrollTop = 0));
    await goToPage(page, 'Pickups');
    await page.goBack();
    await expect(rows(page).filter({ hasText: '00:00:12.400' })).toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(600);
    expect(await scroller(page).evaluate((element) => element.scrollTop)).toBe(0);
  });

  for (const way of ['stepped to', 'clicked'] as const) {
    test(`a note ${way} in a chapter opened from Production is still selected on coming back (${at})`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await page
        .getByRole('row', { name: /Down the Rabbit-Hole/ })
        .first()
        .click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Open Proof/ }).click();
      await expect(rows(page)).toHaveCount(4);
      if (way === 'clicked') await rows(page).nth(2).click();
      else {
        await page.locator('main').focus();
        await page.keyboard.press('j');
        await page.keyboard.press('j');
      }
      await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
      const time = (await rows(page).nth(2).innerText()).match(/\d\d:\d\d:\d\d\.\d{3}/)![0];
      await awayAndBack(page, time);
    });
  }

  test(`Back, to a kept place that shows the note, moves nothing (${at})`, async ({ page }) => {
    await allChapters(page, size);
    await rows(page).filter({ hasText: '00:00:12.400' }).click();
    await chapterOneDrawn(page);
    const chosen = rows(page).filter({ hasText: '00:00:12.400' });
    await chosen.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const at = await scroller(page).evaluate((element) => element.scrollTop);
    await goToPage(page, 'Pickups');
    await page.goBack();
    await expect(chosen).toHaveAttribute('aria-current', 'true');
    await page.waitForTimeout(600);
    expect(await scroller(page).evaluate((element) => element.scrollTop)).toBe(at);
  });

  test(`a note stepped to is still selected on coming back (${at})`, async ({ page }) => {
    await allChapters(page, size);
    await rows(page).filter({ hasText: '00:00:00.000' }).first().click();
    await chapterOneDrawn(page);
    await page.locator('main').focus();
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    const time = (await rows(page).nth(2).innerText()).match(/\d\d:\d\d:\d\d\.\d{3}/)![0];
    await awayAndBack(page, time);
  });
}
