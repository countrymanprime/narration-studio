// What names a command's key names the one it has now, after it was changed in Settings (#4855).
import { expect, test } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const CHANGES = [
  ['Undo the last change', 'Alt+u'],
  ['Next chapter', 'Alt+n'],
  ['Open or close the cleanup drawer', 'Alt+d'],
] as const;

test('Editing, the jump menu and the Undo history name the narrator’s own keys', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Settings');
  await page.getByRole('button', { name: /Appearance & keys/ }).click();
  for (const [command, chord] of CHANGES) {
    await page
      .getByRole('button', { name: new RegExp(`^Change.*${command}`, 'i') })
      .first()
      .click();
    await page.keyboard.press(chord);
    const replace = page.getByRole('button', { name: 'Replace all keys' });
    await replace.click();
  }
  // Something to undo, so the jump menu's Undo row is on.
  await goToPage(page, 'Proof');
  await page.getByRole('button', { name: 'Fine as read' }).click();
  await goToPage(page, 'Editing');

  const drawer = page.getByRole('button', { name: 'Clean up and effects', exact: true });
  await expect(drawer).toHaveAttribute('aria-keyshortcuts', 'Alt+D');
  await drawer.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Clean up and effects (Alt+D)');

  await page.getByRole('button', { name: 'Next chapter', exact: true }).hover();
  await expect(page.getByRole('tooltip')).toHaveText('Next chapter (Alt+N)');

  await page.keyboard.press('Control+k');
  await page.keyboard.type('Undo');
  await expect(page.getByRole('option', { name: /^Undo/ }).first()).toContainText('Alt U');
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+Shift+H');
  const hint = page.getByRole('dialog', { name: 'Undo history' }).getByText('undoes the newest change');
  await expect(hint.locator('kbd')).toHaveText(['Alt', 'U']);
});
