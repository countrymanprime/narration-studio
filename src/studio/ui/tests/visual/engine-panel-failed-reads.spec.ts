// The audio engine panel's reads (#3850): each failure is said, and its card keeps a Retry until the read works.
import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { openEnginePanel } from './drivers/shared';

for (const [read, card, name, sentence] of [
  ['chapterSyncPreview', 'Chapter sync', 'Read what chapter sync found again', /^What chapter sync found could not be read: /],
  ['guideDialogueCues', 'Voices', 'Read again what could not be read', /^Who speaks in the chapter could not be read: /],
  ['tracksDiscover', 'REAPER project', 'Read the project again', /^The REAPER project file could not be read: /],
  // Read for the characters and for who speaks: one message and one Retry for both.
  ['guideEntities', 'Voices', 'Read again what could not be read', /^Parts of the Voices card could not be read: /],
  ['voiceTracksGet', 'Voices', 'Read again what could not be read', /^The voice setup could not be read: /],
] as const) {
  for (const width of [960, 480]) {
    test(`${read} at ${width}: the Retry outlasts the message, keeps the keyboard and hands it to its card once the read works (#3850)`, async ({ page }) => {
      await page.setViewportSize({ width: 960, height: 640 });
      await page.addInitScript((read) => {
        const w = window as unknown as Record<string, unknown> & { __NARRATION_MOCK_BASE__?: Record<string, () => unknown> };
        w.__NARRATION_MOCK_OVERRIDES__ = {
          [read]: () =>
            w.__READS_WORK__
              ? w.__NARRATION_MOCK_BASE__![read]!()
              : new Promise((_, reject) => setTimeout(() => reject(new Error('It could not be read from this project.')), 300)),
        };
      }, read);
      await page.goto('/?mockVoiceFolders=1');
      await settlePage(page);
      await openEnginePanel(page);
      await page.setViewportSize({ width, height: 640 });
      const region = page.getByRole('dialog', { name: 'Audio engine' }).getByRole('region', { name: card, exact: true });
      const button = region.getByRole('button', { name, exact: true });
      const said = page.locator('[data-toast-region] [data-toast-text]', { hasText: sentence });
      await expect(button).toBeVisible();
      await expect(button).toHaveCount(1);
      await expect(said).toBeVisible();
      await expect(said).toHaveCount(0, { timeout: 25_000 });
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await expect(button).toBeFocused();
      await expect(button).not.toHaveAttribute('aria-busy', 'true');
      await expect(button).toBeFocused();
      await expect(said).toBeVisible();
      // The Retry fits its card, whose own scroll it must not start.
      expect(await region.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await page.evaluate(() => ((window as unknown as Record<string, unknown>).__READS_WORK__ = true));
      await page.keyboard.press('Enter');
      await expect(button).toHaveCount(0);
      await expect(said).toHaveCount(0);
      await expect(region.locator('[data-after-retry]:focus, [data-after-retry] :focus')).toHaveCount(1);
    });
  }
}
