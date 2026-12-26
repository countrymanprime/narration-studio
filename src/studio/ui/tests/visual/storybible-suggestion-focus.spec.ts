// The keyboard stays with a suggestion when its edit box closes on Escape, and goes to it when Undo brings it back (#4620).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

async function openSuggestions(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('row').filter({ hasText: 'White Rabbit' }).first().click();
  await page.locator('[data-suggested]').waitFor();
}

test('Escape in an unchanged suggestion box gives focus back to its Edit', async ({ page }) => {
  await openSuggestions(page);
  const edit = page.locator('[data-sug-edit]').first();
  await edit.click();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
});

test('discarding a changed suggestion edit on Escape gives focus back to its Edit', async ({ page }) => {
  await openSuggestions(page);
  const edit = page.locator('[data-sug-edit]').first();
  await edit.click();
  await page.keyboard.type(' x');
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard', exact: true }).click();
  await expect(edit).toBeFocused();
});

for (const [how, press] of [
  ['a click', 'click'],
  ['a double click', 'dblclick'],
] as const) {
  test(`Undo of a reject, by ${how}, gives focus to the Edit of the suggestion that came back`, async ({ page }) => {
    await openSuggestions(page);
    const last = page.locator('[data-sug]').last();
    const id = await last.getAttribute('data-sug');
    await last.locator('[data-sug-reject]').click();
    await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(0);
    await page.locator('[data-toast-stack]').getByRole('button', { name: 'Undo' }).last()[press]();
    await expect(page.locator(`[data-sug="${id}"] [data-sug-edit]`)).toBeFocused();
  });
}

test('two quick Enters on Undo bring the suggestion back and decide nothing', async ({ page }) => {
  await openSuggestions(page);
  const last = page.locator('[data-sug]').last();
  const id = await last.getAttribute('data-sug');
  await last.locator('[data-sug-reject]').click();
  const undo = page.locator('[data-toast-stack]').getByRole('button', { name: 'Undo' }).last();
  await undo.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(1);
});

test('Undo by Ctrl+Z gives focus to the Edit of the suggestion that came back', async ({ page }) => {
  await openSuggestions(page);
  const last = page.locator('[data-sug]').last();
  const id = await last.getAttribute('data-sug');
  await last.locator('[data-sug-reject]').click();
  await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(page.locator(`[data-sug="${id}"] [data-sug-edit]`)).toBeFocused();
});
