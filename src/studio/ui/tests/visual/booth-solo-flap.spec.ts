// A DAW that goes away and comes back while the Booth records a chapter ends with that chapter soloed (#3428; only while recording since #3670): the restore
// the Booth sent when the DAW went away failed and is owed, and the owed retry must not take off the solo the Booth sets again. Judged by the mock DAW's
// state, not by call counts. A take is started first, since nothing is soloed while the Booth only reads.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });

/** The Booth with a take of the app running: the chapter is soloed then, and only then. */
async function recording(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  expect(await soloed(page)).toBe('');
  await record(page).click();
  await expect(stop(page)).toBeVisible();
}

const soloed = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.soloed().chapterId ?? '');

test('a DAW that goes quiet and answers again leaves the recorded chapter soloed', async ({ page }) => {
  await recording(page);
  await expect.poll(() => soloed(page)).not.toBe('');
  const chapter = await soloed(page);
  await page.evaluate(() => {
    window.__NARRATION_MOCK_DAW__?.refuseNextRestore('REAPER could not unsolo the chapter’s track, so others may stay silent. Unsolo it in REAPER.');
    window.__NARRATION_MOCK_DAW__?.quiet();
  });
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.heartbeat());
  await expect.poll(() => soloed(page)).toBe(chapter);
  await settlePage(page);
  expect(await soloed(page)).toBe(chapter);
});

// The second case of this file, an owed restore sent again when the window gets focus with the narrator on the Script page, is covered by
// hooks/useDawSoloesChapter.test.tsx ('an owed restore is sent again ... when the window gets focus again'). Since #3670 the DAW takes the solo off itself
// at the stop, so a take that ends on a DAW that answers leaves no solo for a refused restore to owe, and a DAW that does not answer changes the Booth's stop
// question, so this page-level flow cannot be reached any more.
