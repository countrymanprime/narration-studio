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

/** Whether the open flag card is wholly inside the script, and the cursor's word too wherever the two fit it together. */
const cardInSight = (page: Page) =>
  script(page).evaluate((box) => {
    const word = document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.getBoundingClientRect();
    const card = box.querySelector('[data-flagcard]')?.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    if (!word || !card) return { card: false, word: false };
    const inside = (r: DOMRect) => r.top >= view.top - 1 && r.bottom <= view.bottom + 1;
    const fit = Math.max(word.bottom, card.bottom) - Math.min(word.top, card.top) <= view.height;
    return { card: inside(card), word: !fit || inside(word) };
  });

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

    test('Editing shows the flag keys’ card whole, and the word with it when both fit', async ({ page }) => {
      await open(page, 0);
      await page.locator('[data-script] [data-k="p-2:4"]').click();
      for (const key of ['BracketRight', 'BracketRight', 'BracketRight', 'BracketLeft', 'BracketLeft']) {
        await page.keyboard.press(key);
        await expect.poll(() => cardInSight(page), { message: key }).toEqual({ card: true, word: true });
      }
      // From far away, the paragraphs between not yet drawn.
      await page.locator('[data-script] [data-k="p-9:5"]').click();
      await page.keyboard.press('BracketLeft');
      await expect.poll(() => cardInSight(page), { message: 'from far away' }).toEqual({ card: true, word: true });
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

    // The wheel stops the script following the voice; a key in the same breath, before the page has drawn that, must still bring the cursor back.
    test('Editing brings the cursor back at a key pressed in the same moment as the wheel that left it', async ({ page }) => {
      await open(page, 0.05);
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: /^Pause/ }).first()).toBeVisible();
      await script(page).evaluate((box) => {
        box.scrollTop += 1500;
        box.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 1500 }));
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', bubbles: true, cancelable: true }));
      });
      await expect.poll(() => inSight(page)).toBe(true);
    });

    test('Editing keeps up with a held arrow and a selection with Shift', async ({ page }) => {
      await open(page, 0.4);
      for (let press = 0; press < 150; press += 1) await page.keyboard.down('ArrowRight');
      await page.keyboard.up('ArrowRight');
      await expect.poll(() => inSight(page)).toBe(true);
      // Far enough that the selection's moving end leaves the first view.
      for (let press = 0; press < 40; press += 1) {
        await page.keyboard.press('Shift+ArrowRight');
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
      // The word half below the edge, clicked on the half that shows.
      await toEdge(page, 'bottom');
      await script(page).evaluate((box) => (box.scrollTop -= 12));
      const before = await scrolled(page);
      const at = (await page.locator(`[id="${await script(page).getAttribute('aria-activedescendant')}"]`).boundingBox())!;
      await page.mouse.click(at.x + at.width / 2, at.y + 4);
      await page.waitForTimeout(300);
      expect(await scrolled(page)).toBe(before);
    });
  });
}
