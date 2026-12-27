// The entry picker takes the arrow keys, and the keyboard stays on the relationship it changed, which is drawn as a new row (#4401).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 960, height: 640 } });

async function editAlice(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('row').filter({ hasText: 'Alice' }).first().click();
  const unlock = page.getByRole('button', { name: 'Unlock entry' });
  const edit = page.getByRole('button', { name: 'Edit this entry' });
  await unlock.or(edit).first().waitFor();
  if (await unlock.count()) await unlock.click();
  await edit.click();
}

test('a pick with the arrows leaves the keyboard on the changed row’s To button', async ({ page }) => {
  await editAlice(page);
  const table = page.getByRole('table', { name: 'Relationships' });
  const to = table.getByRole('button', { name: /^To: / }).first();
  const before = await to.getAttribute('aria-label');
  await to.focus();
  await page.keyboard.press('Enter');
  const search = page.getByRole('combobox', { name: 'Search entries' });
  await expect(search).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  const picked = page.getByRole('listbox', { name: 'Matching entries' }).locator(`[id="${await search.getAttribute('aria-activedescendant')}"]`);
  const name = (await picked.innerText()).split('\n')[0]!.trim();
  expect(before).not.toContain(name);
  await page.screenshot({ path: test.info().outputPath('picker.png') });
  await page.keyboard.press('Enter');
  const changed = table.getByRole('button', { name: `To: ${name}` }).last();
  await expect(changed).toBeFocused();
  // The press that picked does not open the picker again.
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('after.png') });
});

test('Enter on changed words leaves the keyboard in the changed row’s box', async ({ page }) => {
  await editAlice(page);
  const box = page.getByRole('table', { name: 'Relationships' }).getByRole('combobox', { name: 'Relationship' }).first();
  await box.fill('trails after');
  const old = (await box.elementHandle())!;
  await box.press('Enter');
  // The old row's box shows the typed words too: wait for it to be replaced.
  await expect.poll(() => old.evaluate((input) => input.isConnected)).toBe(false);
  await expect(page.locator('input:focus')).toHaveValue('trails after');
  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).toHaveAccessibleName(/^To: /);
});
