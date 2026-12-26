import { expect, test, type Page } from '@playwright/test';
import { openSettings } from './drivers/shared';
import { enterHoldOver } from './helpers/enterHold';
import { settlePage } from './helpers/settle';

// #4769: a window close comes unasked, so an open popover or menu would lie over its question. They close first, as their own Escape would.

type Host = { __close: (request: { taking: boolean }) => void; __answers: boolean[] };

/** The host's side of a close: `request` sends it, `answers` is what the page answered. */
async function imitateHost(page: Page, keepOverrides = false): Promise<{ request: (taking: boolean) => Promise<void>; answers: () => Promise<boolean[]> }> {
  await page.addInitScript((keep) => {
    const w = window as unknown as Host & { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
    w.__answers = [];
    w.__NARRATION_MOCK_OVERRIDES__ = {
      ...(keep ? w.__NARRATION_MOCK_OVERRIDES__ : {}),
      subscribeWindowCloseRequested: (listener: Host['__close']) => ((w.__close = listener), () => {}),
      windowCloseAnswer: async (close: boolean) => void w.__answers.push(close),
    };
  }, keepOverrides);
  await page.setViewportSize({ width: 960, height: 640 });
  return {
    request: (taking) => page.evaluate((t) => (window as unknown as Host).__close({ taking: t }), taking),
    answers: () => page.evaluate(() => (window as unknown as Host).__answers),
  };
}

const popups = (page: Page) => page.locator('[data-popover-popup], [role="menu"]');

/** The question is up with nothing over it: every button is the topmost thing at its middle. Escape then keeps the window. */
async function answersKeep(page: Page, name: string, answers: () => Promise<boolean[]>): Promise<void> {
  const question = page.getByRole('alertdialog', { name });
  await expect(question).toBeVisible();
  await expect(popups(page)).toHaveCount(0);
  for (const button of await question.getByRole('button').all()) await button.click({ trial: true });
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  expect(await answers()).toEqual([false]);
}

async function takeInBooth(page: Page): Promise<void> {
  await page.goto('/booth');
  await settlePage(page);
  const record = page.getByRole('button', { name: /^Record$/ });
  await record.and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  await record.click();
  await page.getByRole('button', { name: /^Stop$/ }).waitFor();
}

test('a bookmark editor closes and saves before the close asks about the take', async ({ page }) => {
  const host = await imitateHost(page);
  await takeInBooth(page);
  await page.keyboard.press('b');
  const ribbon = page.locator('[data-bmk-margin] [data-bm]').first();
  await ribbon.click();
  const editor = page.getByRole('dialog', { name: 'Edit bookmark' });
  await editor.getByRole('textbox', { name: 'Note' }).fill('Breathe before this line.');
  await host.request(true);
  await answersKeep(page, 'Stop recording?', host.answers);
  await ribbon.click();
  await expect(editor.getByRole('textbox', { name: 'Note' })).toHaveValue('Breathe before this line.');
});

test('Text settings closes before the close asks about the take, and the focus goes back to its button', async ({ page }) => {
  const host = await imitateHost(page);
  await takeInBooth(page);
  const trigger = page.getByRole('button', { name: 'Text settings' });
  await trigger.click();
  await expect(popups(page)).toHaveCount(1);
  await host.request(true);
  await answersKeep(page, 'Stop recording?', host.answers);
  await expect(trigger).toBeFocused();
});

test('the chapter list closes before the close asks', async ({ page }) => {
  const host = await imitateHost(page);
  await page.goto('/booth');
  await settlePage(page);
  await page.getByRole('button', { name: /^Chapter: .*Change chapter$/ }).click();
  await expect(popups(page)).toHaveCount(1);
  // The chapter list is off during a take; the host's word that it holds one is enough for the question.
  await host.request(true);
  await answersKeep(page, 'Stop recording?', host.answers);
});

test('an open popup closes before the close asks about unsaved text', async ({ page }) => {
  const host = await imitateHost(page);
  await page.goto('/');
  await settlePage(page);
  await openSettings(page, 'Speech to text');
  await page.locator('[data-row="stt.rules"]').getByLabel('Share of each paragraph that must be read', { exact: false }).first().fill('0.7');
  await page.locator('main [aria-haspopup="dialog"]').first().click();
  await expect(popups(page)).toHaveCount(1);
  await host.request(false);
  await answersKeep(page, 'Unsaved changes', host.answers);
});

// Ruling 5: the take's question and the unsaved-text one are never both up.
test('a close over an open Unsaved changes question asks about the take alone, and a second press over the text question adds nothing', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
    // REAPER refuses every stop, so the take is left running and the close goes on with Close anyway.
    w.__NARRATION_MOCK_OVERRIDES__ = { readAloudRecordStop: async () => ({ outcome: 'refused', reason: 'busy', message: 'REAPER is busy.' }) };
  });
  // After the host's side, which replaces the overrides: this adds to them.
  const host = await imitateHost(page, true);
  await takeInBooth(page);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await enterHoldOver(page.getByRole('alertdialog'));
  await page.getByRole('button', { name: 'Stop and leave' }).click();
  await expect(page.getByRole('alertdialog', { name: 'Could not stop the take' })).toBeVisible();
  await enterHoldOver(page.getByRole('alertdialog'));
  await page.getByRole('button', { name: 'Leave anyway' }).click();
  await openSettings(page, 'Speech to text');
  await page.locator('[data-row="stt.rules"]').getByLabel('Share of each paragraph that must be read', { exact: false }).first().fill('0.7');
  await page.getByRole('button', { name: /, switch project$/ }).click();
  const unsaved = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  await expect(unsaved).toBeVisible();

  await host.request(true);
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  const take = page.getByRole('alertdialog', { name: 'Stop recording?' });
  await take.getByRole('button', { name: 'Stop and close' }).click();
  await expect(page.getByRole('button', { name: 'Close anyway' })).toBeVisible();
  await enterHoldOver(page.getByRole('alertdialog'));
  await page.getByRole('button', { name: 'Close anyway' }).click();
  await expect(unsaved).toBeVisible();
  await host.request(true);
  await page.waitForTimeout(500);
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await expect(unsaved).toBeVisible();
});
