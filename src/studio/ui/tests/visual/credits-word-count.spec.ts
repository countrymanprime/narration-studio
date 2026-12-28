// The line that ends the opening credits on Script counts the words now in them: a name saved in the setup dialog changes it (#4641).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

test('a narrator name saved from Script changes the opening credits count', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  const end = page.getByText(/^End of opening credits · [\d,]+ words$/i);
  await expect(end).toBeVisible();
  await expect(end).toHaveText('End of opening credits · 7 words');
  await page.getByRole('button', { name: 'Fill in' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Set up the credits' });
  await dialog.getByRole('textbox', { name: 'Narrator' }).fill('Ada Marguerite Finch Ellington');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(end).not.toHaveText('End of opening credits · 7 words');
});
