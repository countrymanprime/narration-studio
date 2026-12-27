// #3739: the colour swatches and what they cover. A press on the backdrop of a dialog closes only the swatches, as Escape does, and after a pick the
// hint of a control the swatches covered does not open over the box just changed until the pointer moves.
import { expect, test, type Page } from '@playwright/test';
import { scriptDrivers } from './drivers/script';
import { settingsDrivers } from './drivers/settings';
import { settlePage } from './helpers/settle';

const POPUP = '[data-popover-popup]';

async function open(page: Page, driver: (page: Page) => Promise<void>): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await driver(page);
}

test('a press on the backdrop with the swatches open closes the swatches and keeps the dialog', async ({ page }) => {
  await open(page, scriptDrivers['define-marks-colour']!);
  const dialog = page.getByRole('dialog', { name: 'Define how you mark up' });
  // Past the moment in which a dialog reads a press as the second click of the double click that opened it.
  await page.waitForTimeout(600);
  await page.mouse.click(5, 895);
  await expect(page.locator(POPUP)).toHaveCount(0);
  await expect(dialog).toBeVisible();
  // With nothing over it, the next press on the backdrop closes the dialog as before.
  await page.waitForTimeout(600);
  await page.mouse.click(5, 895);
  await expect(dialog).toHaveCount(0);
});

test('after a pick and Escape with the pointer at rest, no hint covers the box that was changed', async ({ page }) => {
  // Where the pointer last was, to move it by a pixel from there.
  await page.addInitScript(() => document.addEventListener('pointermove', (e) => Object.assign(window, { __pointer: { x: e.clientX, y: e.clientY } }), true));
  await open(page, settingsDrivers['project-type-colour']!);
  const box = page.getByRole('button', { name: /^Colour for Place: / });
  await page.locator(`${POPUP} [role="radio"]`).nth(3).click();
  await page.keyboard.press('Escape');
  await expect(page.locator(POPUP)).toHaveCount(0);
  await page.waitForTimeout(1500);
  const changed = (await box.boundingBox())!;
  const covering = await page.locator('[data-hint-popup]').evaluateAll(
    (hints, b) =>
      hints.filter((hint) => {
        const h = hint.getBoundingClientRect();
        return h.left < b.x + b.width && h.right > b.x && h.top < b.y + b.height && h.bottom > b.y;
      }).length,
    changed,
  );
  expect(covering).toBe(0);
  // And the hint is only held, not gone: a move of the pointer brings it.
  const at = await page.evaluate(() => (window as unknown as { __pointer: { x: number; y: number } }).__pointer);
  await page.mouse.move(at.x + 1, at.y);
  await expect(page.locator('[data-hint-popup]').filter({ hasText: 'speaker' })).toBeVisible();
});
