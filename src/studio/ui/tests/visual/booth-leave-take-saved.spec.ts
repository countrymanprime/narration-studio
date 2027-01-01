// After "Stop and leave" the take is told as saved, with its Undo, on the page the narrator lands on, for the toast's whole life (#3529). The question names the page the move
// goes to, by the rail's name.
import { expect, test, type Page } from '@playwright/test';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { goToPage } from './drivers/shared';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(60_000);

const record = (page: Page) => page.getByRole('button', { name: /^Record$/, includeHidden: true });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const question = (page: Page) => page.getByRole('alertdialog', { name: /^Stop recording\?$/ });
// The drawn toast's text: a toast that waits behind another is also read out from a screen-reader-only line (`data-toast-announce`).
const saved = (page: Page) => page.locator('[data-toast-text]', { hasText: /^Take saved$/ });

async function recording(page: Page): Promise<void> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
}

const exits = [
  { via: 'Escape', path: '/script', page: 'Script', go: (page: Page) => page.keyboard.press('Escape') },
  { via: 'Ctrl+,', path: '/settings', page: 'Settings', go: (page: Page) => page.keyboard.press('Control+Comma') },
  {
    via: 'the jump menu',
    path: '/proof',
    page: 'Proof',
    go: async (page: Page) => {
      await page.keyboard.press('Control+KeyK');
      await page.getByRole('combobox', { name: 'Jump menu' }).fill('Go to Proof');
      await page.keyboard.press('Enter');
    },
  },
] as const;

