// A toast follows the narrator (#3706): a stack under the narrator's pointer stays, and a key held on its
// button presses nothing behind it.
import { expect, test, type Page } from '@playwright/test';
import { raiseToast } from './helpers/raiseToast';
import { settlePage } from './helpers/settle';
import { projectDrivers } from './drivers/project';

const region = (page: Page) => page.locator('[data-toast-region]');
const drawn = (page: Page, text: string | RegExp) => region(page).locator('[data-toast-text]', { hasText: text });

/** Puts the pointer on a button of a toast with a move, as a hand does. */
async function restOn(page: Page, button: ReturnType<Page['locator']>): Promise<void> {
  const box = (await button.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 3, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

test('the same message raised again under a resting pointer is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await restOn(page, drawn(page, 'Said twice.').locator('xpath=..').getByRole('button', { name: 'Undo' }));
  await raiseToast(page, 'Said twice.', 'Undo', 'info');
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'Said twice.')).toBeVisible();
});

test('the toast that slides under a resting pointer when the one there goes is held (#3706)', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await raiseToast(page, 'The one below.', null, 'info');
  await raiseToast(page, 'The one above.', null, 'info');
  // The stack stands on its bottom edge, so the toast above comes down to where the pointer is.
  const dismiss = drawn(page, 'The one below.').locator('xpath=..').getByRole('button', { name: 'Dismiss message' });
  await restOn(page, dismiss);
  await page.mouse.down();
  await page.mouse.up();
  await expect(drawn(page, 'The one below.')).toHaveCount(0);
  await page.waitForTimeout(6_500);
  await expect(drawn(page, 'The one above.')).toBeVisible();
});

test("Enter held on a toast's Undo undoes once and presses nothing else (#3706)", async ({ page }) => {
  await projectDrivers['picker-removed']!(page);
  await region(page).getByRole('button', { name: 'Undo' }).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 30; i += 1) {
    await page.waitForTimeout(50);
    // A second down of a key that is already down is its auto-repeat.
    await page.keyboard.down('Enter');
  }
  await page.keyboard.up('Enter');
  await expect(page.getByRole('button', { name: /^Remove .* from recent projects/ })).toHaveCount(2);
  await expect(page.getByText('No recent projects yet.')).toHaveCount(0);
});
