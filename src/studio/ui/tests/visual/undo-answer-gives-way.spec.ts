// The answer to an undo goes once a newer change shows its own message; the reason an undo was refused stays (#4817).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { pastStartGuard } from './helpers/startGuard';
import { goToPage } from './drivers/shared';

const shown = (page: Page) => page.locator('[data-toast-region] [data-toast-text]');

async function proof(page: Page): Promise<void> {
  await page.goto('/proof');
  await settlePage(page);
}
/** A press right after a saved decision is ignored as the second half of a double press (#3114), so each waits first. */
async function decide(page: Page, verdict: 'Defer' | 'Fix in edit'): Promise<void> {
  await page.waitForTimeout(900);
  await page.getByRole('group', { name: 'Resolution' }).getByRole('button', { name: verdict }).click();
  await page.mouse.move(0, 0);
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
])
  test.describe(`at ${size.width}x${size.height}`, () => {
    test.use({ viewport: size });

    for (const by of ['F6 and Enter', 'Ctrl+Z'])
      test(`after an undo by ${by}, the next decision takes the answer's place, and F6 and Enter undo it`, async ({ page }) => {
        await proof(page);
        await decide(page, 'Defer');
        if (by === 'Ctrl+Z') await page.keyboard.press('Control+z');
        else {
          await page.keyboard.press('F6');
          await page.keyboard.press('Enter');
        }
        await expect(shown(page)).toHaveText([/^Undone: Decision “Defer”/]);
        await decide(page, 'Fix in edit');
        await expect(shown(page)).toHaveText([/Fix in edit/]);
        await expect(page.locator('[data-toast-region]').getByText(/^Undone:/)).toHaveCount(0);
        await page.keyboard.press('F6');
        await page.keyboard.press('Enter');
        await expect(shown(page)).toHaveText([/^Undone: Decision “Fix in edit”/]);
      });
  });

test('a refused undo stays when a newer change shows its message', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await page.keyboard.press('b');
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await pastStartGuard(page);
  await page.getByRole('button', { name: /^Stop$/ }).click();
  const take = page.locator('[data-toast-region] [data-tone]', { hasText: /^Take saved/ });
  await expect(take).toBeVisible();
  await page.locator('[data-bm]').first().click();
  const editor = page.getByRole('dialog', { name: 'Edit bookmark' });
  await editor.getByRole('textbox', { name: 'Label' }).fill('Roses');
  await page.keyboard.press('Escape');
  await take.getByRole('button', { name: 'Undo' }).click(); // refused: the label came after the take
  const refusal = page.locator('[data-toast-region] [data-toast-text]', { hasText: /^Undo 'Edited the bookmark/ });
  await expect(refusal).toBeVisible();
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('b');
  await expect(page.locator('[data-bm]')).toHaveCount(2);
  await expect(refusal).toBeVisible();
});
