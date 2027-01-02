// The first-time guides (#5144): each page that shows its keys dims once, with a card by each place it explains.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

type Box = { x: number; y: number; width: number; height: number };
const meets = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const guide = (page: Page) => page.getByRole('dialog', { name: 'Guide for this page' });

const PAGES = [
  { name: 'Booth', cards: 3 },
  { name: 'Script', cards: 2 },
  { name: 'Editing', cards: 3 },
  { name: 'Proof', cards: 3 },
] as const;

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/?mockGuide=1&mockChapterLink=confirmed');
  await settlePage(page);
  await goToPage(page, name);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  for (const { name, cards } of PAGES)
    test(`${name} at ${size.width}: the cards stand in the window, apart, and Got it closes them for good`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page, name);
      // In a small window Proof's decision buttons are below it, and their card is left out.
      await expect(guide(page).locator('[data-guide-card]')).toHaveCount(name === 'Proof' && size.height < 700 ? cards - 1 : cards);
      // Once settled, every card is placed.
      await expect(guide(page).locator('[data-guide-card]').last()).toBeVisible();
      await page.waitForTimeout(500);
      const boxes = await Promise.all((await guide(page).locator('[data-guide-card]').all()).map(async (card) => (await card.boundingBox())!));
      boxes.forEach((box, i) => {
        expect(box.x >= 0 && box.y >= 0 && box.x + box.width <= size.width && box.y + box.height <= size.height, JSON.stringify(box)).toBe(true);
        for (const other of boxes.slice(i + 1)) expect(meets(box, other), JSON.stringify({ box, other })).toBe(false);
      });
      await guide(page).getByRole('button', { name: 'Got it' }).click();
      await expect(guide(page)).toHaveCount(0);
      // The Booth fills the window: Esc leaves it, for the Script, whose own guide is next.
      if (name === 'Booth') {
        await page.keyboard.press('Escape');
        await expect(guide(page)).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(guide(page)).toHaveCount(0);
      }
      await goToPage(page, 'Production');
      await goToPage(page, name);
      await page.waitForTimeout(700);
      await expect(guide(page)).toHaveCount(0);
    });

test('Booth: the take key closes the guide and starts the take', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Booth');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(guide(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Stop', exact: true })).toBeVisible();
});

test('Proof: Esc closes the guide, and the shortcuts sheet brings it back', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, 'Proof');
  await expect(guide(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(guide(page)).toHaveCount(0);
  await page.keyboard.press('Shift+Slash');
  await page.getByRole('button', { name: 'Show the guide for this page' }).click();
  await expect(guide(page)).toBeVisible();
});
