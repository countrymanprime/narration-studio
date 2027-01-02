import { expect, test } from '@playwright/test';
import { settlePage } from './helpers/settle';

// #5046: a play the DAW refuses passes to the app; when the app's clip then fails nothing played, so one dialog says both reasons and no message still claims
// the line "played in the app". Only a browser has the real order of the clip's failure and the press's answer.
test('Pickups / a play that fails in the DAW and in the app is asked about once, with both reasons', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no such file', 'NotSupportedError'));
    (window as unknown as Record<string, unknown>).__NARRATION_MOCK_OVERRIDES__ = {
      dawTransportSync: async () => ({ ok: false, changed: false, undoSteps: 0, message: 'REAPER is busy.', refused: 'REAPER is busy.' }),
    };
  });
  await page.goto('/pickups');
  await settlePage(page);
  await page
    .getByRole('button', { name: /^Hear the original in context/ })
    .first()
    .click();
  const asked = page.getByRole('alertdialog', { name: 'It did not play' });
  await expect(asked).toContainText('REAPER is busy. In the app, the recording for this line could not be played.');
  await expect(page.getByText('Played in the app instead.')).toHaveCount(0);
});
