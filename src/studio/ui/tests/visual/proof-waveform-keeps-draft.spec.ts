// A press on a waveform pin asks before it drops a note being written, and moving the waveform never drops one (#4761).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const panel = (page: Page) => page.locator('aside[aria-label="Note"]');
const boxes = ['Add a note', 'Note with the decision'] as const;
const box = (page: Page, name: (typeof boxes)[number]) => panel(page).getByRole('textbox', { name });
const pins = (page: Page) => page.locator('[data-pin][aria-pressed="false"]');
const question = (page: Page) => page.getByRole('alertdialog');

async function proof(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
  await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
  await expect(panel(page)).toContainText('00:00:12.400');
}

const moves: Record<string, (page: Page) => Promise<void>> = {
  'by key': async (page) => {
    await page.getByRole('slider', { name: 'Window', exact: true }).focus();
    for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowRight');
  },
  // A press past the window, then a drag back onto the stretch from 0:20, which holds the 0:31.9 note and not the selected one: without the guard
  // that note would be selected on release. (At 960 the handles cover the window's own middle.)
  'by drag': async (page) => {
    // Typing may have scrolled the page: a bare mouse press does not scroll to its target.
    await page.locator('[data-overview]').scrollIntoViewIfNeeded();
    const track = (await page.locator('[data-overview]').boundingBox())!;
    const total = Number(await page.getByRole('slider', { name: 'Window end' }).getAttribute('aria-valuemax'));
    const y = track.y + track.height / 2;
    await page.mouse.move(track.x + track.width * 0.3, y);
    await page.mouse.down();
    await page.mouse.move(track.x + track.width * (50 / total), y, { steps: 6 });
    await page.mouse.up();
  },
};

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('a pin asks before it drops text in Add a note, and Keep editing keeps everything', async ({ page }) => {
      await proof(page);
      await box(page, 'Add a note').fill('half a thought');
      const window = await page.locator('[data-window-label]').innerText();
      await pins(page).first().click();
      await expect(question(page)).toBeVisible();
      await question(page)
        .getByRole('button', { name: /^Keep editing/ })
        .click();
      await expect(box(page, 'Add a note')).toHaveValue('half a thought');
      await expect(panel(page)).toContainText('00:00:12.400');
      expect(await page.locator('[data-window-label]').innerText()).toBe(window);
    });

    // The decision's note is kept with its finding (no question), and is there when the narrator comes back to it.
    test('a pin keeps the text in Note with the decision for its note', async ({ page }) => {
      await proof(page);
      await box(page, 'Note with the decision').fill('half a thought');
      await pins(page).first().click();
      await expect(panel(page)).not.toContainText('00:00:12.400');
      await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
      await expect(box(page, 'Note with the decision')).toHaveValue('half a thought');
    });

    for (const name of boxes) {
      for (const [how, move] of Object.entries(moves)) {
        test(`moving the waveform ${how} keeps text in ${name} and its note`, async ({ page }) => {
          await proof(page);
          await box(page, name).fill('half a thought');
          const window = await page.locator('[data-window-label]').innerText();
          await move(page);
          expect(await page.locator('[data-window-label]').innerText()).not.toBe(window);
          await expect(question(page)).toHaveCount(0);
          await expect(box(page, name)).toHaveValue('half a thought');
          await expect(panel(page)).toContainText('00:00:12.400');
        });
      }
    }

    test('with nothing typed a pin and a move select as before', async ({ page }) => {
      await proof(page);
      await pins(page).first().click();
      await expect(panel(page)).not.toContainText('00:00:12.400');
      await expect(question(page)).toHaveCount(0);
      await page.locator('tbody tr[aria-selected]', { hasText: '00:00:12.400' }).click();
      await moves['by key']!(page);
      await expect(panel(page)).not.toContainText('00:00:12.400');
    });
  });
}
