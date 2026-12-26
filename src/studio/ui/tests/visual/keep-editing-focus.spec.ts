// Keep editing puts the narrator back in the box they were typing in, with the cursor where it was (#3495), not on what they pressed to leave.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickNav, goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });

test('after Keep editing the Description has the focus and its cursor again', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  const box = page.getByRole('textbox', { name: 'Description' });
  await box.fill('Typed but not saved.');
  await box.press('Home');
  await box.press('ArrowRight');
  await clickNav(page, 'Production');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
  await expect(box).toBeFocused();
  await page.keyboard.type('X');
  await expect(box).toHaveValue('TXyped but not saved.');
});
