// Zoom on Proof's waveform is a look, not a choice: the selected note stays selected, with its pin in the window, at every step (#4683).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

const selected = (page: Page) => page.locator('tr[aria-selected="true"]');
const zoom = (page: Page, name: 'Zoom in' | 'Zoom out') => page.getByRole('button', { name, exact: true });
/** The pin of the selected note is drawn inside the window, alone or in a cluster. */
/** A note with no time (—) has no pin to show. */
const pinShown = async (page: Page, row: string) => {
  if (!row.startsWith('—')) await expect(page.locator('[data-pin][aria-pressed="true"]')).toBeVisible();
};

async function zoomToTheEnd(page: Page, name: 'Zoom in' | 'Zoom out', press: (name: 'Zoom in' | 'Zoom out') => Promise<void>, row: string): Promise<void> {
  for (let step = 0; step < 8; step += 1) {
    if ((await zoom(page, name).getAttribute('aria-disabled')) === 'true') return;
    await press(name);
    expect(await selected(page).innerText()).toBe(row);
    await pinShown(page, row);
  }
}

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const by of ['mouse', 'key'] as const) {
    test(`each note stays selected through every zoom step by ${by}, at ${size.width}x${size.height}`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Proof');
      await expect(selected(page)).toBeAttached();
      const press = async (name: 'Zoom in' | 'Zoom out') => (by === 'mouse' ? zoom(page, name).click() : zoom(page, name).press('Enter'));
      const rows = page.locator('tbody tr[aria-selected]');
      expect(await rows.count()).toBeGreaterThan(1);
      // Counted at each turn: the list fills in as the chapter's checks are read.
      for (let index = 0; index < (await rows.count()); index += 1) {
        await rows.nth(index).click();
        const row = await selected(page).innerText();
        await pinShown(page, row);
        await zoomToTheEnd(page, 'Zoom in', press, row);
        await zoomToTheEnd(page, 'Zoom out', press, row);
      }
    });
  }
}
