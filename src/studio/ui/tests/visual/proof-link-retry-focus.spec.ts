import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #4737, #5046: a track is created from the recording check card and the chapter list cannot be read again just then. The app reads it again by itself, or the
// page's Retry does. Either takes Link track away, and the keyboard is never left on nothing.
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
  const retry = page.getByRole('button', { name: 'Read again what could not be read' });
  await retry.waitFor();
  await expect(link).toBeFocused();
  return { link, retry };
}

const readsWork = (page: Page) => page.evaluate(() => ((window as unknown as Host).__fail = false));
const onAStop = (page: Page) => page.evaluate(() => document.activeElement?.matches('a, button, input, select, textarea, [tabindex]:not(main)'));

test('the app’s own read again leaves the keyboard on the page when Link track goes', async ({ page }) => {
  const { link } = await createWithAFailedRead(page);
  await readsWork(page);
  await expect(link).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator('main')).toBeFocused();
  await page.keyboard.press('Tab');
  expect(await onAStop(page)).toBe(true);
});

for (const how of ['the mouse', 'Enter'] as const) {
  test(`the page’s Retry pressed with ${how} keeps the keyboard on the page when Link track goes`, async ({ page }) => {
    const { link, retry } = await createWithAFailedRead(page);
    await readsWork(page);
    if (how === 'Enter') await retry.press('Enter');
    else await retry.click();
    await expect(link).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Proof tools' })).toBeFocused();
    await page.keyboard.press('Tab');
    expect(await onAStop(page)).toBe(true);
  });
}
