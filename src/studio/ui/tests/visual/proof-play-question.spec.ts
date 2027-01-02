// #5046: a play that did nothing is asked about in a dialog, and never over the note being written: not on the press that leaves the note's box (it would be
// lost under the question), and not on top of another question.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';

test.use({ viewport: { width: 1280, height: 800 } });

/**
 * Presses Hear it on a play that fails 300 ms later, and starts a reply to the note. The page's clock is paused, so the quiet that brings the question
 * passes only when a test runs it: on a busy machine the real 1.5 s could pass between two of the test's own steps (#5172).
 */
async function typeWhileItFails(page: Page) {
  await page.clock.install();
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => new Promise((_, reject) => setTimeout(() => reject(new DOMException('no', 'NotSupportedError')), 300));
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      findingsLoop: async () => ({ outcome: 'refused', reason: 'failed', message: 'REAPER could not play it.' }),
    };
  });
  await page.goto('/proof?chapter=chapter-1');
  await settlePage(page);
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await page.getByRole('button', { name: /^Hear it/ }).click();
  const box = page.getByRole('textbox', { name: 'Add a note' });
  await box.click();
  await box.pressSequentially('Check the stress.');
  // The play fails with the note half written.
  await page.clock.runFor(500);
  return box;
}

const question = (page: Page) => page.getByRole('alertdialog', { name: 'It did not play' });

test('the press on Add note is not taken by the question, which comes once things are quiet', async ({ page }) => {
  await typeWhileItFails(page);
  await expect(question(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Add note', exact: true }).click();
  await page.clock.runFor(500);
  await expect(page.locator('[data-message]').filter({ hasText: 'Check the stress.' })).toHaveCount(1);
  await page.clock.runFor(3_000);
  await expect(question(page)).toBeVisible();
});

test('Esc with an unsaved note asks one thing at a time', async ({ page }) => {
  const box = await typeWhileItFails(page);
  await box.press('Escape');
  await page.clock.runFor(100);
  const leaving = page.getByRole('alertdialog', { name: 'Unsaved changes' });
  await expect(leaving).toBeVisible();
  await page.clock.runFor(2_500);
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await leaving.getByRole('button', { name: 'Keep editing' }).click();
  await page.clock.runFor(3_000);
  await expect(question(page)).toBeVisible();
});
