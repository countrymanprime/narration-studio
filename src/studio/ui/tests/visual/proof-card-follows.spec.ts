import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4720: the recording check card follows the chapter list. A track created from the card is not in the saved project until REAPER saves; the app reads the
// list again when its window gets the focus, and the card shows it without the narrator leaving Proof.
test.use({ viewport: { width: 1440, height: 900 } });

test('a save made in REAPER shows on the check card when the window gets the focus', async ({ page }) => {
  await page.addInitScript(() => {
    type Chapter = { id: string; recordedSeconds?: number; recordedUnavailable?: string };
    const host = window as unknown as { __saved?: boolean; __NARRATION_MOCK_BASE__: { manuscriptChapters: () => Promise<{ chapters: Chapter[] }> } };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      // The host answers from the saved project, so a track just created is missing there until REAPER saves: from then on its recording is in it.
      manuscriptChapters: async () => {
        const list = await host.__NARRATION_MOCK_BASE__.manuscriptChapters();
        if (!host.__saved) return list;
        return {
          ...list,
          chapters: list.chapters.map((chapter) =>
            chapter.id === 'chapter-4' ? { ...chapter, recordedSeconds: 61, recordedUnavailable: undefined } : chapter,
          ),
        };
      },
    };
  });
  await page.goto('/proof?chapter=chapter-4');
  await settlePage(page);
  const card = page.getByRole('region', { name: 'Recording check' });
  await card.getByRole('button', { name: 'Link track' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create a new track' }).click();
  await expect(card.getByText('Its track is not in the saved project yet.', { exact: false })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Save in REAPER' })).toBeVisible();
  await page.evaluate(() => {
    (window as unknown as { __saved: boolean }).__saved = true;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(card.getByText('This chapter has no recording to check.')).toHaveCount(0);
  await expect(page).toHaveURL(/\/proof\?chapter=chapter-4$/);
});
