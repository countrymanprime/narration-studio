// The keyboard after a Settings action: a button whose work is out stays on the keyboard, and one that replaces itself hands it on (#4864).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { openAdvanced, openSettings } from './drivers/shared';

test.use({ viewport: { width: 960, height: 400 } });
test.setTimeout(60_000);

async function openPane(page: Page, pane: string): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, pane);
  await openAdvanced(page);
}

test('a refused Duplicate keeps the keyboard on the button, and Enter asks again', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__DUPLICATES__ = 0;
    w.__NARRATION_MOCK_OVERRIDES__ = {
      deliveryDuplicateProfile: () => {
        w.__DUPLICATES__ = Number(w.__DUPLICATES__) + 1;
        return new Promise((_, reject) => setTimeout(() => reject(new Error('The profiles file is read-only.')), 300));
      },
    };
  });
  await openPane(page, 'Delivery');
  const duplicate = page.getByRole('button', { name: /^Duplicate ACX/ });
  await duplicate.focus();
  for (const press of [1, 2]) {
    await page.keyboard.press('Enter');
    await expect(duplicate).toHaveAttribute('aria-busy', 'true');
    await expect(duplicate).toBeFocused();
    await expect(duplicate).not.toHaveAttribute('aria-busy');
    await expect(duplicate).toBeFocused();
    expect(await page.evaluate(() => (window as unknown as Record<string, number>).__DUPLICATES__)).toBe(press);
  }
});

test('a saved dictionary key leaves the keyboard on Test key, and Remove key on the key box', async ({ page }) => {
  await openPane(page, 'Voice & pronunciation');
  const box = page.getByRole('textbox', { name: 'Merriam-Webster key' });
  await box.fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
  await page.getByRole('button', { name: 'Save key' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Test key' })).toBeFocused();
  await page.getByRole('button', { name: 'Remove key' }).focus();
  await page.keyboard.press('Enter');
  await expect(box).toBeFocused();
});
