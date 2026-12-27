import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #3788: a chapter longer than one delivery file may be is said on the two pages that list chapters with their estimate.
for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`a long chapter is warned about on Script and Production, at ${width} x ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/script?mockManuscript=long');
    await settlePage(page);
    await page.mouse.move(width / 2, height / 2);
    const script = page.getByText('Over ACX’s 120 min limit for one file.');
    await expect(script).toHaveCount(1);
    // The reader settles its own reading place on arrival, so the scroll is asked again until it holds.
    await expect(async () => {
      await script.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      await expect(script).toBeInViewport({ timeout: 500 });
    }).toPass();
    await page.goto('/?mockManuscript=long');
    await settlePage(page);
    const mark = page.getByRole('table').getByText(/About \d+ min, over ACX’s 120 min limit/);
    await expect(mark).toHaveCount(1);
    await mark.locator('xpath=ancestor::tr').scrollIntoViewIfNeeded();
    const cell = mark.locator('xpath=ancestor::td');
    expect(await cell.evaluate((td) => td.scrollWidth - td.clientWidth)).toBeLessThanOrEqual(0);
  });
}
