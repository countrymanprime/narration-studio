import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settleFrames, settlePage } from './helpers/settle';

// A long Pickups list draws only the rows near the view (#4351), at heights it learns as it draws them. Scrolling into rows it has not drawn yet must
// not move the lines the narrator is reading: each wheel step moves them by the step and no more. jsdom lays nothing out, so only a browser sees this.
const LINES = 1700;
const STEP = 100;

/** Makes the mock list `LINES` pickups of one, three and many lines of text, so no one estimate of a row's height fits them. */
async function longList(page: Page): Promise<void> {
  await page.addInitScript((count) => {
    const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: { pickupsList: () => Promise<{ pickups: object[] }> } };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      pickupsList: async () => {
        const list = await w.__NARRATION_MOCK_BASE__!.pickupsList();
        const word = 'and the birds with draggled feathers ';
        return {
          ...list,
          pickups: Array.from({ length: count }, (_, i) => ({
            ...list.pickups[i % list.pickups.length],
            id: `you:long-${i}`,
            time: i,
            script: `Line ${i} ${word.repeat([0, 0, 2, 6][(i * 7) % 4]!)}`,
          })),
        };
      },
    };
  }, LINES);
}

/** The first pickup row wholly below the top bar: its id and where it stands in the window. */
const firstRowInView = (page: Page) =>
  page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>('tr[data-pk]')].find((tr) => tr.getBoundingClientRect().top > 150)!;
    return { id: row.dataset.pk!, top: row.getBoundingClientRect().top };
  });
const topOf = (page: Page, id: string) => page.evaluate((id) => document.querySelector(`tr[data-pk="${id}"]`)?.getBoundingClientRect().top ?? null, id);

for (const size of [
  { width: 1440, height: 900 },
  { width: 960, height: 600 },
  { width: 768, height: 1024 },
]) {
  test(`Pickups / a long list holds still while it scrolls up into rows not drawn yet / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk]').first().waitFor();
    // To the middle in one go, as a scrollbar drag or a return from the Booth does: nothing around there has been drawn.
    await page.evaluate(() => {
      const scroller = [...document.querySelectorAll<HTMLElement>('*')].find(
        (el) => el.scrollHeight > el.clientHeight + 1000 && /auto|scroll/.test(getComputedStyle(el).overflowY),
      );
      if (scroller) scroller.scrollTop = scroller.scrollHeight / 2;
      else window.scrollTo(0, document.documentElement.scrollHeight / 2);
    });
    await settleFrames(page);
    await page.mouse.move(size.width / 2, size.height / 2);
    const moved: number[] = [];
    for (let step = 0; step < 25; step++) {
      const before = await firstRowInView(page);
      await page.mouse.wheel(0, -STEP);
      await page.waitForTimeout(120);
      await settleFrames(page);
      const after = await topOf(page, before.id);
      expect(after, `${before.id} is still drawn after step ${step}`).not.toBeNull();
      moved.push(Math.round(after! - before.top));
    }
    expect(
      moved.filter((distance) => Math.abs(distance - STEP) > 2),
      `every step moves the rows ${STEP} px: ${moved.join()}`,
    ).toEqual([]);
  });
}

/** Whether the row of `id` is wholly in the window, below the top bar. */
async function inView(page: Page, id: string): Promise<void> {
  const row = page.locator(`tr[data-pk="${id}"]`);
  await expect(row).toBeFocused();
  // Rows drawn after the focus must not push it out again.
  await page.waitForTimeout(500);
  const box = (await row.boundingBox())!;
  expect(box.y, `${id} is below the top bar`).toBeGreaterThan(50);
  expect(box.y + box.height, `${id} is above the bottom edge`).toBeLessThanOrEqual(page.viewportSize()!.height);
}

for (const size of [
  { width: 1440, height: 900 },
  { width: 1100, height: 800 },
  { width: 768, height: 1000 },
]) {
  test(`Pickups / a far line picked in the jump menu, and returned to from the Booth, is on screen / ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await longList(page);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.locator('tr[data-pk]').first().waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').last().fill('Line 1201');
    await page
      .getByRole('option', { name: /Line 1201\b/ })
      .first()
      .click();
    await inView(page, 'you:long-1201');
    await page.locator('tr[data-pk="you:long-1201"]').getByRole('button', { name: 'Open in Booth at this line' }).click();
    await page.waitForURL(/booth/);
    await page.goBack();
    await inView(page, 'you:long-1201');
  });
}
