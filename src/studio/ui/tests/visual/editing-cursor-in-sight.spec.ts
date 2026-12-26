import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4757: after a move by key the word the cursor is on is wholly inside the script, and a click or a hand scroll moves nothing.

const script = (page: Page) => page.getByRole('textbox', { name: 'Script with what was heard' });
/** Whether the word the cursor is on (the end that moves, for a selection) is wholly inside the script. */
const inSight = (page: Page) =>
  script(page).evaluate((box) => {
    const word = document.getElementById(box.getAttribute('aria-activedescendant') ?? '');
    const at = word?.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    return !!at && at.top >= view.top && at.bottom <= view.bottom;
  });
const scrolled = (page: Page) => script(page).evaluate((box) => box.scrollTop);

/** Scrolls so the cursor's word sits at the very edge of the script, one key from leaving it. */
const toEdge = (page: Page, edge: 'top' | 'bottom') =>
  script(page).evaluate((box, side) => {
    const word = document.getElementById(box.getAttribute('aria-activedescendant') ?? '')!;
    box.scrollTop += word.getBoundingClientRect()[side] - box.getBoundingClientRect()[side];
  }, edge);

async function open(page: Page, where: number): Promise<void> {
  await page.goto('/?mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, 'Editing');
  const words = script(page).locator('[data-k][data-kind="w"]');
  await words.first().waitFor();
  const word = words.nth(Math.round(((await words.count()) - 1) * where));
  await word.scrollIntoViewIfNeeded();
  await word.click();
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${size.width}`, () => {
    test.use({ viewport: size });

    // From the middle, and from near the far end of the text in the arrow's own direction, with the word at the edge the arrow leaves by.
    for (const [key, ends] of Object.entries({ ArrowDown: [0.5, 0.9], ArrowRight: [0.5, 0.95], ArrowUp: [0.5, 0.1], ArrowLeft: [0.5, 0.05] })) {
      for (const where of ends) {
        test(`Editing keeps the cursor in sight on ${key} from ${where}`, async ({ page }) => {
          await open(page, where);
          await toEdge(page, key === 'ArrowDown' || key === 'ArrowRight' ? 'bottom' : 'top');
          for (let press = 0; press < 12; press += 1) {
            await page.keyboard.press(key);
            await expect.poll(() => inSight(page), { message: `press ${press + 1}` }).toBe(true);
          }
        });
      }
    }

    test('Editing keeps the cursor in sight as the flag keys step', async ({ page }) => {
      await open(page, 0);
      for (const key of ['BracketRight', 'BracketRight', 'BracketRight', 'BracketRight', 'BracketLeft', 'BracketLeft']) {
        await page.keyboard.press(key);
        await expect.poll(() => inSight(page), { message: key }).toBe(true);
      }
    });

    test('Editing brings the cursor back while the voice plays, once the narrator has scrolled away from it', async ({ page }) => {
      // A word with audio: the heading at the top has none. A wheel turn stops the script following the voice.
      await open(page, 0.05);
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: /^Pause/ }).first()).toBeVisible();
      await script(page).hover();
      await page.mouse.wheel(0, 1500);
      await expect.poll(() => inSight(page)).toBe(false);
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => inSight(page)).toBe(true);
    });

    test('Editing keeps up with a held arrow and a selection with Shift', async ({ page }) => {
      await open(page, 0.4);
      for (let press = 0; press < 150; press += 1) await page.keyboard.down('ArrowRight');
      await page.keyboard.up('ArrowRight');
      await expect.poll(() => inSight(page)).toBe(true);
      for (let press = 0; press < 8; press += 1) {
        await page.keyboard.press('Shift+ArrowDown');
        await expect.poll(() => inSight(page), { message: `press ${press + 1}` }).toBe(true);
      }
    });

    test('Editing brings the cursor back at the next key after a scroll by hand, and not before', async ({ page }) => {
      await open(page, 0.5);
      await script(page).hover();
      await page.mouse.wheel(0, 1500);
      await expect.poll(() => inSight(page)).toBe(false);
      const away = await scrolled(page);
      await page.waitForTimeout(500);
      expect(await scrolled(page)).toBe(away);
      await page.keyboard.press('ArrowRight');
      await expect.poll(() => inSight(page)).toBe(true);
    });

    test('Editing scrolls nothing for a click', async ({ page }) => {
      await open(page, 0.5);
      // A word at the very edge of the script, half a line from leaving it.
      await toEdge(page, 'bottom');
      const before = await scrolled(page);
      await page.locator(`#${(await script(page).getAttribute('aria-activedescendant'))!.replace(/[:.]/g, '\\$&')}`).click();
      await page.waitForTimeout(300);
      expect(await scrolled(page)).toBe(before);
    });
  });
}
