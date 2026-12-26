import { expect, test } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

// #3848: the read after a take says how far it reached. When it fails the figures on screen are from before the take, and the Booth says so, with Retry.
test.use({ viewport: { width: 1440, height: 900 } });

type Host = { __fail?: boolean; __NARRATION_MOCK_BASE__: { manuscriptChapters: () => Promise<unknown> } };

test('a failed read after a take is said, and Retry reads again', async ({ page }) => {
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
  const record = page.getByRole('button', { name: /^Record$/ });
  await expect(record).toBeEnabled();
  await record.click();
  const stop = page.getByRole('button', { name: /^Stop$/ });
  await expect(stop).toBeVisible();
  await pastStartGuard(page);
  await page.evaluate(() => ((window as unknown as Host).__fail = true));
  await stop.click();
  const said = page.getByRole('region', { name: 'Messages' }).getByText('How far the chapter is recorded could not be read again', { exact: false });
  await expect(said).toBeVisible();
  await page.evaluate(() => ((window as unknown as Host).__fail = false));
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(said).toHaveCount(0);
});
