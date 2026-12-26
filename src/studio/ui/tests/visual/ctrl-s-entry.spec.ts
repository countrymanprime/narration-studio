// Ctrl+S on a Story Bible entry being edited (#4617): it is saved and stays open, so typing goes on where it was, and Discard drops only what came after.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 960, height: 640 } });

test('Ctrl+S saves the entry and the project; typing goes on in the same place and Discard drops only the rest', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  const box = page.getByRole('textbox', { name: 'Description' });
  await box.fill('First part.');
  await box.press('Control+s');
  await expect(page.getByText(/^Saved “.*” and the project in REAPER\.$/).first()).toBeVisible();
  await expect(box).toBeFocused();
  await page.keyboard.type(' Second part.');
  await expect(box).toHaveValue('First part. Second part.');
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await expect(page.getByText('First part.', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Second part.')).toHaveCount(0);
});
