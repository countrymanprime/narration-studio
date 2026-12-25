// The leave question follows the DAW while it is open (#3555 item 2): a question that says "REAPER is recording" or "may still be recording" is asked again, in the
// words that are true, when the DAW goes quiet or answers with a take of its own, so Stop and leave never leaves a DAW that records with no stop and no word.
import { expect, test, type Page } from '@playwright/test';
import { enterHoldOver } from './helpers/enterHold';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const daw = (page: Page) => ({
  quiet: () => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.quiet()),
  heartbeat: () => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.heartbeat()),
  startInDaw: () => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.startInDaw()),
  recording: () => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording),
});
const stops = (page: Page) => page.evaluate(() => (window.__hostCalls ?? []).filter((call) => call.name === 'readAloudRecordStop').length);

async function recording(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await expect.poll(() => daw(page).recording()).toBe(true);
  await pastStartGuard(page);
}

test('a take that may still run, then REAPER records a take of its own: the question is asked again as the take the app does not stop, and leaving stops nothing', async ({
  page,
}) => {
  await recording(page);
  await daw(page).quiet();
  await page.keyboard.press('Escape');
  const unconfirmed = page.getByRole('alertdialog', { name: 'Leave for Script?' });
  await expect(unconfirmed).toBeVisible();
  await expect(unconfirmed).toContainText('may still be recording');
  await daw(page).heartbeat();
  // REAPER answered that it was not recording, so the claim on the app's own take is over (#3666); the take it records now is REAPER's.
  await daw(page).startInDaw();
  await expect.poll(() => daw(page).recording()).toBe(true);
  const question = page.getByRole('alertdialog', { name: 'Leave the Booth?' });
  await expect(question.getByRole('button', { name: 'Stay' })).toBeVisible();
  await expect(question).toContainText('The app did not start this take');
  await enterHoldOver(question);
  await question.getByRole('button', { name: 'Leave', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/script');
  expect(await stops(page)).toBe(0);
  expect(await daw(page).recording()).toBe(true);
});

test('a question that says REAPER is recording is asked again, as the unconfirmed one, when the DAW goes quiet', async ({ page }) => {
  await recording(page);
  await page.keyboard.press('Escape');
  const running = page.getByRole('alertdialog', { name: 'Stop recording?' });
  await expect(running).toBeVisible();
  await expect(running).toContainText('REAPER is recording');
  await daw(page).quiet();
  const unconfirmed = page.getByRole('alertdialog', { name: 'Leave for Script?' });
  await expect(unconfirmed).toBeVisible();
  await expect(unconfirmed).not.toContainText('REAPER is recording');
  await expect(unconfirmed.getByRole('button', { name: 'Stay' })).toBeVisible();
  await expect(unconfirmed.getByRole('button', { name: 'Keep recording' })).toHaveCount(0);
});

// A take that ends in the DAW while the question is open, with the DAW answering, keeps the question true: the take is over and nothing "may still be recording".
test('a take ended in the DAW keeps "Stop recording?" and does not say the DAW may still be recording; Stop and leave leaves', async ({ page }) => {
  await recording(page);
  await page.keyboard.press('Escape');
  const running = page.getByRole('alertdialog', { name: 'Stop recording?' });
  await expect(running).toBeVisible();
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.endTakeInDaw());
  await page.waitForTimeout(2500);
  await expect(running).toBeVisible();
  await expect(running).not.toContainText('may still be recording');
  await enterHoldOver(running);
  await running.getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/script');
});

/** A take left running by choice: the stop is refused, "Leave anyway". */
async function leftRunning(page: Page): Promise<void> {
  await recording(page);
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.refuseNextRecord('Disk full.', 'stop'));
  await page.keyboard.press('Escape');
  const running = page.getByRole('alertdialog', { name: 'Stop recording?' });
  await enterHoldOver(running);
  await running.getByRole('button', { name: 'Stop and leave' }).click();
  const refused = page.getByRole('alertdialog', { name: 'Could not stop the take' });
  await expect(refused).toBeVisible();
  // "Leave anyway" ignores a press for its first moment.
  await page.waitForTimeout(500);
  await refused.getByRole('button', { name: 'Leave anyway' }).click();
  await expect.poll(() => page.evaluate(() => window.location.pathname)).toBe('/script');
}

test('a take left running that ends in the DAW ends its listening too (#3452)', async ({ page }) => {
  await leftRunning(page);
  const listeningStops = () => page.evaluate(() => (window.__hostCalls ?? []).filter((call) => call.name === 'teleprompterStop').length);
  expect(await listeningStops()).toBe(0);
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.endTakeInDaw());
  await expect.poll(listeningStops, { timeout: 10_000 }).toBe(1);
});

test("REAPER quiet mid own take, left, back idle, Record in REAPER, Booth reopened: the take is REAPER's and nothing stops it (#3770)", async ({ page }) => {
  await leftRunning(page);
  await daw(page).quiet();
  await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.endTakeInDaw());
  await daw(page).heartbeat();
  await page.waitForTimeout(500);
  await daw(page).startInDaw();
  const before = await stops(page);
  await goToPage(page, 'Booth');
  await expect(page.getByText('REC · REAPER').first()).toBeVisible();
  expect(await stops(page)).toBe(before);
});
