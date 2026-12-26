import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickNav } from './drivers/shared';

// #4325: the question that links a chapter to its track never opens by itself over a popup the narrator has open, and when that popup closes the keyboard is
// not left behind the question. With motion on: a closing popup is still on the page, and hands the focus back only once it has gone.
test.use({ viewport: { width: 1440, height: 900 }, contextOptions: { reducedMotion: 'no-preference' } });

/** The Booth on a chapter with no track, whose tracks are never read ahead, so its question waits the whole 2.5 s before it may open. */
async function booth(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      chapterTrackMatch: () => new Promise(() => {}),
    };
  });
  await page.goto('/booth?mockReaperState=no_link');
  await page.locator('#brec-link').waitFor();
}

for (const popup of ['Text settings', 'Audio engine'] as const) {
  test(`Booth: the question waits for ${popup} to close, then has the keyboard and closes on Escape`, async ({ page }) => {
    await booth(page);
    const trigger = popup === 'Text settings' ? page.getByRole('button', { name: popup }) : page.getByRole('button', { name: /^Recording setup:/ });
    await trigger.click();
    const open = page.getByRole('dialog').first();
    await open.waitFor();
    const question = page.getByRole('dialog', { name: /is not linked to a track$/ });
    // Past the wait for the tracks: the chip says so no longer, and still nothing has opened over the popup.
    await expect(page.locator('#brec-link')).toContainText('Not linked to a track', { timeout: 10_000 });
    await page.waitForTimeout(500);
    await expect(question).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(question).toBeVisible();
    // The popup's hand-back of the focus has had its time: the keyboard is in the question and Tab stays there.
    await page.waitForTimeout(600);
    const inQuestion = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
    expect(await inQuestion()).toBe(true);
    // One press at a time: past the last control the dialog's focus guard brings the keyboard back a frame later.
    for (let press = 0; press < 6; press += 1) {
      await page.keyboard.press('Tab');
      await expect.poll(inQuestion).toBe(true);
    }
    // A tooltip left by the Tabs takes an Escape for itself until it has gone.
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(question).toHaveCount(0);
  });
}

// Editing judges where the narrator is only once the popup has gone: it gave the keyboard back to its button in the header, so the mark is left and no question
// opens behind the keyboard.
test('Editing: the read lands under Audio engine, and closing it leaves the mark with the keyboard on the button', async ({ page }) => {
  await page.addInitScript(() => {
    type Read = () => Promise<unknown>;
    const late = (name: string): Read => {
      return () =>
        new Promise((resolve) => setTimeout(resolve, 8000)).then(() =>
          (window as unknown as { __NARRATION_MOCK_BASE__: Record<string, Read> }).__NARRATION_MOCK_BASE__[name]!(),
        );
    };
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      chapterTrackMapList: late('chapterTrackMapList'),
      chapterTrackLinks: late('chapterTrackLinks'),
    };
  });
  await page.goto('/?mockChapterLink=none');
  await settlePage(page);
  await clickNav(page, 'Editing');
  await page.getByRole('textbox', { name: 'Script with what was heard', includeHidden: true }).waitFor();
  const engine = page.locator('header').getByRole('button', { name: /^REAPER: / });
  await engine.click();
  const panel = page.getByRole('dialog', { name: 'Audio engine' });
  await panel.waitFor();
  const question = page.getByRole('dialog', { name: /is not linked to a track$/ });
  // The read lands under the panel: the mark arrives behind it, and nothing opens over it.
  await page.locator('#noaudio').waitFor({ state: 'attached', timeout: 20_000 });
  await page.waitForTimeout(500);
  await expect(question).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.waitForTimeout(600);
  await expect(question).toHaveCount(0);
  await expect(engine).toBeFocused();
});
