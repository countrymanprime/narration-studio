import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #5046, #5053: a press refused because REAPER is off opens the not-connected dialog itself, with Start REAPER, in place of a message, and
// closing it puts the keyboard back where it was.

const script = (page: Page) => page.getByRole('textbox', { name: 'Script with what was heard' });

/** Editing with REAPER answering, then gone quiet, and the dialog that opened by itself closed. */
async function openThenQuiet(page: Page, { clickAWord = true } = {}): Promise<void> {
  await page.goto('/?mockChapterLink=confirmed&mockDaw=live');
  await settlePage(page);
  await page.evaluate(() => {
    window.__NARRATION_MOCK_DAW__!.linkedOpenProject();
    window.__NARRATION_MOCK_DAW__!.connect();
  });
  await goToPage(page, 'Editing');
  const words = script(page).locator('[data-k][data-kind="w"]');
  await words.nth(20).waitFor();
  if (clickAWord) await words.nth(20).click();
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__!.quiet());
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1280, height: 800 },
]) {
  test.describe(`${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    test('Delete with REAPER off opens the dialog, with no message, and gives the keyboard back', async ({ page }, info) => {
      await openThenQuiet(page);
      await script(page).focus();
      await page.keyboard.press('Delete');
      const dialog = page.getByRole('dialog');
      await expect(dialog.getByRole('button', { name: 'Start REAPER' })).toBeVisible();
      await expect(dialog).toContainText('REAPER is not running or not connected. Start it here; the app connects by itself.');
      // One press, one dialog: neither the refusal nor the state's own message stands beside it.
      await expect(page.locator('[data-toast-region]').getByText(/REAPER is not answering|REAPER is not connected/)).toHaveCount(0);
      await page.screenshot({ path: info.outputPath('press-dialog.png') });
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(script(page)).toBeFocused();
    });
  });
}

for (const [what, key] of [
  ['Space', 'Space'],
  ['Hide the other takes', 'h'],
] as const) {
  test(`${what} with REAPER off opens the dialog at once, with no question first`, async ({ page }) => {
    await openThenQuiet(page);
    await script(page).focus();
    await page.keyboard.press(key);
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Start REAPER' })).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(script(page)).toBeFocused();
  });
}

test('a press from nowhere leaves the keyboard on nothing, so the next Space does what it did', async ({ page }) => {
  await openThenQuiet(page, { clickAWord: false });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  const dialog = page.getByRole('dialog');
  const start = dialog.getByRole('button', { name: 'Start REAPER' });
  await page.keyboard.press('Space');
  await expect(start).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  // The script or nothing, never the header's engine chip. The dialog hands the keyboard back a tick after it has gone, so that is waited out.
  await page.waitForTimeout(500);
  await expect
    .poll(() => page.evaluate(() => document.activeElement === document.body || document.activeElement?.getAttribute('role') === 'textbox'))
    .toBe(true);
  await page.keyboard.press('Space');
  await expect(start).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Audio engine' })).toHaveCount(0);
});
