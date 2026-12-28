// A wrong suggestion can be put right in the real page (#4257): Narration and Unknown from the speaker list, on the Script page and in
// the Booth, by mouse and by keyboard. The demo's first chapter has a plain line suggested to the Hatter.
import { expect, test, type Page } from '@playwright/test';
import { speakerChip, speakerPicker } from './drivers/script';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const search = (page: Page) => page.getByRole('combobox', { name: 'Search speakers' });

async function openScript(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Script');
}

for (const [width, height] of [
  [960, 640],
  [1440, 900],
] as const) {
  test(`a suggested plain line set to Narration loses its chip, and Undo brings the suggestion back at ${width}x${height}`, async ({ page }) => {
    await openScript(page, width, height);
    await expect(speakerChip(page)).toHaveAttribute('data-state', 'suggested');
    const chips = await page.locator('button[data-chip]').count();
    await speakerChip(page).click();
    await expect(search(page)).toBeFocused();
    await page.getByRole('option', { name: 'Narration' }).first().click();
    await expect(speakerPicker(page)).toBeHidden();
    await expect(page.locator('button[data-chip]')).toHaveCount(chips - 1);
    await page.keyboard.press('Control+z');
    await expect(page.locator('button[data-chip]')).toHaveCount(chips);
    await expect(speakerChip(page)).toHaveAttribute('data-state', 'suggested');
  });

  test(`Unknown by keyboard shows the ? chip, and Undo brings the suggestion back at ${width}x${height}`, async ({ page }) => {
    await openScript(page, width, height);
    await speakerChip(page).click();
    await expect(search(page)).toBeFocused();
    await search(page).pressSequentially('unk');
    await page.keyboard.press('Enter');
    await expect(speakerChip(page)).toHaveAttribute('data-state', 'unknown');
    await page.keyboard.press('Control+z');
    await expect(speakerChip(page)).toHaveAttribute('data-state', 'suggested');
  });

  test(`in the Booth, Unknown and Narration change the chip and Undo brings it back at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    const hatter = page.getByRole('button', { name: 'Speaker Hatter. Change speaker' });
    const chips = page.locator('[data-speaker-chip]');
    const before = await chips.count();
    // Pressed from the keyboard, with the label's own key (Enter is the take key), which brings it into sight first (#3970).
    const key = (await hatter.getAttribute('aria-keyshortcuts'))!;
    await hatter.press(key);
    await expect(search(page)).toBeFocused();
    await search(page).pressSequentially('?');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Speaker ?. Change speaker' }).first()).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(hatter).toBeVisible();

    await hatter.press(key);
    await page.getByRole('option', { name: 'Narration' }).first().click();
    await expect(chips).toHaveCount(before - 1);
    await page.keyboard.press('Control+z');
    await expect(chips).toHaveCount(before);
  });
}
