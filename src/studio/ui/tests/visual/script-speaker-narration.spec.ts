// A wrong suggestion can be put right in the real page (#4257): Narration and Unknown from the speaker list, on the Script page and in
// the Booth, by mouse and by keyboard. The demo's first chapter has a plain line suggested to the Hatter.
import { expect, test, type Page } from '@playwright/test';
import { speakerChip, speakerPicker } from './drivers/script';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

const search = (page: Page) => page.getByRole('combobox', { name: 'Search speakers' });

/** The outline drawn around what has the keyboard. */
const ringOfFocused = (page: Page) => page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);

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
    // The chip that had the keyboard is gone: the change is said, and the keyboard is on the reading text.
    await expect(page.getByText('Set to narration.').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.querySelector(':scope > [data-reader]') !== null)).toBe(true);
    await page.keyboard.press('Control+z');
    await expect(page.locator('button[data-chip]')).toHaveCount(chips);
    await expect(speakerChip(page)).toHaveAttribute('data-state', 'suggested');

    // And by keyboard.
    await speakerChip(page).press('Enter');
    await expect(search(page)).toBeFocused();
    await search(page).pressSequentially('narr');
    await page.keyboard.press('Enter');
    await expect(page.locator('button[data-chip]')).toHaveCount(chips - 1);
    await expect.poll(() => ringOfFocused(page)).toBe('none');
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
    await expect(page.getByText('Set to narration.').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.hasAttribute('data-booth-text'))).toBe(true);
    expect(await ringOfFocused(page)).toBe('none');
    // The take key works at once. Space: an Enter this soon after a pick is held, as after any pick, against a double press.
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop/ }).first()).toBeVisible();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Record/ }).first()).toBeVisible();
    await page.keyboard.press('Control+z');
    await expect(chips).toHaveCount(before);
  });

  // The demo with voice folders has one quoted line, Alice's, in the first chapter.
  test(`a quoted phrase set to Narration or Unknown, the count, and Find who speaks at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?mockVoiceFolders=1');
    await settlePage(page);
    await goToPage(page, 'Script');
    const alice = page.locator('button[data-chip="cue-voices-alice"]');
    const count = page.getByText(/without a speaker/).first();
    const counted = async () => ((await count.count()) ? Number(/(\d+) without a speaker/.exec((await count.textContent())!)![1]) : 0);
    await expect(alice).toHaveAttribute('data-state', 'suggested');
    const before = await counted();

    await alice.press('Enter');
    await expect(search(page)).toBeFocused();
    await search(page).pressSequentially('unk');
    await page.keyboard.press('Enter');
    await expect(alice).toHaveAttribute('data-state', 'unknown');
    await expect.poll(counted).toBe(before + 1);
    await page.keyboard.press('Control+z');
    await expect(alice).toHaveAttribute('data-state', 'suggested');

    await alice.click();
    await page.getByRole('option', { name: 'Narration' }).first().click();
    await expect(alice).toHaveAttribute('data-state', 'narration');
    await expect.poll(counted).toBe(before);
    await page.getByRole('button', { name: 'Find who speaks each line' }).click();
    await expect(page.getByText(/Attributed \d+ line|No new speakers|nothing/i).first()).toBeVisible();
    await expect(alice).toHaveAttribute('data-state', 'narration');
  });
}
