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

test('at 960 with every suggestion rejected, Undo brings the returned one into view', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 640 });
  await openSuggestions(page);
  const last = page.locator('[data-sug]').last();
  const id = await last.getAttribute('data-sug');
  for (let left = await page.locator('[data-sug]').count(); left > 0; left--) {
    await page.locator('[data-sug-reject]').last().click();
    await expect(page.locator('[data-sug]')).toHaveCount(left - 1);
  }
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  const edit = page.locator(`[data-sug="${id}"] [data-sug-edit]`);
  await expect(edit).toBeInViewport();
});

test('Undo in the History panel leaves the keyboard in the panel', async ({ page }) => {
  await openSuggestions(page);
  const last = page.locator('[data-sug]').last();
  const id = await last.getAttribute('data-sug');
  await last.locator('[data-sug-reject]').click();
  await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(0);
  await page.keyboard.press('Control+Shift+H');
  const panel = page.getByRole('dialog', { name: /history/i });
  await panel.getByRole('button', { name: /^Undo/ }).first().click();
  await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(1);
  await expect.poll(() => panel.evaluate((element) => element.contains(document.activeElement))).toBe(true);
});

// Undo of "Save and accept" brings back what was suggested, not what was typed over it (#4725).
test('Undo of an edited and accepted suggestion shows the suggested name again', async ({ page }) => {
  await openSuggestions(page);
  const row = page.locator('[data-sug]').first();
  const id = await row.getAttribute('data-sug');
  const suggested = await row.innerText();
  await row.locator('[data-sug-edit]').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Zedname');
  await page.keyboard.press('Enter');
  await expect(page.locator(`[data-sug="${id}"]`)).toHaveCount(0);
  await page.locator('[data-toast-stack]').getByRole('button', { name: 'Undo' }).last().click();
  await expect.poll(() => page.locator(`[data-sug="${id}"]`).innerText()).toBe(suggested);
  await expect(page.locator('main').getByText('Zedname')).toHaveCount(0);
});

// #4726: from another entry, what Ctrl+Z took back is on screen, and the page and the keyboard stay.
test('Ctrl+Z from another entry shows what was undone and where', async ({ page }) => {
  await openSuggestions(page);
  const row = page.locator('[data-sug]').filter({ hasText: 'Rabbit' }).first();
  await row.locator('[data-sug-accept]').click();
  const other = page.getByRole('row').filter({ hasText: 'Alice' }).first();
  await other.click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('[data-toast-stack]').getByText(/^Undone: Accepted “.+” on White Rabbit/)).toBeVisible();
  await expect(other).toBeFocused();
});

// #4726: a long suggestion is whole in History, and nothing lies over its Undo.
test('History shows a long suggestion whole, with nothing over Undo', async ({ page }) => {
  await openSuggestions(page);
  const long = 'A name far longer than the forty characters a message keeps of it';
  const row = page.locator('[data-sug]').first();
  await row.locator('[data-sug-edit]').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(long);
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+Shift+H');
  const history = page.getByRole('dialog').filter({ hasText: long });
  await expect(history).toBeVisible();
  await history.getByText(long).hover();
  await history.getByRole('button', { name: 'Undo' }).click({ trial: true });
});
