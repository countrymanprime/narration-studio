// #4524: the double-press hold is between the times the two keys were PRESSED. A page that stalls after the first press handles the second late; counted from then, the
// second press fell outside the hold and started a take, or stopped the one running.
import { expect, test, type Page } from '@playwright/test';
import { quiet } from './helpers/exitHold';
import { pastStartGuard } from './helpers/startGuard';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

/** Longer than `PICK_HOLD_MS` (500). */
const STALL_MS = 900;
const SECOND_AFTER_MS = 80;

const recording = (page: Page) => page.evaluate(() => Boolean(window.__NARRATION_MOCK_DAW__?.state().recording));

/** Two Enters `SECOND_AFTER_MS` apart, the page busy for `STALL_MS` just after the first. Returns how far apart the two keys were pressed. */
async function doubleEnterAcrossAStall(page: Page): Promise<number> {
  await page.evaluate((stall) => {
    const stamps: number[] = ((window as unknown as { stamps: number[] }).stamps = []);
    // Noted in the capture phase: the app swallows the second press there, so a later listener would not see it.
    window.addEventListener('keydown', (event) => void (event.key === 'Enter' && stamps.push(event.timeStamp)), true);
    // The stall comes once the first press has had its effect (the list closed), as a slow render of what was picked does.
    const stallOnce = (event: KeyboardEvent) => {
      if (event.key !== 'Enter') return;
      window.removeEventListener('keydown', stallOnce, true);
      window.setTimeout(() => {
        const until = performance.now() + stall;
        while (performance.now() < until);
      }, 20);
    };
    window.addEventListener('keydown', stallOnce, true);
  }, STALL_MS);
  await page.keyboard.press('Enter');
  // Real time, not the page's: the second key goes down while the page is busy, and waits there.
  await new Promise((resolve) => setTimeout(resolve, SECOND_AFTER_MS));
  await page.keyboard.press('Enter');
  return page.evaluate(() => {
    const [first, second] = (window as unknown as { stamps: number[] }).stamps;
    return second! - first!;
  });
}

async function openVoiceList(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Voice:/ }).click();
  await page.keyboard.press('ArrowDown');
}

for (const running of [false, true]) {
  test(`a double Enter on the voice list handled late leaves the take ${running ? 'running' : 'stopped'}`, async ({ page }) => {
    await page.goto('/?mockVoiceFolders=1');
    await page.waitForLoadState('networkidle');
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    if (running) {
      await page.keyboard.press('Enter');
      await expect(page.getByText('REC', { exact: true })).toBeVisible();
      await pastStartGuard(page);
    }
    await openVoiceList(page);
    const apart = await doubleEnterAcrossAStall(page);
    // The precondition: the keys were pressed within the hold. Sent apart by a loaded runner, the second is rightly a take press and this test judges nothing.
    expect(apart, 'ms between the two key presses').toBeLessThan(500);
    await quiet(page);
    expect(await recording(page)).toBe(running);
  });
}
