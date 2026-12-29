// #5039: back to the top of a chapter in one step, from the button, Home or the menus. It starts nothing, shifts no layout and can be taken back.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const current = (page: Page) => page.locator('[data-booth-text] [data-state="cur"]').first().getAttribute('data-unit');
const barHeight = (page: Page) =>
  page.evaluate(() => Math.round(document.querySelector('[data-booth-side-keep]')!.firstElementChild!.getBoundingClientRect().height));
const starts = (page: Page) => page.evaluate(() => (window.__hostCalls ?? []).filter((call) => /^readAloudRecordStart/.test(call.name)).length);
const notice = (page: Page) => page.locator('[data-toast-text]', { hasText: 'At the top.' });

async function booth(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await expect(page.locator('[data-booth-text] [data-state="cur"]').first()).toBeVisible();
}

for (const width of [960, 1024, 1440]) {
  test(`at ${width} the button keeps the top bar one row, idle and in a take`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await booth(page);
    const idle = await barHeight(page);
    expect(idle).toBeLessThan(70);
    await page.getByRole('button', { name: 'Go back to the top of the chapter' }).click();
    await expect(notice(page)).toBeVisible();
    expect(await barHeight(page)).toBe(idle);
    await record(page).click();
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
    expect(await barHeight(page)).toBe(idle);
    await expect(page.getByRole('button', { name: 'Go back to the top of the chapter' })).toHaveAttribute('aria-disabled', 'true');
  });
}

test('Home goes to the first word and Go back returns, with no take started', async ({ page }) => {
  await booth(page);
  const before = await current(page);
  await page.keyboard.press('Home');
  await expect(notice(page)).toBeVisible();
  expect(await current(page)).not.toBe(before);
  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(notice(page)).toHaveCount(0);
  expect(await current(page)).toBe(before);
  expect(await starts(page)).toBe(0);
});

test('the right-click menu has it too', async ({ page }) => {
  await booth(page);
  const before = await current(page);
  await page.locator('[data-booth-text]').click({ button: 'right', position: { x: 5, y: 5 } });
  await page.getByRole('menuitem', { name: 'Back to the top' }).click();
  await expect(notice(page)).toBeVisible();
  expect(await current(page)).not.toBe(before);
});
