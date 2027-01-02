// #3307: a take recorded since the last save is not in the saved project the page reads. The header says so, and saving reads it.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  test(`Editing says a newer take is not saved, and stops saying it once saved (${size.width})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto('/editing/chapter-1?mockChapterLink=confirmed&mockNewerTake=1');
    await settlePage(page);
    const mark = page.getByRole('button', { name: 'Unsaved audio' });
    await mark.click();
    const dialog = page.getByRole('dialog', { name: 'There is newer audio to save' });
    await expect(dialog).toContainText('REAPER has audio for this chapter that is not saved yet.');
    await dialog.getByRole('button', { name: 'Save in REAPER and read' }).click();
    await expect(mark).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
  });
}
