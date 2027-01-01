// Ctrl+Z on a page where the changed thing is out of sight says which one it took back (#4777).
import { expect, test } from '@playwright/test';
import { goToPage, selectReaderWord } from './drivers/shared';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 960, height: 640 } });
test.setTimeout(60_000);

test('a take, a bookmark and a mark undone from Production are each named', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  await expect(page.locator('[data-toast-text]', { hasText: /^Take saved$/ })).toBeVisible();

  await page.keyboard.press('Escape'); // the Booth draws no rail
  await goToPage(page, 'Script');
  await page.keyboard.press('b');
  await page.keyboard.press('Escape');
  await selectReaderWord(page, 'Rabbit');
  await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Word stress' }).click();
  await page
    .getByRole('dialog', { name: /^Mark / })
    .getByRole('button', { name: /^(Add|Save|Mark)/ })
    .last()
    .click();

  await goToPage(page, 'Production');
  const messages = page.locator('[data-toast-region] [data-toast-text]');
  for (const said of [/^Undone: Marked “Rabbit” as Word stress$/, /^Undone: Added the bookmark “.+”$/, /^Removed the last take in Chapter .+\.$/]) {
    await page.keyboard.press('Control+z');
    await expect(messages.filter({ hasText: said })).toHaveCount(1);
  }
});
