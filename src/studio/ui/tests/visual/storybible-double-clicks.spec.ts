import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

// #4523: what a real double click does, which synthetic clicks cannot show.
async function openStoryBible(page: Page, entry: string) {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Story Bible');
  await page.getByRole('table', { name: 'Story Bible entries' }).locator('[data-entry-id]').filter({ hasText: entry }).first().click();
  await page.getByRole('heading', { level: 2, name: entry }).waitFor();
}

test('Story Bible / a double click on Reject rejects one suggestion', async ({ page }) => {
  await openStoryBible(page, 'White Rabbit');
  const reject = page.getByRole('button', { name: 'Reject this suggestion', exact: true });
  const before = await reject.count();
  expect(before).toBeGreaterThan(1);
  await reject.first().dblclick();
  await expect(page.getByText('Rejected “Rabbit”.', { exact: true })).toBeVisible();
  await expect(reject).toHaveCount(before - 1);
  // Focus goes on to the next suggestion's Reject.
  await expect(reject.first()).toBeFocused();
});

test('Story Bible / a double click on Cancel in Delete entry presses nothing behind it', async ({ page }) => {
  await openStoryBible(page, 'Alice');
  await page.getByRole('button', { name: 'Edit this entry' }).click();
  await page.getByRole('button', { name: 'Delete entry' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete entry' });
  const cancel = await dialog.getByRole('button', { name: 'Cancel' }).boundingBox();
  let pressedBehind = false;
  await page.exposeFunction('pressedBehind', () => (pressedBehind = true));
  await page.evaluate(() =>
    document.querySelector('#root')!.addEventListener('click', () => (window as unknown as { pressedBehind: () => void }).pressedBehind()),
  );
  await page.mouse.dblclick(cancel!.x + cancel!.width / 2, cancel!.y + cancel!.height / 2);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(pressedBehind).toBe(false);
});
