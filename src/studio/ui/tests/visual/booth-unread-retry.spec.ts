// The Booth's one Retry for what it could not read (#3850): the pickups of a session and the voice the chapter records on. It outlasts the messages, keeps the
// keyboard while the reads fail, and goes with what was missing once they work.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';

type Host = { __down: boolean; __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };

async function open(page: Page) {
  await page.addInitScript(() => {
    const host = window as unknown as Host;
    host.__down = true;
    const read = (answer: unknown) => async () => {
      if (host.__down) throw new Error('The file is in use by another program.');
      return answer;
    };
    const line = { id: 'k1', chapterId: 'none', paragraphId: null, paragraph: null, time: 65, at: null, type: 'misread', script: 'Down the hole', context: '' };
    host.__NARRATION_MOCK_OVERRIDES__ = {
      pickupsList: read({ pickups: [{ ...line, source: 'you', confidence: null, confReason: '', included: true, done: false, waiting: false }], leftOut: [] }),
      boothVoiceGet: read({ outcome: 'selected', trackGuid: '{V01CE-EXTRAS}' }),
    };
  });
  await page.goto('/booth?mockVoiceFolders=1&pickups=k1');
  await settlePage(page);
  await boothChapterReady(page);
}
const again = (page: Page) => page.getByRole('button', { name: 'Read again what could not be read' });
const toasts = (page: Page) => page.locator('[data-toast-stack] > [data-tone="error"]');

for (const width of [1440, 400]) {
  test(`one Retry for the pickups and the voice stays until both are read, ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await expect(again(page)).toHaveCount(1);
    await expect(page.locator('#bvoice')).toContainText('Voice not read');
    if (width > 1280) await expect(page.getByText('The pickups could not be read.', { exact: true })).toBeVisible();
    for (let n = 0; n < 4 && (await toasts(page).count()) > 0; n += 1) await page.getByRole('button', { name: 'Dismiss message' }).first().click();
    await expect(again(page)).toBeVisible();
    await again(page).click();
    await expect(again(page)).not.toHaveAttribute('aria-busy', 'true');
    await expect(again(page)).toBeFocused();
    await page.evaluate(() => ((window as unknown as Host).__down = false));
    await again(page).click();
    await expect(again(page)).toHaveCount(0);
    await expect(toasts(page)).toHaveCount(0);
    await expect(page.locator('#bvoice')).toContainText('Extras');
    await expect(page.locator('[data-pj="k1"]')).toHaveCount(1);
    // Not on nothing, and not on a control that Enter would press.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
  });
}
