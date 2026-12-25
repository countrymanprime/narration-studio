// A keyboard narrator presses a control that goes away or switches itself off. Focus must not fall to the page, where the next key is one of the
// page's single-key commands and changes the work (#4493).
import { expect, test, type Page } from '@playwright/test';
import { editingDrivers } from './drivers/editing';
import { proofDrivers } from './drivers/proof';
import { settlePage } from './helpers/settle';

const lost = (page: Page) => page.evaluate(() => !document.activeElement || document.activeElement === document.body);

test('Proof: after Add note the next word goes into the note box and decides nothing', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await proofDrivers.default(page);
  const inspector = page.getByRole('complementary', { name: 'Note' });
  const thread = inspector.getByRole('region', { name: 'Notes on this finding' });
  const box = thread.getByRole('textbox', { name: 'Add a note' });
  const decisions = () => inspector.locator('[aria-pressed="true"]').allTextContents();
  const before = await decisions();

  await box.fill('Check the stress.');
  await thread.getByRole('button', { name: 'Add note' }).focus();
  await page.keyboard.press('Enter');
  await expect(thread.locator('[data-message]').filter({ hasText: 'Check the stress.' })).toHaveCount(1);
  await expect(box).toBeFocused();
  await page.keyboard.type('pew');
  await expect(box).toHaveValue('pew');
  expect(await decisions()).toEqual(before);

  // The same for an edit: Save goes with the editor.
  await box.fill('');
  const message = thread.locator('[data-message]').filter({ hasText: 'Check the stress.' });
  await message.getByRole('button', { name: 'Edit this note' }).focus();
  await page.keyboard.press('Enter');
  await thread.getByRole('textbox', { name: 'Edit note' }).fill('Check the vowel.');
  await thread.getByRole('button', { name: 'Save the note' }).focus();
  await page.keyboard.press('Enter');
  await expect(thread.locator('[data-message]').filter({ hasText: 'Check the vowel.' }).getByRole('button', { name: 'Edit this note' })).toBeFocused();
});

const script = (page: Page) => page.locator('[data-script]');
const takeChips = (page: Page) => page.locator('[data-tchip]').allTextContents();

async function expectAtScriptAndEnterKeepsNothingNew(page: Page): Promise<void> {
  await expect(script(page)).toBeFocused();
  expect(await lost(page)).toBe(false);
  const before = await takeChips(page);
  await page.keyboard.press('Enter');
  await settlePage(page);
  expect(await takeChips(page)).toEqual(before);
  await expect(page.getByText(/The other takes are still there/)).toHaveCount(0);
}

test.describe('Editing: after the last effect is removed, focus is on the script', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await editingDrivers['drawer-effects-inspector'](page);
  });

  test('from the inspector', async ({ page }) => {
    const remove = page.getByRole('button', { name: 'Remove this effect' });
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-wfx]')).toHaveCount(1);
    expect(await lost(page)).toBe(false);
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-wfx]')).toHaveCount(0);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });

  test('from the list of effects on words', async ({ page }) => {
    const rows = page.getByRole('region', { name: 'Effects on words' }).getByRole('button', { name: 'Remove the effect' });
    await rows.first().focus();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toBeFocused();
    // A second press inside the echo window removes nothing (#4466).
    await page.waitForTimeout(600);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(0);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });

  test('from the marker in the script', async ({ page }) => {
    const marker = script(page)
      .getByRole('button', { name: /Options$/ })
      .first();
    await marker.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Remove the effect' }).focus();
    await page.keyboard.press('Enter');
    await expect(script(page).getByRole('button', { name: /Options$/ })).toHaveCount(1);
    await expectAtScriptAndEnterKeepsNothingNew(page);
  });
});
