import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { clickNav } from './drivers/shared';

// #4326 with #4644: on a chapter with no track, what a screen reader hears after a step is the chapter and then its mark, as one sentence, and quick
// steps say only the last one.
test.use({ viewport: { width: 1440, height: 900 } });

/** Keeps every sentence the app's polite announcer is given, from now on. */
const listen = (page: Page) =>
  page.evaluate(() => {
    const heard: string[] = [];
    (window as unknown as { __heard: string[] }).__heard = heard;
    const announcer = document.querySelector('[data-overlay-announcer]')!;
    new MutationObserver(() => {
      const text = announcer.textContent?.trim();
      if (text) heard.push(text);
    }).observe(announcer, { childList: true, characterData: true, subtree: true });
  });
const heard = (page: Page) => page.evaluate(() => (window as unknown as { __heard: string[] }).__heard);

async function editing(page: Page): Promise<void> {
  await page.clock.install();
  await page.goto('/?mockChapterLink=none');
  await settlePage(page);
  await clickNav(page, 'Editing');
  await page.locator('#noaudio').waitFor();
  // The question that opens on arriving is closed, so the steps start from the page.
  const question = page.getByRole('dialog', { name: /is not linked to a track$/ });
  await question.waitFor();
  await question.getByRole('button', { name: 'Close' }).click();
  await expect(question).toHaveCount(0);
  await page.waitForTimeout(1000);
  await listen(page);
}

for (const steps of [1, 3]) {
  test(`${steps === 1 ? 'a step' : 'three quick steps'} to a chapter with no track say the chapter and then its mark, once`, async ({ page }) => {
    await editing(page);
    // The presses and the app's waits run on the page's clock, so a loaded runner cannot stretch them. In real time a second press could come more than the
    // 500 ms the app waits after the first (`CHAPTER_SAID_AFTER_MS`), or a chapter's track be read after it, and the app then rightly says a sentence more.
    await page.clock.pauseAt(Date.now() + 1_000);
    const next = page.getByRole('button', { name: 'Next chapter' });
    for (let press = 0; press < steps; press += 1) {
      // Not Playwright's click, which waits for frames that a paused clock does not draw.
      await next.dispatchEvent('click');
      await page.clock.runFor(20);
    }
    await page.clock.runFor(2000);
    const said = await heard(page);
    expect(said).toHaveLength(1);
    // From Chapter 1, so every press moved one chapter.
    expect(said[0]).toMatch(new RegExp(`^Chapter ${steps + 1}\\b.*\\. Not linked to a track\\.$`));
  });
}
