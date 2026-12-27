// Proof keeps the note a narrator chose, however it was chosen, and coming back leaves the keyboard on the page (#4909).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const rows = (page: Page) => page.locator('section[aria-label="Notes"] tbody tr[data-row]');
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
}

/** To Pickups and back by the rail, then the note there now: still the one chosen, with the keyboard on the page, and W decides it. */
async function awayAndBack(page: Page, time: string): Promise<void> {
  await goToPage(page, 'Pickups');
  await goToPage(page, 'Proof');
  const chosen = rows(page).filter({ hasText: time });
  await expect(chosen).toHaveAttribute('aria-current', 'true');
  await expect(chosen).toBeInViewport();
  await expect.poll(() => onPage(page)).toBe(true);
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
    await expect(page).toHaveURL(/chapter=chapter-1/);
    await awayAndBack(page, '00:00:12.400');
  });

  test(`a note stepped to is still selected on coming back (${at})`, async ({ page }) => {
    await allChapters(page, size);
    await rows(page).filter({ hasText: '00:00:00.000' }).first().click();
    await expect(page).toHaveURL(/chapter=chapter-1/);
    await page.locator('main').focus();
    await page.keyboard.press('j');
    await page.keyboard.press('j');
    await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'true');
    const time = (await rows(page).nth(2).innerText()).match(/\d\d:\d\d:\d\d\.\d{3}/)![0];
    await awayAndBack(page, time);
  });
}
