// A bookmark step with only the bookmark the narrator is on says so, rather than that there is none (#4788).
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

/**
 * On Script, B opens the new bookmark's note with the cursor in it. Escape is pressed once it is there: before that the note opens after the Escape, and
 * the keys that follow are typing in it, which step nowhere (#4872).
 */
async function closeNewNote(page: Page): Promise<void> {
  const note = page.getByRole('dialog', { name: 'Edit bookmark' });
  await expect(note.getByRole('textbox', { name: 'Note' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
}

for (const where of ['Booth', 'Script'] as const) {
  test(`${where}: after B, Alt+] and Alt+[ never say there are no bookmarks`, async ({ page }) => {
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, where);
    if (where === 'Booth') await boothChapterReady(page);
    else await expect(page.locator('[data-para]').first()).toBeVisible();
    await page.keyboard.press('b');
    if (where === 'Script') await closeNewNote(page);
    await expect(page.locator('[data-bm]').first()).toBeVisible();
    // The pulse of the bookmark just made, if it has one, has ended.
    await expect(page.locator('[data-just-changed]')).toHaveCount(0, { timeout: 10_000 });
    for (const key of ['Alt+BracketRight', 'Alt+BracketRight', 'Alt+BracketLeft']) await page.keyboard.press(key);
    await expect(page.getByText('You are at your only bookmark.').first()).toBeAttached();
    // Its ribbon pulses, as when it is gone to.
    await expect(page.locator('[data-just-changed]').first()).toBeAttached();
    await expect(page.getByText('No bookmarks yet.')).toHaveCount(0);
  });
}

for (const where of ['Booth', 'Script'] as const) {
  test(`${where}: the newest thing a bookmark step says replaces the one before, and adding a bookmark takes “No bookmarks yet.” away`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, where);
    if (where === 'Booth') await boothChapterReady(page);
    else await expect(page.locator('[data-para]').first()).toBeVisible();
    const shown = page.locator('[data-toast-region]');
    await page.keyboard.press('Alt+BracketRight');
    await expect(shown.getByText('No bookmarks yet.').first()).toBeVisible();
    await page.keyboard.press('b');
    if (where === 'Script') await closeNewNote(page);
    await expect(page.locator('[data-bm]').first()).toBeVisible();
    await expect(shown.getByText('No bookmarks yet.')).toHaveCount(0);
    await page.keyboard.press('Alt+BracketRight');
    await page.keyboard.press('Alt+BracketRight');
    await expect(page.getByText('No bookmarks yet.')).toHaveCount(0);
    // One step message at most, shown once “Bookmark added.” with its Undo has had its turn.
    await expect(shown.locator('[data-toast-text]').filter({ hasText: /your only bookmark|That was the/ })).toHaveCount(1, { timeout: 15_000 });
  });
}
