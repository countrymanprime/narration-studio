// #4533, #3409: the header's mark for what still runs that no page owns. The fake DAW is not real REAPER.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 960, height: 640 } });
test.setTimeout(60_000);

const LONG_NAME = 'The Extraordinarily Long and Thoroughly Annotated Adventures of Alice in Wonderland, Volume Two';

async function open(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme: theme });
  await page.addInitScript((name) => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown>; __NARRATION_MOCK_BASE__?: Record<string, () => Promise<object>> };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      bootstrap: async () => ({ ...(await w.__NARRATION_MOCK_BASE__!.bootstrap()), projectName: name }),
    };
  }, LONG_NAME);
  await page.goto('/');
  await settlePage(page);
}

const places = async (page: Page) => ({
  daw: await page.locator('[data-engine-chip] button').boundingBox(),
  search: await page.getByRole('button', { name: /^Jump to or run/ }).boundingBox(),
});

/** A take is running and REAPER refuses the stop: "Leave anyway" lands on Script with it still recording. */
async function leaveTakeRecording(page: Page): Promise<void> {
  await goToPage(page, 'Booth');
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() =>
    (window as unknown as { __NARRATION_MOCK_DAW__: { refuseNextRecord: (m: string, w: string) => void } }).__NARRATION_MOCK_DAW__.refuseNextRecord(
      'Disk full.',
      'stop',
    ),
  );
  await page.keyboard.press('Escape');
  await page.getByRole('alertdialog').getByRole('button', { name: /^Stop/ }).click();
  const refused = page.getByRole('alertdialog', { name: /^Could not stop the take$/ });
  await expect(refused).toBeVisible({ timeout: 12_000 });
  // The button ignores a press for a moment after it appears (the second click of a double click).
  await page.waitForTimeout(600);
  await refused.getByRole('button', { name: 'Leave anyway' }).click();
  await page.getByRole('heading', { level: 1, name: 'Script' }).waitFor({ timeout: 10_000 });
}

for (const [width, height] of [
  [360, 500],
  [320, 300],
] as const) {
  test(`the mark leaves the header whole and the project switcher pressable at ${width}x${height}`, async ({ page }) => {
    await open(page, 'light');
    await goToPage(page, 'Script');
    await leaveTakeRecording(page);
    await page.setViewportSize({ width, height });
    await expect(page.locator('header').getByRole('button', { name: 'REAPER is recording' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await page.locator('header').evaluate((header) => header.scrollWidth - header.clientWidth)).toBeLessThanOrEqual(0);
    expect((await page.getByRole('button', { name: /switch project$/ }).boundingBox())!.width).toBeGreaterThanOrEqual(32);
  });
}

for (const [width, height] of [
  [1200, 800],
  [1440, 900],
] as const) {
  test(`the mark moves neither the DAW chip nor Search at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, 'light');
    await goToPage(page, 'Script');
    const before = await places(page);
    await leaveTakeRecording(page);
    await expect(page.locator('header').getByRole('button', { name: 'REAPER is recording' })).toBeVisible();
    await page.waitForTimeout(500);
    expect(await places(page)).toEqual(before);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`the mark shows a take left recording and moves neither the DAW chip nor Search (${theme})`, async ({ page }, info) => {
    await open(page, theme);
    await goToPage(page, 'Script');
    const before = await places(page);
    await leaveTakeRecording(page);
    const mark = page.locator('header').getByRole('button', { name: 'REAPER is recording' });
    await expect(mark).toBeVisible();
    await page.waitForTimeout(500);
    expect(await places(page)).toEqual(before);
    await page.screenshot({ path: info.outputPath(`running-mark-${theme}.png`) });

    // Stop keeps the take, the mark goes, and focus lands on the DAW chip.
    await page.getByRole('button', { name: 'Stop the recording' }).press('Enter');
    await expect(mark).toHaveCount(0, { timeout: 8000 });
    await expect(page.locator('[data-toast-stack]').getByText('Take saved')).toBeVisible();
    await expect(page.locator('[data-engine-chip] button')).toBeFocused();
    expect(await places(page)).toEqual(before);
  });
}
