// A page asked for by name in Ctrl+K comes first, so Enter at once opens it and not a word found in the text (#4642).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1440, height: 900 } });

test('on Script, "proof" and Enter at once opens Proof', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await page.keyboard.press('Control+K');
  await page.keyboard.type('proof');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Proof' })).toBeVisible();
});

test('on Script, "script" and Enter closes the menu and stays', async ({ page }) => {
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
  await page.keyboard.press('Control+K');
  await page.keyboard.type('script');
  await expect(page.getByRole('option').first()).toHaveText(/Go to Script/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/script/);
});

// The page already open: the menu closes and nothing else changes, the chapter and the history included.
for (const [name, typed] of [
  ['Proof', 'proof'],
  ['Editing', 'editing'],
  ['Settings', 'settings'],
] as const) {
  test(`on ${name}, "${typed}" and Enter keeps the address and the history`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, name);
    if (name === 'Proof') await page.getByRole('row').nth(1).click();
    await settlePage(page);
    const before = await page.evaluate(() => [location.href, history.length]);
    await page.keyboard.press('Control+K');
    await page.keyboard.type(typed);
    await expect(page.getByRole('option').first()).toHaveText(new RegExp(`(Go to|Open) ${name}`));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await settlePage(page);
    expect(await page.evaluate(() => [location.href, history.length])).toEqual(before);
  });
}

// An address under a page that is not that page: the page's row goes there.
for (const [from, typed, to] of [
  ['/proof/chapter-4', 'proof', '/proof'],
  ['/settings/x', 'settings', '/settings'],
] as const) {
  test(`from ${from}, "${typed}" and Enter goes to ${to}`, async ({ page }) => {
    await page.goto(from);
    await settlePage(page);
    await page.keyboard.press('Control+K');
    await page.keyboard.type(typed);
    await expect(page.getByRole('option').first()).toHaveText(/^(Go to|Open) /);
    await page.keyboard.press('Enter');
    await expect.poll(() => new URL(page.url()).pathname).toBe(to);
  });
}
