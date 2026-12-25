// A stopped take never restarts by a double click on Stop (#3633): Stop and Record are one button, so the second click lands on the Record that takes Stop's
// place. Judged by the host calls and the DAW's state, with the exact sequence the owner's report gave (`?mockCallLog=1` records every host call).
import { expect, test, type Page } from '@playwright/test';
import { pastStartGuard, slowPageClock } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const takeCalls = (page: Page) =>
  page.evaluate(() => (window.__hostCalls ?? []).map((call) => call.name).filter((name) => /^readAloudRecord(Start|Stop)$/.test(name)));
const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

async function takeRunning(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
}

test('a double click on Stop stops the take once and does not start another', async ({ page }) => {
  await takeRunning(page);
  await stop(page).dblclick();
  await expect.poll(() => dawRecording(page)).toBe(false);
  await page.waitForTimeout(1500);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible();
  await expect(stop(page)).toHaveCount(0);
});

test('Enter pressed three times on Stop stops the take once and does not start another', async ({ page }) => {
  await takeRunning(page);
  await stop(page).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1500);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
});

test('Enter held on Stop acts once: one stop, and no take is started by the key repeating', async ({ page }) => {
  await takeRunning(page);
  await stop(page).focus();
  // A held key repeats its keydown; the button turns each into a click. Six repeats over three seconds, past the guard's window more than once.
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(500);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(1200);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
  expect(await dawRecording(page)).toBe(false);
});

test('Record works again a moment after a stop', async ({ page }) => {
  await slowPageClock(page); // so a wait in real time shorter than the guard fails here, not only in the nightly slowed-clock run (#4489)
  await takeRunning(page);
  await stop(page).click();
  await expect.poll(() => dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible(); // the guard counts from here at the latest: the button is Record again once the stop is marked
  await pastStartGuard(page); // a Record press inside STOP_GUARD_MS of the stop is ignored, on the page's clock
  await record(page).click();
  await expect.poll(() => dawRecording(page)).toBe(true);
  expect(await takeCalls(page)).toEqual(['readAloudRecordStart', 'readAloudRecordStop', 'readAloudRecordStart']);
});
