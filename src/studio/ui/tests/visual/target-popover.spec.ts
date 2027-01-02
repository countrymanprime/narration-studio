import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #3946: the Finished-hour target closes and stays closed, and a popover the pointer opened leaves the keyboard alone. With motion on: the
// hand-back of focus comes after the exit animation, which jsdom does not have.
const icon = (page: Page) => page.getByRole('button', { name: 'Finished-hour target' });
const popup = (page: Page) => page.getByRole('dialog', { name: 'Finished-hour target' });
/** Longer than the popup's exit and the hover's leave delay together. */
const SETTLED_MS = 700;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
});

test('opened by a press, Escape closes it and it stays closed, the keyboard on the icon', async ({ page }) => {
  await icon(page).click();
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  await expect(icon(page)).toBeFocused();
});

test('opened by Tab, Escape closes it and it stays closed', async ({ page }) => {
  await icon(page).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  await expect(icon(page)).toBeFocused();
});

test('opened by hover, it takes no keyboard, and closes when the pointer leaves', async ({ page }) => {
  await icon(page).hover();
  await expect(popup(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Standard' })).not.toBeFocused();
  await page.mouse.move(5, 400);
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('opened by hover, Escape closes it and leaves the keyboard where it was', async ({ page }) => {
  await icon(page).hover();
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
});

test('a drag passing over the icon opens nothing', async ({ page }) => {
  const box = (await icon(page).boundingBox())!;
  await page.mouse.move(box.x - 60, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  await page.mouse.up();
});

test('opened by hover, a press inside makes it stay, and closing it gives the keyboard back to the icon', async ({ page }) => {
  await icon(page).hover();
  await page.getByRole('button', { name: 'Standard' }).click();
  await page.mouse.move(5, 400);
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(SETTLED_MS);
  await expect(popup(page)).toHaveCount(0);
  await expect(icon(page)).toBeFocused();
});

// Item 5 of #3946: the window made smaller under an open popover.
test('stays inside the window when the window shrinks under it', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 500 });
  await icon(page).click();
  await expect(popup(page)).toBeVisible();
  await page.setViewportSize({ width: 320, height: 240 });
  await page.waitForTimeout(SETTLED_MS);
  const box = (await popup(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);
  expect(box.y + box.height).toBeLessThanOrEqual(240);
});
