// The Booth's voice keys in a cold read (#3430): a cold read needs no voice, so the keys do nothing there and, with the keys shown, name none (#5144).
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

async function openBooth(page: Page, width = 1440): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
}

const layer = (page: Page) => page.locator('[data-keys-layer]');
const voiceKeys = (page: Page) => layer(page).locator('[data-key-label^="hint-booth.voice"]');
const keys = (page: Page) => page.getByRole('button', { name: 'Keys', exact: true });

async function setMode(page: Page, mode: 'Record' | 'Cold read'): Promise<void> {
  await page.getByRole('button', { name: 'Record options' }).click();
  await page.getByRole('radio', { name: mode }).click();
  await page.keyboard.press('Escape');
  // The popover has to be gone before the next key: a voice key pressed while it is still closing did not reach the Booth in 3 of 40 runs.
  await expect(page.getByRole('radio', { name: mode })).toBeHidden();
}

test('the keys name the voice keys in Record mode and none in a cold read, where the take key reads Cold read', async ({ page }) => {
  await openBooth(page);
  await keys(page).click();
  await expect(voiceKeys(page)).toHaveCount(4);
  await page.keyboard.press('Escape');
  await setMode(page, 'Cold read');
  await keys(page).click();
  await expect(voiceKeys(page)).toHaveCount(0);
  await expect(layer(page).locator('[data-key-label="hint-reading.toggle"]')).toContainText('Cold read');
});

test('Num . in a cold read opens no list and says why, like the other struck voice keys; in Record mode it opens the list', async ({ page }) => {
  await openBooth(page);
  await setMode(page, 'Cold read');
  await page.keyboard.press('NumpadDecimal');
  await expect(page.locator('[data-toast-stack]').getByText('A cold read needs no voice. Choose Record to pick one.')).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Voices' })).toHaveCount(0);
  await setMode(page, 'Record');
  await page.keyboard.press('NumpadDecimal');
  await expect(page.getByRole('dialog', { name: 'Voices' })).toBeVisible();
});
