import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4467: the entry header's buttons take each other's places. A real double click presses only the first one, and leaves focus where that
// press put it, so the next Enter does not press what moved under the pointer. Synthetic clicks move no focus, so only a browser proves it.
async function openUnlockedEntry(page: Page) {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  const row = page
    .getByRole('table', { name: 'Story Bible entries' })
    .locator('[data-entry-id]')
    .filter({ hasNot: page.getByLabel('Locked') })
    .first();
  await row.click();
  await page.getByRole('button', { name: 'Edit this entry' }).waitFor();
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('Story Bible / a double click on a header button presses it once and keeps focus', async ({ page }) => {
  await openUnlockedEntry(page);
  const nameField = page.getByRole('textbox', { name: 'Name', exact: true });

  await button(page, 'Edit this entry').dblclick();
  await expect(nameField).toBeFocused();
  await expect(page.getByRole('alertdialog')).toBeHidden();

  await button(page, 'Discard changes').dblclick();
  await expect(button(page, 'Edit this entry')).toBeFocused();
  await expect(button(page, 'Lock entry')).toBeVisible();

  await button(page, 'Edit this entry').click();
  await button(page, 'Save changes to this entry').dblclick();
  await expect(button(page, 'Edit this entry')).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Story Bible' }).first()).toBeVisible();

  await button(page, 'Lock entry').dblclick();
  await expect(button(page, 'Unlock entry')).toBeFocused();

  await button(page, 'Unlock entry').dblclick();
  await expect(button(page, 'Lock entry')).toBeFocused();
});
