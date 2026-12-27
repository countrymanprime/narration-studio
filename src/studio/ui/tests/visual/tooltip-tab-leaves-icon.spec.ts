// Tab and Shift+Tab from a "i" hint icon move focus to the neighbouring control, not to <body> (#3995). The icon's note opens on keyboard focus, and the
// library's focus guard around it must be left to move focus on.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

test('master diagnostics: Tab and Shift+Tab from "About diagnostics" land on a control, never the page body', async ({ page }) => {
  await page.goto('/master');
  await settlePage(page);
  const icon = page.getByRole('button', { name: 'About diagnostics' });
  const onBody = () => page.evaluate(() => document.activeElement === document.body || document.activeElement === null);
  for (const key of ['Tab', 'Shift+Tab']) {
    await icon.focus();
    await page.keyboard.press(key);
    expect(await onBody(), `${key} from the icon left focus on <body>`).toBe(false);
    await expect(icon).not.toBeFocused();
  }
});

// #4002: a note left open by the mouse. Neither Tab from the icon nor Shift+Tab onto it may stop on the library's hidden focus guard.
test('master diagnostics: a note opened by hover leaves no key on a hidden focus guard', async ({ page }) => {
  await page.goto('/master');
  await settlePage(page);
  const icon = page.getByRole('button', { name: 'About diagnostics' });
  const onGuard = () => page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.hasAttribute('data-base-ui-focus-guard'));
  const hoverNote = async () => {
    await page.mouse.move(0, 0);
    await icon.hover();
    await page.locator('[data-hint-popup]').waitFor();
  };
  for (const key of ['Tab', 'Shift+Tab']) {
    await hoverNote();
    await icon.focus();
    await page.keyboard.press(key);
    expect(await onGuard(), `${key} from the icon stopped on a guard`).toBe(false);
    await expect(icon).not.toBeFocused();
  }
  await hoverNote();
  await page.getByRole('button', { name: /Choose files to check/ }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(icon).toBeFocused();
});
