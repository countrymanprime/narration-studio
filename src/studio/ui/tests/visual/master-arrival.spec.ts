import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4273: how a narrator arrives on Master & QC, and leaves it for Settings.
const scroll = (page: Page, to?: number) =>
  page.evaluate((to) => {
    const scroller = [...document.querySelectorAll<HTMLElement>('#main-content div')].find((div) => getComputedStyle(div).overflowY === 'auto')!;
    if (to !== undefined) scroller.scrollTop = to;
    return scroller.scrollTop;
  }, to);

test('a page opens at its top, and Back returns to where the narrator was', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto('/production');
  await settlePage(page);
  await scroll(page, 500);
  await expect.poll(() => scroll(page)).toBe(500);
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Master & QC' }).click();
  await expect(page.getByRole('heading', { name: 'Master & QC' })).toBeInViewport();
  expect(await scroll(page)).toBe(0);
  await page.goBack();
  await expect.poll(() => scroll(page)).toBe(500);
});

for (const [width, height] of [
  [1100, 700],
  [1440, 900],
] as const) {
  test(`Settings opened at a section keeps its Back button on screen, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/master');
    await settlePage(page);
    await page.getByRole('button', { name: 'Open Settings' }).click();
    await expect(page).toHaveURL(/settings#cleanup/);
    const back = page.getByRole('button', { name: 'Back to Master & QC' });
    await expect(back).toHaveCount(1);
    await expect.poll(() => scroll(page)).toBeGreaterThan(400);
    await expect(back).toBeInViewport();
    await expect(page.getByRole('navigation', { name: 'Settings categories' }).getByRole('button', { name: 'Back to Master & QC' })).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/\/master/);
  });
}
