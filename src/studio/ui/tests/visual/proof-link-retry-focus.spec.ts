import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4737: a track is created from the recording check card and the chapter list cannot be read again just then. Retry takes Link track away, and the
// keyboard ends on the page whether Retry was pressed with the mouse or with Enter.
test.use({ viewport: { width: 1440, height: 900 } });

type Host = { __fail?: boolean; __NARRATION_MOCK_BASE__: { manuscriptChapters: () => Promise<unknown> } };

async function createWithAFailedRead(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as Host;
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      manuscriptChapters: async () => {
        if (host.__fail) throw new Error('The manuscript could not be read.');
        return host.__NARRATION_MOCK_BASE__.manuscriptChapters();
      },
    };
  });
  await page.goto('/proof?chapter=chapter-4');
  await settlePage(page);
  const link = page.getByRole('region', { name: 'Recording check' }).getByRole('button', { name: 'Link track' });
  await link.click();
  await page.evaluate(() => ((window as unknown as Host).__fail = true));
  await page.getByRole('dialog').getByRole('button', { name: 'Create a new track' }).click();
  const retry = page.getByRole('button', { name: 'Retry' });
  await retry.waitFor();
  await expect(link).toBeFocused();
  await page.evaluate(() => ((window as unknown as Host).__fail = false));
  return { link, retry };
}

for (const how of ['the mouse', 'Enter'] as const) {
  test(`Retry pressed with ${how} leaves the keyboard on the page when Link track goes`, async ({ page }) => {
    const { link, retry } = await createWithAFailedRead(page);
    if (how === 'Enter') await retry.press('Enter');
    else await retry.click();
    await expect(link).toHaveCount(0);
    await expect(page.locator('main')).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement?.matches('a, button, input, select, textarea, [tabindex]:not(main)'))).toBe(true);
  });
}
