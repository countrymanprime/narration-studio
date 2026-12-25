// The Script by keyboard (#4537): Look up puts the keyboard on what it shows, Tab never moves the reading place, and a drawer over the text keeps Tab.
import { expect, test, type Page } from '@playwright/test';

const reader = (page: Page) => page.getByRole('region', { name: /^Script reader/ });
const rail = (page: Page) => page.locator('[data-panel="rail"]');
const heading = (page: Page) => rail(page).locator('[data-rail-heading]');

async function open(page: Page): Promise<void> {
  await page.goto('/script');
  await expect(page.locator('[data-para="p-10"]')).toBeAttached({ timeout: 15_000 });
}

/** Selects words of a line in view and presses the toolbar's Look up with the keyboard. */
async function lookUp(page: Page, from: number, to: number): Promise<string> {
  const words = await page.locator('p[data-pid="p-10"]').evaluate(
    (paragraph, [start, end]) => {
      paragraph.scrollIntoView({ block: 'start' });
      const range = document.createRange();
      range.setStart(paragraph.firstChild!, start);
      range.setEnd(paragraph.firstChild!, end);
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
      paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return range.toString();
    },
    [from, to] as const,
  );
  await page.getByRole('button', { name: 'Look up in the dictionary or the Story Bible' }).focus();
  await page.keyboard.press('Enter');
  return words;
}

const scrollTop = (page: Page) => reader(page).evaluate((element) => element.scrollTop);

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  const drawer = size.width <= 1280;
  test.describe(`at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('Look up puts the keyboard on the heading of what it shows, and Escape goes back to the same words', async ({ page }) => {
      await open(page);
      const words = await lookUp(page, 0, 3);
      await expect(heading(page)).toBeFocused();
      await expect(heading(page)).toBeInViewport();
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-para="p-10"]')).toBeFocused();
      expect(await page.evaluate(() => getSelection()!.toString())).toBe(words);
    });

    test('a second Look up with the panel already open moves to the new word', async ({ page }) => {
      await open(page);
      await lookUp(page, 0, 3);
      await expect(heading(page)).toBeFocused();
      const first = await heading(page).innerText();
      await page.keyboard.press('Escape');
      await lookUp(page, 4, 9);
      await expect(heading(page)).toBeFocused();
      expect(await heading(page).innerText()).not.toBe(first);
    });

    test('Tab into the text does not move the reading place', async ({ page }) => {
      await open(page);
      await reader(page).focus();
      await page.keyboard.press('PageDown');
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(400);
      const before = await scrollTop(page);
      expect(before).toBeGreaterThan(0);
      await page.keyboard.press('Tab');
      const focused = page.locator(':focus');
      await expect(focused).toBeInViewport();
      // No further than it takes to show the control: it was on screen, or just below.
      expect((await scrollTop(page)) - before).toBeGreaterThanOrEqual(0);
      expect((await scrollTop(page)) - before).toBeLessThan(size.height);
    });

    test('Shift+Tab from the side panel back into the text does not jump to the end of the book', async ({ page }) => {
      await open(page);
      await reader(page).focus();
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(400);
      const before = await scrollTop(page);
      await page.evaluate(() => {
        const after = document.createElement('button');
        after.id = 'after-reader';
        document.querySelector('[data-script-columns] > :nth-child(3), #reader')!.parentElement!.after(after);
        after.focus();
      });
      await page.keyboard.press('Shift+Tab');
      expect(Math.abs((await scrollTop(page)) - before)).toBeLessThan(size.height);
    });

    test(
      drawer ? 'Tab goes round inside the open drawer, and Escape closes it to its opener' : 'Tab passes through the side panel beside the text',
      async ({ page }) => {
        await open(page);
        if (!drawer) {
          await rail(page).getByRole('tab', { selected: true }).focus();
          for (let i = 0; i < 40 && (await rail(page).locator(':focus').count()); i++) await page.keyboard.press('Tab');
          await expect(rail(page).locator(':focus')).toHaveCount(0);
          return;
        }
        const opener = page.getByRole('button', { name: 'Words, Story Bible and marks', exact: true });
        await opener.focus();
        await page.keyboard.press('Enter');
        await expect(rail(page).locator(':focus')).toHaveCount(1);
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press('Tab');
          await expect(rail(page).locator(':focus'), `Tab ${i + 1} left the drawer`).toHaveCount(1);
        }
        for (let i = 0; i < 25; i++) {
          await page.keyboard.press('Shift+Tab');
          await expect(rail(page).locator(':focus'), `Shift+Tab ${i + 1} left the drawer`).toHaveCount(1);
        }
        await page.keyboard.press('Escape');
        await expect(opener).toBeFocused();
      },
    );
  });
}
