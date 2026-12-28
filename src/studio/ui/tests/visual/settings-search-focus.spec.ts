// Emptying the Settings search leaves the keyboard in the box, and only picking a category moves it to the heading (#4766).
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 960, height: 640 } });

const box = (page: Page) => page.getByRole('textbox', { name: 'Search settings' });

const ways: Record<string, (page: Page) => Promise<unknown>> = {
  Backspace: async (page) => {
    for (let n = 0; n < 5; n += 1) await page.keyboard.press('Backspace');
  },
  Escape: (page) => page.keyboard.press('Escape'),
  'the clear button': (page) => page.getByRole('button', { name: 'Clear search' }).press('Enter'),
  'Ctrl+Z': async (page) => {
    for (let n = 0; n < 5; n += 1) await page.keyboard.press('Control+z');
  },
};

for (const [way, empty] of Object.entries(ways))
  test(`emptied by ${way}, the next word lands in the box and Ctrl+Z takes back nothing in the app`, async ({ page }) => {
    await page.goto('/settings');
    await box(page).pressSequentially('theme');
    await empty(page);
    await expect(box(page)).toHaveValue('');
    await expect(box(page)).toBeFocused();
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-toast-text]')).toHaveCount(0);
    await expect(box(page)).toBeFocused();
    // The key is the box's own: it may bring typing back, which the next word replaces.
    await page.keyboard.press('Control+a');
    await page.keyboard.type('pace');
    await expect(box(page)).toHaveValue('pace');
  });

test('emptied through the unsaved-changes question, Ctrl+Z still takes back nothing in the app', async ({ page }) => {
  await page.goto('/settings');
  await box(page).fill('merriam');
  await page.locator('#settings-pane').locator('input[type=password], input[type=text]').first().fill('abc123');
  await box(page).click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.getByRole('button', { name: /discard/i }).click();
  await expect(box(page)).toHaveValue('');
  await expect(box(page)).toBeFocused();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-toast-text]')).toHaveCount(0);
});

test('going back to All keeps the keyboard on that button, and picking a category puts it on the heading', async ({ page }) => {
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Changed', exact: true }).click();
  const all = page.getByRole('button', { name: 'All', exact: true });
  await all.click();
  await expect(all).toBeFocused();
  await box(page).pressSequentially('theme');
  await page
    .getByRole('navigation', { name: /categor/i })
    .getByRole('button')
    .first()
    .press('Enter');
  await expect(page.locator('#settings-heading')).toBeFocused();
});
