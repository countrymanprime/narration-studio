// #4524: the double-press hold is between the times the two keys were PRESSED. A page that stalls after the first press handles the second late; counted from then, the
// second press fell outside the hold and started a take, or stopped the one running.
import { expect, test, type Page } from '@playwright/test';
import { quiet } from './helpers/exitHold';
import { pastStartGuard } from './helpers/startGuard';
import { boothChapterReady } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

/** Longer than `PICK_HOLD_MS` (500). */
const STALL_MS = 1_400;

const recording = (page: Page) => page.evaluate(() => Boolean(window.__NARRATION_MOCK_DAW__?.state().recording));

type Stall = 'none' | 'after the first is handled' | 'while the pick is drawn' | 'before the first';

/**
 * Two Enters `gap` ms apart with the page busy for `STALL_MS`: from just after it has handled the first (a slow render of what was picked), or from before the first (a page
 * already frozen, which then handles both together). Returns how far apart the keys were pressed and how long the second waited to be handled.
 */
async function twoEnters(page: Page, gap: number, stall: Stall): Promise<{ apart: number; waited: number; repeat: boolean }> {
  await page.evaluate(
    ([kind, ms]) => {
      const seen: { stamp: number; handled: number; repeat: boolean }[] = ((window as unknown as { seen: typeof seen }).seen = []);
      // Noted in the capture phase: the app swallows the second press there, so a later listener would not see it.
      window.addEventListener(
        'keydown',
        (event) => void (event.key === 'Enter' && seen.push({ stamp: event.timeStamp, handled: performance.now(), repeat: event.repeat })),
        true,
      );
      const busy = () => {
        const until = performance.now() + (ms as number);
        while (performance.now() < until);
      };
      (window as unknown as { stallSoon: () => void }).stallSoon = () => void window.setTimeout(busy, 0);
      if (kind === 'before the first') (window as unknown as { stallSoon: () => void }).stallSoon();
      if (kind !== 'while the pick is drawn') return;
      // Busy the moment the picker starts to close, before the frame that would draw it: a slow draw of what was picked. (The list stops the key's propagation, so a
      // later key listener would never hear it.)
      const closing = new MutationObserver(() => {
        if (seen.length === 0 || !document.querySelector('[data-popover-popup][data-ending-style]')) return;
        closing.disconnect();
        busy();
      });
      closing.observe(document.body, { subtree: true, childList: true, attributes: true });
    },
    [stall, STALL_MS] as const,
  );
  // Real time, not the page's, and nothing awaited between: keys go down while the page is busy, and wait there. Each key comes up before the next goes down, as on a
  // keyboard: `press` sends the key's release only once the page has answered, and a second press sent before that reads as a held key's repeat.
  const press = () => [page.keyboard.down('Enter'), page.keyboard.up('Enter')];
  // Real time: how long the page's zero-delay timer is given to start its busy loop before the next key is sent.
  const BUSY_STARTED_MS = 100;
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  // Already frozen when the first key is sent, so that it waits too and the two are handled together.
  if (stall === 'before the first') await wait(BUSY_STARTED_MS);
  const sent = Date.now();
  const first = press();
  // A slow render of what was picked: it starts once the page has handled the first press.
  if (stall === 'after the first is handled') {
    await Promise.all(first);
    await page.evaluate(() => (window as unknown as { stallSoon: () => void }).stallSoon());
    await wait(BUSY_STARTED_MS);
  }
  await wait(Math.max(0, gap - (Date.now() - sent)));
  await Promise.all([...first, ...press()]);
  return page.evaluate(() => {
    const [one, two] = (window as unknown as { seen: { stamp: number; handled: number; repeat: boolean }[] }).seen;
    return { apart: two!.stamp - one!.stamp, waited: two!.handled - two!.stamp, repeat: two!.repeat };
  });
}

async function openVoiceList(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^Voice:/ }).click();
  await page.keyboard.press('ArrowDown');
}

// The designer's rule (#4524): ignored under 500 ms apart in both states; 700 ms apart and handled together, ignored only while no take runs; 700 ms apart with no stall, both act.
const CASES = [
  { name: 'close together, the page stalling after the first', gap: 80, stall: 'after the first is handled', acts: { stopped: false, running: false } },
  { name: '700 ms apart into one frozen page', gap: 700, stall: 'before the first', acts: { stopped: false, running: true } },
  { name: '700 ms apart, the draw of the pick freezing the page', gap: 700, stall: 'while the pick is drawn', acts: { stopped: false, running: true } },
  { name: '700 ms apart with no stall', gap: 700, stall: 'none', acts: { stopped: true, running: true } },
] as const;

for (const each of CASES) {
  for (const running of [false, true]) {
    const acts = each.acts[running ? 'running' : 'stopped'];
    test(`two Enters on the voice list ${each.name}: the second ${acts ? 'acts' : 'is ignored'}, take ${running ? 'running' : 'stopped'}`, async ({ page }) => {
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
      const { apart, waited, repeat } = await twoEnters(page, each.gap, each.stall);
      // The preconditions: the keys were pressed about `gap` apart (sent further apart by a loaded runner, the test would judge another case), and where the page
      // stalls, the second really waited for it.
      if (each.gap < 500) expect(apart, 'ms between the two key presses').toBeLessThan(500);
      else expect(apart, 'ms between the two key presses').toBeGreaterThan(500);
      expect(repeat, 'the second is a press of its own, not a held key').toBe(false);
      if (each.stall !== 'none') expect(waited, 'ms the second press waited to be handled').toBeGreaterThan(500);
      await quiet(page);
      // A second press that acts starts a take, or stops the one running; an ignored one leaves it as it was.
      expect(await recording(page)).toBe(acts ? !running : running);
    });
  }
}
