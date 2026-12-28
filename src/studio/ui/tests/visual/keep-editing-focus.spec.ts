// Keep editing puts the narrator back in the box they were typing in, with the cursor where it was (#3495), not on what they pressed to leave.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickNav, goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });

const ANSWERS = {
  'one click': (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click(),
  'a double click': (page: Page) => page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).dblclick(),
  'Escape pressed twice': async (page: Page) => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  },
};

for (const [how, answer] of Object.entries(ANSWERS)) {
  test(`after Keep editing, answered by ${how}, the Description has the focus and its cursor again`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Story Bible');
    await page.getByRole('button', { name: 'Edit this entry' }).click();
    const box = page.getByRole('textbox', { name: 'Description' });
    await box.fill('Typed but not saved.');
    await box.press('Home');
    await box.press('ArrowRight');
    await clickNav(page, 'Production');
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await answer(page);
    await expect(box).toBeFocused();
    await page.keyboard.type('X');
    await expect(box).toHaveValue('TXyped but not saved.');
  });
}

test('typing at once after Keep editing lands every letter in the box', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  const box = page.getByRole('textbox', { name: 'Description' });
  await box.fill('Typed but not saved.');
  await box.press('Home');
  await clickNav(page, 'Production');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
  await page.keyboard.type('abc ');
  await expect(box).toHaveValue('abc Typed but not saved.');
});
