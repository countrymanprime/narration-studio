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

test('Settings’ Back to the page returns to the place left, as the browser’s Back does', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/master');
  await settlePage(page);
  await scroll(page, 300);
  const left = await scroll(page);
  expect(left).toBeGreaterThan(0);
  await page.keyboard.press('Control+,');
  // Off the narrow rail, which opens over the page under a resting pointer.
  await page.mouse.move(600, 300);
  await page.getByRole('button', { name: 'Back to Master & QC' }).click();
  await expect(page).toHaveURL(/\/master/);
  await expect.poll(() => scroll(page)).toBe(left);
});

test('Back to Proof holds the place while the page fills', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/proof');
  await settlePage(page);
  await page.getByRole('table').first().getByRole('row').nth(3).click();
  await scroll(page, 757);
  // The row just clicked is still being laid out, which moves the scroll: where the narrator leaves it is read once it has stopped changing.
  let left = -1;
  await expect
    .poll(
      async () => {
        const before = left;
        left = await scroll(page);
        return left - before;
      },
      { intervals: [500] },
    )
    .toBe(0);
  expect(left).toBeGreaterThan(0);
  await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('button', { name: 'Schedule' }).click();
  await expect(page).toHaveURL(/\/schedule/);
  await page.goBack();
  await settlePage(page);
  // Past the time the place is held for: where the page stands then is where it stays.
  await page.waitForTimeout(2500);
  expect(await scroll(page)).toBe(left);
});

test('Back and Forward to Master & QC stay at the place left, though the page draws itself in from above', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto('/production');
  await settlePage(page);
  const rail = page.getByRole('navigation', { name: 'Primary navigation' });
  await rail.getByRole('button', { name: 'Master & QC' }).click();
  // Arriving puts the page at its top, so the scroll waits for the page to be there.
  await expect(page.getByRole('heading', { name: 'Master & QC' })).toBeVisible();
  await settlePage(page);
  await scroll(page, 200);
  await expect.poll(() => scroll(page)).toBe(200);
  await rail.getByRole('button', { name: 'Production' }).click();
  await expect(page).toHaveURL(/\/$/);
  for (const move of [() => page.goBack(), async () => void (await page.goBack(), await page.goForward())]) {
    await move();
    await settlePage(page);
    // Past the time the place is held for: where the page stands then is where it stays.
    await page.waitForTimeout(2500);
    expect(await scroll(page)).toBe(200);
  }
});

test('an entry the router did not make (a typed address) is no Back: the page is not held at its top', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.goto('/production');
  await settlePage(page);
  await page.evaluate(() => {
    window.history.pushState(null, '', '/master');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByRole('heading', { name: 'Master & QC' })).toBeVisible();
  await settlePage(page);
  await scroll(page, 200);
  await page.waitForTimeout(500);
  expect(await scroll(page)).toBeGreaterThanOrEqual(200);
});

test('a chapter chosen in the jump menu takes the keyboard to its row', async ({ page }) => {
  await page.goto('/master');
  await settlePage(page);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('chapter 2');
  await page.keyboard.press('Enter');
  const chosen = page.locator('table[aria-label="Per-file checks"] tr[aria-selected="true"]');
  await expect(chosen).toBeFocused();
  const before = await chosen.textContent();
  await page.keyboard.press('ArrowDown');
  await expect(chosen).toBeFocused();
  expect(await chosen.textContent()).not.toBe(before);
});
