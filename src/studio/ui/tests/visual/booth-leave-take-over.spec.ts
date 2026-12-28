// The take ends while "Stop recording?" is open (#4770): the question is asked again in the same place about a take that is over, its buttons stay put, no press on its way
// answers it, and no take key starts a take behind it.
import { expect, test, type Page } from '@playwright/test';
import { enterHoldOver } from './helpers/enterHold';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const running = (page: Page) => page.getByRole('alertdialog', { name: 'Stop recording?' });
const endInDaw = (page: Page, undoSteps = 1) => page.evaluate((steps) => window.__NARRATION_MOCK_DAW__?.endTakeInDaw(steps), undoSteps);
const hostCalls = (page: Page, name: string) => page.evaluate((n) => (window.__hostCalls ?? []).filter((call) => call.name === n).length, name);

async function recording(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 700 },
]) {
  test(`asked again as over at ${viewport.width} px: the buttons stay put, a click on the old Stop and leave is not taken, and Leave stops nothing`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await recording(page);
    await page.keyboard.press('Escape');
    await enterHoldOver(running(page));
    const stay = running(page).getByRole('button', { name: 'Keep recording' });
    const stopAndLeave = running(page).getByRole('button', { name: 'Stop and leave' });
    const [wasStay, wasLeave] = [await stay.boundingBox(), await stopAndLeave.boundingBox()];
    await endInDaw(page);
    const over = page.getByRole('alertdialog', { name: 'Leave the Booth for Script?' });
    await expect(over).toBeVisible();
    // The press on its way: where Stop and leave was.
    await page.mouse.click(wasLeave!.x + wasLeave!.width / 2, wasLeave!.y + wasLeave!.height / 2);
    await expect(over).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/booth');
    await expect(over.getByText('The take is saved.', { exact: true })).toBeVisible();
    await expect(over.getByText(/REAPER is recording/)).toBeHidden();
    // The question itself has the focus, no button.
    expect(await over.evaluate((dialog) => dialog.contains(document.activeElement) && document.activeElement?.closest('button') === null)).toBe(true);
    const [isStay, isLeave] = [
      await over.getByRole('button', { name: 'Stay' }).boundingBox(),
      await over.getByRole('button', { name: 'Leave', exact: true }).boundingBox(),
    ];
    expect(isStay!.y).toBeCloseTo(wasStay!.y, 0);
    expect(isLeave!.y).toBeCloseTo(wasLeave!.y, 0);
    expect(isLeave!.x + isLeave!.width).toBeCloseTo(wasLeave!.x + wasLeave!.width, 0);
    // Whatever the take's end said in a toast covers neither answer.
    await expect(page.locator('[data-toast-text]').first()).toBeVisible();
    await enterHoldOver(over);
    for (const name of ['Stay', 'Leave']) await over.getByRole('button', { name, exact: true }).click({ trial: true });
    await over.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe('/script');
    expect(await hostCalls(page, 'readAloudRecordStop')).toBe(0);
  });
}

for (const key of ['Space', 'Enter', 'NumpadEnter', 'Control+Alt+Space']) {
  test(`${key} just after the take ends starts no take behind the question`, async ({ page }) => {
    await recording(page);
    await page.keyboard.press('Escape');
    await expect(running(page)).toBeVisible();
    const starts = await hostCalls(page, 'readAloudRecordStart');
    await endInDaw(page);
    await page.keyboard.press(key);
    const over = page.getByRole('alertdialog', { name: 'Leave the Booth for Script?' });
    await expect(over).toBeVisible();
    await page.keyboard.press(key);
    await enterHoldOver(over);
    await page.keyboard.press(key);
    await expect(over).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    expect(await hostCalls(page, 'readAloudRecordStart')).toBe(starts);
  });
}

test('a take that left nothing says only that it has ended, and Stay stays', async ({ page }) => {
  await recording(page);
  await page.keyboard.press('Escape');
  await expect(running(page)).toBeVisible();
  await endInDaw(page, 0);
  const over = page.getByRole('alertdialog', { name: 'Leave the Booth for Script?' });
  await expect(over.getByText('The take has ended.', { exact: true })).toBeVisible();
  await enterHoldOver(over);
  await over.getByRole('button', { name: 'Stay' }).click();
  await expect(over).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe('/booth');
});

test('asked for another chapter: the question offers Open', async ({ page }) => {
  await recording(page);
  await page.evaluate(() => {
    const state = window.history.state as { idx?: number } | null;
    window.history.pushState({ ...state, idx: (state?.idx ?? 0) + 1 }, '', '/booth?chapter=chapter-2');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
  const asked = page.getByRole('alertdialog').first();
  await expect(asked).toBeVisible();
  await endInDaw(page);
  const over = page.getByRole('alertdialog', { name: 'Open another chapter?' });
  await expect(over.getByText('The take is saved.', { exact: true })).toBeVisible();
  await expect(over.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
});

test('asked at a window close: the question offers Close', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __close: (request: { taking: boolean }) => void; __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      subscribeWindowCloseRequested: (listener: typeof w.__close) => ((w.__close = listener), () => {}),
      windowCloseAnswer: async () => {},
    };
  });
  await recording(page);
  await page.evaluate(() => (window as unknown as { __close: (request: { taking: boolean }) => void }).__close({ taking: true }));
  await expect(running(page)).toBeVisible();
  await endInDaw(page);
  const over = page.getByRole('alertdialog', { name: /^Close .+\?$/ });
  await expect(over.getByText('The take is saved.', { exact: true })).toBeVisible();
  await expect(over.getByRole('button', { name: 'Stay' })).toBeVisible();
});
