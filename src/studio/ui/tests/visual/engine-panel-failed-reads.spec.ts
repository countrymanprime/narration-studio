// The audio engine panel's reads (#3850, #5046): each card keeps a Retry until its read works, the app reads again by itself, and one message with no button says so if it keeps failing.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { openEnginePanel } from './drivers/shared';

/** The read's own state in the page: timed answers still out, the held reads' answers, and whether reads work. */
type Reads = { __READS_OUT__: number; __HELD__?: (() => void)[]; __READS_WORK__?: boolean };

// The app reads again by itself, and a press joins a read that is out (#5237). So before a press the test takes the answers over: no timed
// one is left, and the read the press joins or starts stays busy until `answerReads`.
async function holdReads(page: Page): Promise<void> {
  await page.evaluate(() => ((window as unknown as Reads).__HELD__ = []));
  await page.waitForFunction(() => (window as unknown as Reads).__READS_OUT__ === 0);
}

/** Answers every held read, failing or working as `work` says; later reads answer on their own again. */
async function answerReads(page: Page, work: boolean): Promise<void> {
  await page.evaluate((work) => {
    const w = window as unknown as Reads;
    const held = w.__HELD__!;
    w.__HELD__ = undefined;
    w.__READS_WORK__ = work;
    held.forEach((answer) => answer());
  }, work);
}

for (const [read, card, name, sentence] of [
  ['chapterSyncPreview', 'Chapter sync', 'Read what chapter sync found again', /^What chapter sync found could not be read\. The app keeps trying\./],
  ['guideDialogueCues', 'Voices', 'Read again what could not be read', /^Who speaks in the chapter could not be read\. The app keeps trying\./],
  ['tracksDiscover', 'REAPER project', 'Read the project again', /^The REAPER project file could not be read\. The app keeps trying\./],
  // Read for the characters and for who speaks: one message and one Retry for both.
  ['guideEntities', 'Voices', 'Read again what could not be read', /^The characters could not be read\. The app keeps trying\./],
  ['voiceTracksGet', 'Voices', 'Read again what could not be read', /^The voice setup could not be read\. The app keeps trying\./],
] as const) {
  for (const width of [960, 480]) {
    test(`${read} at ${width}: the Retry keeps the keyboard and hands it to its card once the read works (#3850)`, async ({ page }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({ width: 960, height: 640 });
      await page.addInitScript((read) => {
        const w = window as unknown as Reads & { __NARRATION_MOCK_BASE__?: Record<string, () => unknown> } & Record<string, unknown>;
        w.__READS_OUT__ = 0;
        w.__NARRATION_MOCK_OVERRIDES__ = {
          [read]: () => {
            if (w.__READS_WORK__) return w.__NARRATION_MOCK_BASE__![read]!();
            return new Promise((resolve, reject) => {
              const answer = () =>
                w.__READS_WORK__ ? resolve(w.__NARRATION_MOCK_BASE__![read]!()) : reject(new Error('It could not be read from this project.'));
              if (w.__HELD__) return void w.__HELD__.push(answer);
              w.__READS_OUT__ += 1;
              setTimeout(() => {
                w.__READS_OUT__ -= 1;
                answer();
              }, 300);
            });
          },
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
      // Said once the app's own two reads have failed too.
      await expect(said).toBeVisible({ timeout: 25_000 });
      await expect(said.locator('xpath=..').getByRole('button', { name: 'Retry' })).toHaveCount(0);
      await holdReads(page);
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await expect(button).toBeFocused();
      await answerReads(page, false);
      await expect(button).not.toHaveAttribute('aria-busy', 'true');
      await expect(button).toBeFocused();
      // The Retry fits its card, whose own scroll it must not start.
      expect(await region.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await holdReads(page);
      await page.keyboard.press('Enter');
      await expect(button).toHaveAttribute('aria-busy', 'true');
      await answerReads(page, true);
      await expect(button).toHaveCount(0);
      await expect(said).toHaveCount(0);
      await expect(region.locator('[data-after-retry]:focus, [data-after-retry] :focus')).toHaveCount(1);
    });
  }
}
