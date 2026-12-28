// Issue #4045: what is under a read's line stays where it is while the read is out and once it failed (Clean up, the Editing check), and a
// pending Confirm in the track link dialog neither widens nor moves. error-shift.spec.ts compares a page that answered with one that failed;
// these compare the two moments of one failing page.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { goToPage, openEditingCheck } from './drivers/shared';
import { settleFrames, settlePage } from './helpers/settle';

/** Holds `method`'s calls until `window.__REFUSE__` rejects them. */
async function holdCalls(page: Page, method: string): Promise<void> {
  await page.addInitScript((method) => {
    const w = window as unknown as Record<string, unknown>;
    const held: ((error: Error) => void)[] = [];
    w.__REFUSE__ = () => held.splice(0).forEach((reject) => reject(new Error('The file is locked.')));
    w.__NARRATION_MOCK_OVERRIDES__ = { [method]: () => new Promise((_, reject) => held.push(reject)) };
  }, method);
}
const refuse = (page: Page) => page.evaluate(() => (window as unknown as { __REFUSE__: () => void }).__REFUSE__());

async function staysAcrossTheFailure(page: Page, below: Locator, reading: string, unread: string): Promise<void> {
  await page.getByText(reading).waitFor();
  await settleFrames(page);
  const before = await below.boundingBox();
  await refuse(page);
  await page.getByText(unread).waitFor();
  await settleFrames(page);
  expect(await below.boundingBox()).toEqual(before);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 960, height: 640 },
]) {
  test.describe(`${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('Clean up: the settings under the findings stay where they are', async ({ page }) => {
      await holdCalls(page, 'findingsList');
      await page.goto('/');
      await settlePage(page);
      await goToPage(page, 'Editing');
      await page.locator('[data-tchip]').first().waitFor();
      await page.getByRole('button', { name: 'Clean up and effects' }).click();
      await page.getByRole('tab', { name: /^Clean up/ }).click();
      await staysAcrossTheFailure(page, page.locator('#drawer [data-cleanup-actions]'), 'Reading the findings…', 'The findings could not be read.');
    });

    test('Editing check: the gain row under the results stays where it is', async ({ page }) => {
      await holdCalls(page, 'editingCandidates');
      await page.addInitScript(() => {
        const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
        w.__NARRATION_MOCK_OVERRIDES__.stageRecommendations = () => Promise.resolve({ chapters: [] });
      });
      const panel = await openEditingCheck(page, '');
      await staysAcrossTheFailure(page, panel.getByRole('button', { name: /^Match levels/ }), 'Reading the last check…', 'The last check could not be read.');
    });

    test('Editing check: a pending Confirm in the link dialog keeps its box', async ({ page }) => {
      await page.addInitScript(() => {
        (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
          editingStart: () => Promise.resolve({ status: 'refused', reason: 'unmapped', message: 'no track is linked to this chapter' }),
          chapterTrackSet: () => new Promise(() => {}),
        };
      });
      const panel = await openEditingCheck(page, '');
      await panel.getByRole('button', { name: /^Check editing|Check again$/ }).click();
      const dialog = page.getByRole('dialog', { name: 'This chapter can’t be checked yet' });
      await dialog.locator('select').selectOption({ index: 1 });
      const confirm = dialog.getByRole('button', { name: 'Confirm' });
      await settleFrames(page);
      const before = await confirm.boundingBox();
      await confirm.click();
      await expect(confirm).toHaveAttribute('aria-busy', 'true');
      expect(await confirm.boundingBox()).toEqual(before);
    });
  });
}
