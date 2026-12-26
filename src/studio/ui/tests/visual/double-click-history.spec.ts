import { expect, test, type Page } from '@playwright/test';
import { openProduction } from './drivers/shared';

// #3799, #4313: the second click of a double click lands on the button before the new page has drawn, and pushed the same address again, so Back needed two presses.
// Every kind of button and link on Production is double-clicked (one of each kind: the same classes are the same component), and no press adds more than one history entry.

const open = (page: Page) => openProduction(page, '?mockProduction=on-pace');
const targets = (page: Page) => page.getByRole('main').locator('button:visible:not([aria-disabled="true"]):not(:disabled), a[href]:visible');
const historyIndex = (page: Page) => page.evaluate(() => (window.history.state as { idx?: number } | null)?.idx ?? 0);

test('a double click on a button that changes page adds one history entry', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const kinds = await targets(page).evaluateAll((els) => {
    const seen = new Set<string>();
    return els.flatMap((el, at) => {
      const kind = `${el.tagName} ${el.className} ${(el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/[\d:.]+.*$/, '')}`;
      if (seen.has(kind)) return [];
      seen.add(kind);
      return [{ at, name: (el.getAttribute('aria-label') ?? el.textContent ?? '').slice(0, 60) }];
    });
  });
  let moved = 0;
  const twice: string[] = [];
  for (const { at, name } of kinds) {
    await open(page);
    const before = await historyIndex(page);
    await targets(page).nth(at).dblclick();
    // The entry is pushed in the click itself: two frames are enough for anything it starts.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const added = (await historyIndex(page)) - before;
    if (added > 0) moved++;
    if (added > 1) twice.push(`${name}: ${added}`);
  }
  expect(moved, 'the sweep reaches the buttons that change page').toBeGreaterThan(4);
  expect(twice).toEqual([]);
});
