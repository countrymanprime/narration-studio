import { expect, test, type Page } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

// #3848: the read after a take says how far it reached. When it fails the figures on screen are from before the take, and the Booth says so, with
// no button, behind "Take saved"; the app reads them again by itself (#5046).
test.use({ viewport: { width: 960, height: 640 } });

type Host = { __fail?: boolean; __NARRATION_MOCK_BASE__: { manuscriptChapters: () => Promise<unknown> } };

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const messages = (page: Page) => page.getByRole('region', { name: 'Messages' });
const stale = (page: Page) => messages(page).getByText('The recorded amount is from before this take.');

/** A take stopped with the read after it failing: "Take saved" and its Undo are in front. */
async function stoppedWithAFailedRead(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const host = window as unknown as Host;
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      manuscriptChapters: async () => {
        if (host.__fail) throw new Error('The manuscript could not be read.');
        return host.__NARRATION_MOCK_BASE__.manuscriptChapters();
      },
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
  await page.evaluate(() => ((window as unknown as Host).__fail = true));
  await stop(page).click();
  await expect(messages(page).getByText('Take saved')).toBeVisible();
  await expect(messages(page).getByRole('button', { name: 'Undo' })).toBeVisible();
}

/** Takes away the messages in front until the one about the recorded amount shows. */
async function reach(page: Page): Promise<void> {
  for (let n = 0; n < 4 && !(await stale(page).isVisible()); n += 1) await messages(page).getByRole('button', { name: 'Dismiss message' }).first().click();
  await expect(stale(page)).toBeVisible();
}

test('a failed read after a take is said behind Take saved, and the app reads it again', async ({ page }) => {
  await stoppedWithAFailedRead(page);
  await reach(page);
  await expect(messages(page).getByRole('button', { name: 'Retry' })).toHaveCount(0);
  await page.evaluate(() => ((window as unknown as Host).__fail = false));
  // The app's own reads come 2 s and 10 s after the failure.
  await expect(stale(page)).toHaveCount(0, { timeout: 15_000 });
});

test('the message goes when the take is undone', async ({ page }) => {
  await stoppedWithAFailedRead(page);
  await messages(page).getByRole('button', { name: 'Undo' }).click();
  await expect(messages(page).getByText(/^Removed the last take/)).toBeVisible();
  // Everything queued behind has its turn once the answer is dismissed; the recorded amount is not among it.
  for (let n = 0; n < 4 && (await messages(page).getByRole('button', { name: 'Dismiss message' }).count()); n += 1)
    await messages(page).getByRole('button', { name: 'Dismiss message' }).first().click();
  await expect(stale(page)).toHaveCount(0);
});

test('the message is gone during the next take', async ({ page }) => {
  await stoppedWithAFailedRead(page);
  await reach(page);
  await pastStartGuard(page);
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await expect(stale(page)).toHaveCount(0);
});

test('the message does not follow out of the Booth', async ({ page }) => {
  await stoppedWithAFailedRead(page);
  await reach(page);
  // The Booth has no navigation rail: the narrator leaves with Back.
  await page.evaluate(() => window.history.back());
  await expect(record(page)).toHaveCount(0);
  await expect(stale(page)).toHaveCount(0);
});