for (const exit of exits) {
  test(`Stop and leave by ${exit.via} names ${exit.page}, and "Take saved" with Undo is on ${exit.page} for its whole life`, async ({ page }) => {
    await recording(page);
    await exit.go(page);
    await expect(question(page)).toContainText(`Leaving the Booth for ${exit.page} stops it and saves the take.`);
    await question(page).getByRole('button', { name: 'Stop and leave' }).click();
    await expect.poll(() => new URL(page.url()).pathname).toBe(exit.path);
    await expect(saved(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
    // Still there after the move settled and the page drew, not a flash of it.
    await page.waitForTimeout(2500);
    await expect(saved(page)).toBeVisible();
  });
}

test('Undo on the toast, from the page landed on, takes the take back', async ({ page }) => {
  await recording(page);
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Stop and leave' }).click();
  await expect(saved(page)).toBeVisible();
  const calls = () => page.evaluate(() => (window as unknown as { __hostCalls?: { name: string }[] }).__hostCalls?.map((call) => call.name) ?? []);
  const before = (await calls()).filter((name) => /undo/i.test(name)).length;
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(saved(page)).toHaveCount(0);
  await expect.poll(async () => (await calls()).filter((name) => /undo/i.test(name)).length).toBeGreaterThan(before);
});

test('the toast goes at the next move: it outlives only the one it came with', async ({ page }) => {
  await recording(page);
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Stop and leave' }).click();
  await expect(saved(page)).toBeVisible();
  await goToPage(page, 'Proof');
  await expect(saved(page)).toHaveCount(0);
});

// A pickup session (opened from Pickups with "Open in Booth at this line"). Its Undo takes back the marks, then the take (#3545): the marks are the newer journal entry, and asking
// for the take first was refused every time.
const railPickups = (page: Page) =>
  page
    .locator('aside:visible')
    .first()
    .getByRole('button', { name: /^Pickups(, \d+)?$/ });
// The rail's button is named "Pickups, 3", or "Pickups" with nothing open.
const openCount = async (page: Page) => Number((await railPickups(page).ariaSnapshot()).match(/Pickups, (\d+)/)?.[1] ?? 0);
const marked = (page: Page) => page.getByText(/^Take saved · 1 pickup marked recorded$/);
const undone = (page: Page) => page.locator('[data-toast-text]', { hasText: /^Removed the last take in .+\. 1 pickup is open again\.$/ });

async function pickupTake(page: Page): Promise<number> {
  await page.goto('/?mockCallLog=1');
  await settlePage(page);
  await railPickups(page).click();
  const open = await openCount(page);
  await page.getByRole('region', { name: 'Pickups' }).getByRole('button', { name: 'Open in Booth at this line' }).first().click();
  await page
    .getByText(/^Pickups · (\d+ of \d+ left|all \d+ done|1 left|1 done)$/)
    .first()
    .waitFor();
  await record(page).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
  await page.waitForTimeout(2500);
  return open;
}

test('Stop and leave in a pickup session, then Undo on the Pickups page, opens the line in its row and on the rail', async ({ page }) => {
  const open = await pickupTake(page);
  await page.keyboard.press('Escape');
  await expect(question(page)).toContainText('Leaving the Booth for Pickups stops it and saves the take.');
  await question(page).getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pickups');
  await expect(marked(page)).toBeVisible();
  const recorded = page.getByRole('region', { name: 'Pickups' }).getByText('Recorded', { exact: true });
  await expect(recorded).toHaveCount(1);
  await expect.poll(() => openCount(page)).toBe(open - 1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(undone(page)).toBeVisible();
  await expect(recorded).toHaveCount(0);
  await expect.poll(() => openCount(page)).toBe(open);
});

test('a plain Stop in a pickup session, then Undo, removes the take and opens the line, in the session and after it', async ({ page }) => {
  const open = await pickupTake(page);
  const session = page.getByRole('heading', { name: /^Pickups · (\d+ of \d+ left|all \d+ done|1 left|1 done)$/ });
  const before = (await session.textContent()) ?? '';
  await stop(page).click();
  await expect(marked(page)).toBeVisible();
  await expect(session).not.toHaveText(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(undone(page)).toBeVisible();
  await expect(session).toHaveText(before);
  // The Booth draws no rail: the count is read where the narrator goes next.
  await page.keyboard.press('Escape');
  await expect.poll(() => new URL(page.url()).pathname).toBe('/pickups');
  await expect.poll(() => openCount(page)).toBe(open);
});

// qa-breaker B1 (#3529): the passage map's run is written between the stop and the move. With it taking 6 s (longer than a toast lives), "Take saved" with Undo must still be
// on the page landed on: it is raised at the move, so its clock starts there. Class guard: what is promised for the next page is raised at the move, not before an awaited step.
test('Take saved is on the page landed on when the passage map write takes 6 seconds', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
    w.__NARRATION_MOCK_OVERRIDES__ = Object.assign(w.__NARRATION_MOCK_OVERRIDES__ ?? {}, {
      passageMapRecordRun: async () => {
        await new Promise((resolve) => setTimeout(resolve, 6000));
      },
    });
  });
  await recording(page);
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/script');
  await expect(saved(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.waitForTimeout(2500);
  await expect(saved(page)).toBeVisible();
});

// ux-reviewer and qa-breaker on the B1 fix (N1): REAPER's transport says the take ended, and its stop reply trails by 2.5 s, more than the leave's 1.5 s grace. The move does not wait
// for the reply, so "Take saved" with Undo is raised when the reply comes, on the page landed on, and is not held for good.
test("Take saved is on the page landed on when REAPER's stop reply trails its transport by 2.5 seconds", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown>; __NARRATION_MOCK_DAW__: { record: (what: string) => unknown } };
    w.__NARRATION_MOCK_OVERRIDES__ = Object.assign(w.__NARRATION_MOCK_OVERRIDES__ ?? {}, {
      readAloudRecordStop: async () => {
        w.__NARRATION_MOCK_DAW__.record('stop');
        await new Promise((resolve) => setTimeout(resolve, 2500));
        return { outcome: 'stopped', undoPoints: 1, message: '' };
      },
    });
  });
  await recording(page);
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await question(page).getByRole('button', { name: 'Stop and leave' }).click();
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 20_000 }).toBe('/script');
  await expect(saved(page)).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
});

// Walkthrough of b32bfd567 on #4253 (B1), owner rule: the take keys are the take's in the Booth. F6 to "Take saved", then Space for the next take, pressed Undo and
// removed the take. Now the key starts the next take, and the take is kept; Undo is pressed with the pointer or the Undo key.
for (const key of ['Space', 'Enter']) {
  test(`F6 to Take saved, then ${key}, starts the next take and keeps the last one`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 400 });
    await recording(page);
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible({ timeout: 8000 });
    await expect(saved(page)).toBeVisible();
    await page.keyboard.press('F6');
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('[data-toast-region]') !== null)).toBe(true);
    await pastStartGuard(page);
    await page.keyboard.press(key);
    await expect(stop(page)).toBeVisible({ timeout: 8000 });
    await expect(page.locator('[data-toast-region]').getByText('Removed the last take')).toHaveCount(0);
  });
}
