// The voice prompt of a Voice folders chapter with no folder to make tracks in opens the link dialog; focus lands in the dialog, not behind it on the page
// or back on the prompt's button, and the dialog is titled for what the link is (#4228).
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

test('Link or create a folder opens a dialog that has the focus, titled for the missing folder', async ({ page }) => {
  await page.goto('/booth?mockVoiceFolders=1&mockChapterLink=missing');
  await settlePage(page);
  const trigger = page.getByRole('button', { name: /No voice tracks/ });
  await expect(trigger).toBeVisible();
  // A click into the reading leaves focus on the page, as it is while reading: that is where the prompt would send focus back to.
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('NumpadDecimal');
  // The keyboard path: Tab to the button the prompt offers, Shift+Enter (plain Enter is the take key in the Booth, owner rule #4175; Shift+Enter presses the focused control).
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Link or create a folder' })).toBeFocused();
  await page.keyboard.press('Shift+Enter');
  const dialog = page.getByRole('dialog', { name: /is not in the project|is not linked to a folder/ });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/is not in the project/);
  // The prompt hands focus back to its button as it leaves, a moment after the dialog opens: focus is judged once that is over.
  await page.waitForTimeout(1_000);
  expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  // Escape closes the dialog and the page has the focus: the narrator never clicked or tabbed to the voice control (#4339).
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
});

test('Escape pressed right after Link or create a folder cancels it: the dialog does not open', async ({ page }) => {
  await page.goto('/booth?mockVoiceFolders=1&mockChapterLink=missing');
  await settlePage(page);
  await page.keyboard.press('NumpadDecimal');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1_000);
  await expect(page.getByRole('dialog', { name: /is not in the project|is not linked to a folder/ })).toHaveCount(0);
});

test('Escape while the dialog is about to open cancels it and leaves the Booth where it is', async ({ page }) => {
  await page.goto('/booth?mockVoiceFolders=1&mockChapterLink=missing');
  await settlePage(page);
  await page.keyboard.press('NumpadDecimal');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Enter');
  // The prompt has left by now and the dialog is not open yet.
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(800);
  await expect(page.getByRole('dialog', { name: /is not in the project|is not linked to a folder/ })).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/booth');
});
