// #4852: where the keyboard is around the side drawers of Editing, Script and the navigation: given back to the button that opened them, kept inside
// while they lie over the text, and never left on nothing.
import { expect, test, type Page } from '@playwright/test';
import { editingDrivers } from './drivers/editing';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.setTimeout(60_000);
const RAIL = 'Words, Story Bible and marks';

/** Where the keyboard is: in the element matched, or a word for where else. */
const focusIn = (page: Page, selector: string) =>
  page.evaluate((wanted) => {
    const at = document.activeElement;
    if (!at || at === document.body) return 'nothing';
    return at.closest(wanted) ? 'inside' : `outside: ${at.tagName} ${at.getAttribute('aria-label') ?? at.textContent?.slice(0, 30)}`;
  }, selector);

async function openDrawer(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await editingDrivers['drawer-cleanup']!(page);
  await expect(page.locator('[data-drawer-slot]')).toBeVisible();
}

for (const width of [1440, 1100]) {
  for (const by of ['its X', 'the dimmed text'] as const) {
    if (by === 'the dimmed text' && width === 1440) continue;
    test(`closing Editing's drawer with ${by} gives the keyboard to its button, at ${width}`, async ({ page }) => {
      await openDrawer(page, width);
      if (by === 'its X')
        await page
          .locator('[data-drawer-slot]')
          .getByRole('button', { name: /^Close/ })
          .click();
      // Beside the drawer, on the text it dims.
      else await page.locator('[data-scrim]').click({ position: { x: 20, y: 200 } });
      await expect(page.locator('[data-drawer-slot]')).toHaveCount(0);
      await expect(page.locator('#drawertoggle')).toBeFocused();
    });
  }
}

test('over the text, Editing’s drawer takes the keyboard and keeps Tab inside, also after a press on an empty place', async ({ page }) => {
  await openDrawer(page, 1100);
  await expect.poll(() => focusIn(page, '[data-drawer-slot]')).toBe('inside');
  for (let i = 0; i < 25; i += 1) {
    await page.keyboard.press('Tab');
    expect(await focusIn(page, '[data-drawer-slot]')).toBe('inside');
  }
  await page.locator('[data-drawer-slot]').click({ position: { x: 4, y: 300 } });
  // The press leaves the keyboard on the drawer itself, not on nothing.
  await expect.poll(() => focusIn(page, '[data-drawer-slot]')).toBe('inside');
  for (const key of ['Tab', 'Shift+Tab']) {
    await page.locator('[data-drawer-slot]').click({ position: { x: 4, y: 300 } });
    await page.keyboard.press(key);
    expect(await focusIn(page, '[data-drawer-slot]')).toBe('inside');
  }
});

test('beside the text, Tab leaves Editing’s drawer as before', async ({ page }) => {
  await openDrawer(page, 1440);
  const seen: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    await page.keyboard.press('Tab');
    seen.push(await focusIn(page, '[data-drawer-slot]'));
  }
  expect(seen.some((where) => where.startsWith('outside'))).toBe(true);
});

/** Over the text, the drawer opened with a key from the script gives the keyboard back to the script, so Space stays Play. */
async function scriptAt1100(page: Page): Promise<void> {
  await openDrawer(page, 1100);
  await page
    .locator('[data-drawer-slot]')
    .getByRole('button', { name: /^Close/ })
    .click();
  await page.locator('[data-script]').focus();
}

for (const key of ['s', 'Control+Shift+C']) {
  for (const by of ['Escape', 'its X', 'the dimmed text'] as const) {
    test(`opened with ${key} from the script, closing with ${by} gives the keyboard back to the script`, async ({ page }) => {
      await scriptAt1100(page);
      await page.keyboard.press(key);
      await expect.poll(() => focusIn(page, '[data-drawer-slot]')).toBe('inside');
      if (by === 'Escape') await page.keyboard.press('Escape');
      else if (by === 'its X')
        await page
          .locator('[data-drawer-slot]')
          .getByRole('button', { name: /^Close/ })
          .click();
      else await page.locator('[data-scrim]').click({ position: { x: 20, y: 200 } });
      await expect(page.locator('[data-drawer-slot]')).toHaveCount(0);
      await expect(page.locator('[data-script]')).toBeFocused();
    });
  }
}

test('S, then S again from inside the drawer, closes the timeline', async ({ page }) => {
  await scriptAt1100(page);
  await page.keyboard.press('s');
  await expect.poll(() => focusIn(page, '[data-drawer-slot]')).toBe('inside');
  await page.keyboard.press('s');
  await expect(page.locator('[data-drawer-slot]')).toHaveCount(0);
  await expect(page.locator('[data-script]')).toBeFocused();
});

test('widening the window with Editing’s drawer open moves no focus', async ({ page }) => {
  await openDrawer(page, 1100);
  await expect.poll(() => focusIn(page, '[data-drawer-slot]')).toBe('inside');
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.waitForTimeout(400);
  expect(await focusIn(page, '[data-drawer-slot]')).toBe('inside');
});

for (const name of ['chapters', 'rail'] as const) {
  test(`after a press on an empty place in the Script's ${name} drawer, Tab goes to a control in it`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Script');
    await page
      .getByRole('button', { name: name === 'chapters' ? 'Chapters' : RAIL, exact: true })
      .first()
      .click();
    const panel = page.locator(`[data-panel="${name}"]`);
    await expect.poll(() => focusIn(page, `[data-panel="${name}"]`)).toBe('inside');
    await panel.click({ position: { x: 3, y: 3 } });
    await page.keyboard.press('Tab');
    expect(await focusIn(page, `[data-panel="${name}"]`)).toBe('inside');
  });
}

test('the navigation drawer closed by widening the window leaves the keyboard on the page', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 800 });
  await page.goto('/');
  await settlePage(page);
  await page
    .getByRole('button', { name: /navigation/i })
    .first()
    .click();
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible();
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
});
