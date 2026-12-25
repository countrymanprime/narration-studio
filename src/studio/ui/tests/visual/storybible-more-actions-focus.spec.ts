import { expect, test, type Locator } from '@playwright/test';
import { storybibleDrivers } from './drivers/storybible';
import { settlePage } from './helpers/settle';

// #4424: a dialog is in the page before focus is in it. Opened from a menu, Import entries is drawn into the page while focus is still on the menu item, then on More actions as the
// menu hands it back, and takes focus in the next animation frame, before it is first painted. An Escape sent in between goes to what still has focus, so wait for the dialog to have it.
const hasFocus = (dialog: Locator) => expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);

// #3416 (item 50): Scan the manuscript and Import entries open from a More actions menu item, which goes with its menu, so closing the dialog put focus on the page (<main>)
// instead of the button the narrator was on. Voice data (item 93) is in storybible-voice-data-focus.spec.ts.
for (const [driver, name] of [
  ['scan-prompt', 'Scan the manuscript'],
  ['import-dialog', 'Import entries'],
] as const) {
  for (const how of ['Escape', 'Close'] as const) {
    test(`Story Bible / closing ${name} with ${how} puts focus back on More actions`, async ({ page }) => {
      await page.goto('/');
      await settlePage(page);
      await storybibleDrivers[driver]!(page);
      const dialog = page.getByRole('dialog', { name });
      if (how === 'Escape') {
        await hasFocus(dialog);
        await page.keyboard.press('Escape');
      } else
        await dialog
          .getByRole('button', { name: /^(Close|Cancel|Not now)$/ })
          .first()
          .click();
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
    });
  }
}

// Opened from the keyboard: Enter on More actions, then Enter on the item.
for (const name of ['Scan the manuscript', 'Import entries'] as const) {
  test(`Story Bible / ${name} opened from the keyboard closes back onto More actions`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await storybibleDrivers['voice-data-panel']!(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'More actions' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name });
    await hasFocus(dialog);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('button', { name: 'More actions' })).toBeFocused();
  });
}
