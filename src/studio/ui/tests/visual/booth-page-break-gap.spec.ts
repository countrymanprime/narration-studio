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

// #4797: the menu is on screen a moment before it takes the focus. The flag's hint closes as the menu opens, so the Escape in that moment is the menu's.
test('Escape closes a flag’s menu opened by key, even before the menu has taken the focus', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: /^Read to page \d+$/ }).press('Enter');
  await page.getByRole('button', { name: /^Read to here/ }).focus();
  await expect(page.getByRole('tooltip')).toBeVisible();
  // Hold the menu's focus back, so the flag still has it.
  await page.evaluate(() => {
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, options?: FocusOptions) {
      if (this.getAttribute('role') !== 'menu') focus.call(this, options);
    };
  });
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Clear stopping place' })).toBeVisible();
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  // The case under test: the flag still has the keyboard (the open menu hides it from the accessibility tree).
  await expect(page.getByRole('button', { name: /^Read to here/, includeHidden: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  // The keyboard goes to the page, as on any close of a Booth menu: left on the flag, the next Enter would press it instead of starting the take (#4802).
  await expect(page.getByRole('main')).toBeFocused();
});

// #3299: what a right click offers on a word and on a page's label has a keyboard route, with no new tab stop.
test('Shift+F10 opens the menu of the word you are on, with Read to here and Read to the next page', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await page.keyboard.press('ArrowRight');
  // With focus on a speaker's label, which has no menu of its own, it is still the word's menu.
  await page.locator('[data-speaker-chip]').first().focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem').nth(0)).toHaveText('Bookmark here');
  await expect(page.getByRole('menuitem').nth(1)).toHaveText('Read to here');
  await page.getByRole('menuitem', { name: /^Read to page \d+$/ }).press('Enter');
  await expect(page.getByRole('button', { name: /^Read to here/ })).toBeAttached();
  await expect(page.locator('[data-page-break][tabindex]')).toHaveCount(0);
  // A flag with the focus keeps its own menu.
  await page.getByRole('button', { name: /^Read to here/ }).focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Clear stopping place' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  // With the view scrolled away from the word, the text goes back to it before the menu opens.
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, -3000);
  await expect(page.locator('[data-booth-text] [data-current]')).not.toBeInViewport();
  await page.keyboard.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'Read to here' })).toBeVisible();
  await expect(page.locator('[data-booth-text] [data-current]')).toBeInViewport();
  await page.keyboard.press('Escape');
  // The mouse menu on a word stays as it was.
  await page.locator('[data-booth-text] [data-current]').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Read to here' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /^Read to page/ })).toHaveCount(0);
});
