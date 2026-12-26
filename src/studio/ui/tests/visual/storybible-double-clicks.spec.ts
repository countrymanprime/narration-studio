import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { storybibleDrivers } from './drivers/storybible';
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
  await expect(page.getByText('Rejected “Rabbit” on White Rabbit.', { exact: true })).toBeVisible();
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

for (const name of ['Reject this suggestion', 'Accept this suggestion']) {
  test(`Story Bible / a double Enter on the last suggestion does not open the editor: ${name}`, async ({ page }) => {
    await openStoryBible(page, 'White Rabbit');
    const reject = page.getByRole('button', { name: 'Reject this suggestion', exact: true });
    const before = await reject.count();
    for (let left = before; left > 1; left -= 1) {
      // From the end: the mock refuses to accept a later suggestion ("the Queen" is another entry's name), so the first is the one left.
      await reject.last().click();
      await expect(reject).toHaveCount(left - 1);
    }
    // Past the quiet window of the rejections above, so the next press is its own.
    await page.waitForTimeout(600);
    await page.getByRole('button', { name, exact: true }).focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await expect(reject).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Edit this entry' })).toBeFocused();
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toBeHidden();
  });
}

for (const [name, opens] of [
  ['Edit this suggestion', false],
  ['Discard edit', true],
] as const) {
  test(`Story Bible / a double click on ${name} decides nothing`, async ({ page }) => {
    await openStoryBible(page, 'White Rabbit');
    const reject = page.getByRole('button', { name: 'Reject this suggestion', exact: true });
    const before = await reject.count();
    if (opens) await page.getByRole('button', { name: 'Edit this suggestion', exact: true }).first().click();
    if (opens) await page.waitForTimeout(1100);
    await page.getByRole('button', { name, exact: true }).first().dblclick();
    await page.waitForTimeout(300);
    await expect(page.getByText(/^(Rejected|Accepted) /)).toHaveCount(0);
    // The first click did its job and the box is open, or closed, with every suggestion still there.
    await expect(reject).toHaveCount(opens ? before : before - 1);
  });
}

test('Story Bible / a double click on a loose suggestion’s Reject presses nothing on the entry that takes its place', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await storybibleDrivers['loose-suggestion']!(page);
  const reject = page.getByRole('button', { name: 'Reject this suggestion', exact: true });
  await reject.dblclick();
  await expect(page.getByText(/^Rejected “The Mouse/).first()).toBeVisible();
  // The keyboard goes on to the next row of the queue (#4727), not to a button.
  await expect(page.locator('tr[data-row]:focus')).toHaveCount(1);
  await expect(page.getByRole('button', { name: /^Stop/ })).toHaveCount(0);
});

test('Story Bible / a double click in a suggestion still selects a word, and Enter saves it with focus kept', async ({ page }) => {
  await openStoryBible(page, 'White Rabbit');
  const accept = page.getByRole('button', { name: 'Accept this suggestion', exact: true });
  await page.getByRole('button', { name: 'Edit this suggestion', exact: true }).first().click();
  const box = page.getByRole('textbox', { name: /^Edit / });
  await box.fill('Rabbit');
  await box.dblclick({ position: { x: 20, y: 10 } });
  expect(await box.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0))).toBe('Rabbit');
  // The row being edited shows no Accept: the others are what is left after it is saved.
  const others = await accept.count();
  // Past the quiet window of the box taking focus.
  await page.waitForTimeout(600);
  await box.press('Enter');
  await expect(box).toBeHidden();
  await expect(accept).toHaveCount(others);
  await expect(accept.first()).toBeFocused();
});

test('Story Bible / a held Enter on Edit this suggestion decides nothing', async ({ page }) => {
  await openStoryBible(page, 'White Rabbit');
  await page.getByRole('button', { name: 'Edit this suggestion', exact: true }).first().focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(700);
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByRole('textbox', { name: /^Edit / })).toBeVisible();
  await expect(page.getByText(/^Accepted/)).toHaveCount(0);
});

for (const key of ['Enter', 'Space']) {
  test(`Story Bible / a double ${key} on Save, Discard or Lock does one thing`, async ({ page }) => {
    await openStoryBible(page, 'Alice');
    const twice = async (name: string) => {
      await page.getByRole('button', { name, exact: true }).focus();
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
      await page.keyboard.press(key);
      await page.waitForTimeout(600);
    };
    for (const leave of ['Save changes to this entry', 'Discard changes']) {
      await page.getByRole('button', { name: 'Edit this entry' }).click();
      await twice(leave);
      await expect(page.getByRole('button', { name: 'Edit this entry' })).toBeFocused();
    }
    await twice('Lock entry');
    await expect(page.getByRole('button', { name: 'Unlock entry' })).toBeFocused();
    await twice('Unlock entry');
    await expect(page.getByRole('button', { name: 'Lock entry' })).toBeFocused();
  });
}
