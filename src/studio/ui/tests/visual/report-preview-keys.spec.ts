// #4937: the status report's preview is a sandboxed page, so a key pressed in it never reaches the app. A click there leaves the keyboard with the
// dialog, so Escape still closes it; Tab still goes into the preview, and out of it to the dialog's buttons.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickVisible } from './drivers/shared';

async function openReport(page: Page) {
  await page.goto('/?mockProduction=on-pace');
  await settlePage(page);
  await clickVisible(page, 'button', 'Export status report');
  const dialog = page.getByRole('dialog', { name: 'Export status report' });
  const frame = dialog.locator('iframe[title="Preview of the report"]');
  await frame.waitFor();
  return { dialog, frame };
}

const scrolled = (frame: Locator) =>
  frame
    .contentFrame()
    .locator('body')
    .evaluate(() => window.scrollY);

/** The mock's report is short, so it is made taller than its box before the arrow key is pressed. */
async function arrowsScroll(page: Page, frame: Locator) {
  await frame
    .contentFrame()
    .locator('body')
    .evaluate((body) => (body.style.minHeight = '300vh'));
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => scrolled(frame)).toBeGreaterThan(0);
}

for (const viewport of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('Escape closes the dialog after a click in the preview', async ({ page }) => {
      const { dialog, frame } = await openReport(page);
      await frame.click();
      await expect(dialog.getByRole('group', { name: 'Preview of the report' })).toBeFocused();
      // The wheel still scrolls it.
      await frame
        .contentFrame()
        .locator('body')
        .evaluate((body) => (body.style.minHeight = '300vh'));
      // Turned again until the taller page has been laid out in the frame's own process.
      await expect(async () => {
        await page.mouse.wheel(0, 200);
        expect(await scrolled(frame)).toBeGreaterThan(0);
      }).toPass();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    });

    test('Tab goes into the preview and out to the buttons, and from a clicked preview on past it', async ({ page }) => {
      const { dialog, frame } = await openReport(page);
      const cancel = dialog.getByRole('button', { name: 'Cancel' });
      const preview = dialog.getByRole('group', { name: 'Preview of the report' });
      // Into the preview, which keeps the keyboard so the arrow keys scroll it.
      await dialog.getByRole('button', { name: 'HTML' }).focus();
      await page.keyboard.press('Tab');
      await expect(frame).toBeFocused();
      // The preview says it has the keyboard.
      await expect(preview).toHaveCSS('outline-style', 'solid');
      await arrowsScroll(page, frame);
      await page.keyboard.press('Tab');
      await expect(cancel).toBeFocused();
      await expect(preview).toHaveCSS('outline-style', 'none');
      // And back into it from the buttons.
      await page.keyboard.press('Shift+Tab');
      await expect(frame).toBeFocused();
      await page.waitForTimeout(200);
      await expect(frame).toBeFocused();
      await page.keyboard.press('Shift+Tab');

      // Longer than a Tab takes to land: a click this soon after the key is not a narrator's.
      await page.waitForTimeout(600);
      await frame.click();
      await expect(dialog.getByRole('group', { name: 'Preview of the report' })).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(cancel).toBeFocused();
      // The preview is a Tab stop again afterwards.
      await page.keyboard.press('Shift+Tab');
      await expect(frame).toBeFocused();
    });
  });
}
