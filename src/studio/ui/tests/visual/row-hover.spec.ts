// The row being worked on keeps its colour under the pointer (#4910).
import { expect, test, type Locator } from '@playwright/test';
import { settlePage } from './helpers/settle';

/** The colour drawn over the row's first cell: the cell's own fill where it has one, else the row's. */
const drawn = (row: Locator) =>
  row.evaluate((tr) => {
    const cell = getComputedStyle(tr.querySelector('td')!).backgroundColor;
    return cell === 'rgba(0, 0, 0, 0)' ? getComputedStyle(tr).backgroundColor : cell;
  });

for (const scheme of ['light', 'dark'] as const) {
  for (const path of ['/proof?chapter=chapter-1', '/master', '/story-bible']) {
    test(`${path}: the current row's colour is the same with the pointer on it (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await settlePage(page);
      await page.locator('tr[data-row]').first().click();
      const row = page.locator('tr[data-row][aria-current], tr[data-row][aria-selected="true"]').first();
      await row.hover();
      const under = await drawn(row);
      await page.mouse.move(1430, 890);
      await expect.poll(() => drawn(row)).toBe(under);
    });
  }
}
