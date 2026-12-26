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

// #4750: a double click must leave nothing ahead. A Forward offered then moved nowhere, and the browser's next Back passed for the app's own, so a take was left with no question.
test('after Back twice and a double click, Forward is off and a browser Back during a take still asks', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const rail = page.getByRole('navigation').first();
  for (const name of [/^Script/i, /^Pickups/i]) {
    await rail.getByText(name).first().click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  for (const name of [/^Script/i, /^Production/i]) {
    // A second press within half a second does nothing (#4771).
    await page.waitForTimeout(600);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Open Booth' }).first().dblclick();
  const record = page.getByRole('button', { name: /^Record$/ });
  await expect(record).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('Forward');
  await expect(page.getByRole('option', { name: /Forward/ }).first()).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+ArrowRight');
  await record.click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await page.evaluate(() => window.history.back());
  await expect(page.getByRole('alertdialog')).toBeVisible();
});
