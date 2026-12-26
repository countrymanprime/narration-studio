// The page-break rule in the Booth stands clear of the text above and below it at the smallest, default and largest Text size (#3305).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady, readFromStart } from './helpers/viewTop';

// The default is 40 px and each press of - or = moves it 4 px.
for (const { size, key, presses } of [
  { size: 24, key: 'Minus', presses: 4 },
  { size: 40, key: 'Equal', presses: 0 },
  { size: 72, key: 'Equal', presses: 8 },
]) {
  test(`the page break clears the text above and below at ${size} px`, async ({ page }) => {
    // Stepping the reading to the break takes hundreds of key presses.
    test.slow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    // Chapter 1 opens past the Page 2 break.
    await readFromStart(page);
    for (let press = 0; press < presses; press += 1) await page.keyboard.press(key);
    const marker = page.locator('[data-page-break="2"]');
    await marker.waitFor({ state: 'attached' });
    // Both sides of the break are far from the view until the reading is near, and a far paragraph is held at an estimated height.
    for (let step = 0; step < 80; step += 1) {
      const box = await marker.boundingBox();
      if (box && box.y > 200 && box.y < 600) break;
      await page.keyboard.press('ArrowDown');
    }
    const reached = await marker.boundingBox();
    expect(reached && reached.y > 200 && reached.y < 600, 'the break is in the middle of the view').toBeTruthy();
    const gap = () =>
      page.evaluate(() => {
        const rule = document.querySelector('[data-page-break="2"]')!.getBoundingClientRect();
        const line = rule.top + rule.height / 2;
        const words = [...document.querySelectorAll('[data-booth-text] [data-word]')].map((word) => word.getBoundingClientRect());
        const above = Math.max(...words.filter((word) => word.top + word.height / 2 < line).map((word) => word.bottom));
        const below = Math.min(...words.filter((word) => word.top + word.height / 2 > line).map((word) => word.top));
        return { above: line - above, below: below - line, size: getComputedStyle(document.querySelector('[data-booth-text] [data-word]')!).fontSize };
      });
    await page.waitForTimeout(1_000);
    const measured = await gap();
    expect(measured.size).toBe(`${size}px`);
    // With no words on one side the distance is infinite, which would pass the floors.
    expect(Number.isFinite(measured.above) && Number.isFinite(measured.below), JSON.stringify(measured)).toBe(true);
    expect(measured.above, JSON.stringify(measured)).toBeGreaterThanOrEqual(size * 0.9);
    expect(measured.below, JSON.stringify(measured)).toBeGreaterThanOrEqual(size * 0.6);
  });
}

// #3299: what a right click offers on a page's label has a keyboard route.
test('a page label takes focus, and Shift+F10 opens Read to here there', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  const marker = page.getByRole('group', { name: 'Page 2' });
  // By Tab, as a keyboard user arrives: the Booth brings into view only what focus reached from the keyboard.
  await marker.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(marker).toBeFocused();
  await expect(marker).toBeInViewport();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Read to here' }).press('Enter');
  await expect(page.getByRole('button', { name: /^Read to here/ })).toBeVisible();
});
