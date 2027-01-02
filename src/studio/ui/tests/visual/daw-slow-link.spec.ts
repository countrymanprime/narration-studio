// #3752: the narrator must not notice a slow DAW. The mock's link is put on each profile the issue names (`?mockDawLatency=`, src/api/dawLatency.ts, which
// answers what the real host answers at its own wait limits), and each scenario fails when the page waits for the DAW before showing what it already knows,
// shows the saved-project fallback for a DAW that is only slow, loses the lane the narrator chose, or raises an error toast because the DAW is slow.
// A cell that fails today is in KNOWN with what the narrator gets: it is run as an expected failure, so the slice of #3752 that fixes it has to take it out.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { boothChapterReady } from './helpers/viewTop';
import { clickNav, goToPage } from './drivers/shared';
import { raiseToast } from './helpers/raiseToast';
import { controlsUnderToasts } from './helpers/toastQuery';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(120_000);

/** `ms` is the longest one command is held on the profile. */
const PROFILES = [
  { name: '0 ms', text: '0ms', ms: 0 },
  { name: '300 ms', text: '300ms', ms: 300 },
  { name: '1 s', text: '1s', ms: 1_000 },
  { name: '3 s', text: '3s', ms: 3_000 },
  { name: '10 s', text: '10s', ms: 10_000 },
  { name: 'stall then recover', text: 'stall-recover', ms: 8_000 },
] as const;
type Profile = (typeof PROFILES)[number]['name'];

/** What the narrator has on screen "at once": the page answers a press or shows what it knows within this, whatever the DAW is doing. */
const AT_ONCE_MS = 1_500;

/** The cells that fail today, with what the narrator gets (measured on the mock, 2026-11-20, after the host's track list is served stale while it is re-read and the Booth's arm waits as a lane command). Each is an expected failure until its fix lands. */
const KNOWN: Record<string, Partial<Record<Profile, string>>> = {
  'the Booth opens with its voice at once': {
    '10 s': 'the voice shows after 6.5 s',
    'stall then recover': 'the voice shows after 6 s',
  },
  // #3657: the lane itself shows at once on every profile, and since #4355 the take starts on a 10 s link too.
  // #4327 draws a first launch's tools from the saved project, so they are at once on every link; this cell is the line that follows.
  'the engine panel lists the tracks': {
    '10 s': 'the saved-project fallback for a REAPER that is only slow',
  },
};
const known = (scenario: string, profile: Profile) => {
  const why = KNOWN[scenario]?.[profile];
  test.fail(why !== undefined, `#3752, known on a ${profile} link: ${why}`);
};

/** The words that said a slow read had failed (#4303): the tracks line's "REAPER did not answer" and the links read's "not read in time". */
const NOT_ANSWERED = /did not answer|not read in time/;

const voiceButton = (page: Page) => page.getByRole('button', { name: /^Voice:/ });
const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
const stop = (page: Page) => page.getByRole('button', { name: /^Stop$/ });
const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

/** Collects the text of every error toast from the first paint on, so one that came and went is still counted. */
async function collectErrorToasts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen = ((window as unknown as { __errorToasts: string[] }).__errorToasts = [] as string[]);
    const read = () => {
      for (const toast of document.querySelectorAll('[data-toast-stack] > [data-tone="error"] [data-toast-text]')) {
        const text = (toast.textContent ?? '').trim();
        if (text && !seen.includes(text)) seen.push(text);
      }
    };
    new MutationObserver(read).observe(document, { subtree: true, childList: true, characterData: true });
  });
}
const errorToasts = (page: Page) => page.evaluate(() => (window as unknown as { __errorToasts: string[] }).__errorToasts);
const forgetErrorToasts = (page: Page) => page.evaluate(() => void ((window as unknown as { __errorToasts: string[] }).__errorToasts.length = 0));

for (const { name, text, ms } of PROFILES) {
  test.describe(`a DAW link at ${name}`, () => {
    test('the Booth opens with its voice at once', async ({ page }) => {
      known('the Booth opens with its voice at once', name);
      await page.goto(`/?mockVoiceFolders=1&mockDawLatency=${text}`);
      await settlePage(page);
      await goToPage(page, 'Booth');
      await boothChapterReady(page);
      // The voice and Record are what the page already knows (the saved choice, the last arm state): they do not wait for the DAW.
      await expect(voiceButton(page)).toBeVisible({ timeout: AT_ONCE_MS });
      await expect(record(page)).toBeEnabled({ timeout: AT_ONCE_MS });
      await expect(voiceButton(page)).toContainText('Narrator');
    });

    // qa-breaker B2 on b32bfd567: a toast raised while Editing loaded on a slow link kept the spot it was given before the page's controls were drawn, and ended over
    // the takes chip. Once the page has loaded, no toast covers a control.
    for (const size of [
      { width: 1100, height: 700 },
      { width: 1280, height: 720 },
      { width: 1440, height: 900 },
    ]) {
      test(`a toast raised while Editing loads covers no control once it has loaded, ${size.width}x${size.height}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.goto(`/?mockDawLatency=${text}`);
        await settlePage(page);
        await clickNav(page, 'Editing');
        await raiseToast(page, 'The take could not be saved. Try again.');
        await page.waitForTimeout(Math.min(2 * ms + 2_000, 22_000));
        await expect.poll(() => page.evaluate(controlsUnderToasts), { timeout: 3_000 }).toEqual([]);
      });
    }

    test('opening the Booth raises no error', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto(`/?mockVoiceFolders=1&mockDawLatency=${text}`);
      await settlePage(page);
      await goToPage(page, 'Booth');
      await boothChapterReady(page);
      // Long enough for the page's own reads and its arm to come back or reach the host's limits: none of them is the narrator's failure.
      await page.waitForTimeout(Math.min(2 * ms + 1_500, 22_000));
      expect(await errorToasts(page)).toEqual([]);
      await expect(voiceButton(page)).toContainText('Narrator', { timeout: 15_000 });
    });

    test('a lane key shows its lane at once and its take starts', async ({ page }) => {
      known('a lane key shows its lane at once and its take starts', name);
      await collectErrorToasts(page);
      await page.goto('/?mockVoiceFolders=1');
      await settlePage(page);
      await goToPage(page, 'Booth');
      await boothChapterReady(page);
      await expect(voiceButton(page)).toContainText('Narrator');
      await expect(record(page)).toBeEnabled();
      // The link turns slow under a Booth that is up, as it does mid-session; a stall starts here.
      await page.evaluate((profile) => window.__NARRATION_MOCK_DAW_LATENCY__?.(profile), text);
      await forgetErrorToasts(page);
      await page.keyboard.press('Numpad2');
      await expect(voiceButton(page)).toContainText('Extras', { timeout: AT_ONCE_MS });
      // On a link slow enough to see, Record says at once that the key's take is coming.
      if (ms >= 3_000) await expect(main(page)).toHaveAttribute('aria-busy', 'true', { timeout: AT_ONCE_MS });
      // The take starts once the DAW has armed and started (the track list, the arm, the start: each held once), with no error on the way.
      await expect(stop(page)).toBeVisible({ timeout: Math.min(4 * ms + 5_000, 40_000) });
      expect(await dawRecording(page)).toBe(true);
      await expect(voiceButton(page)).toContainText('Extras');
      expect(await errorToasts(page)).toEqual([]);
    });

    // #3657: the lane is shown before the DAW has answered for it, so a Record press meanwhile waits for that answer.
    test('Record pressed while a lane choice is out starts the take on the lane shown', async ({ page }) => {
      known('Record pressed while a lane choice is out starts the take on the lane shown', name);
      await collectErrorToasts(page);
      await page.goto('/?mockVoiceFolders=1');
      await settlePage(page);
      await goToPage(page, 'Booth');
      await boothChapterReady(page);
      await expect(record(page)).toBeEnabled();
      await page.evaluate((profile) => window.__NARRATION_MOCK_DAW_LATENCY__?.(profile), text);
      await forgetErrorToasts(page);
      await voiceButton(page).click();
      await page.getByRole('option', { name: /Extras/ }).click();
      await expect(voiceButton(page)).toContainText('Extras', { timeout: AT_ONCE_MS });
      await record(page).click();
      await expect(stop(page)).toBeVisible({ timeout: Math.min(4 * ms + 5_000, 40_000) });
      expect(await dawRecording(page)).toBe(true);
      await expect(voiceButton(page)).toContainText('Extras');
      expect(await errorToasts(page)).toEqual([]);
    });

    test('Stop ends the take and never says the DAW is not answering', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto('/?mockVoiceFolders=1');
      await settlePage(page);
      await goToPage(page, 'Booth');
      await boothChapterReady(page);
      await expect(record(page)).toBeEnabled();
      await record(page).click();
      await expect(stop(page)).toBeVisible({ timeout: 10_000 });
      expect(await dawRecording(page)).toBe(true);
      // A Stop pressed within a second of the start is taken for a double click and ignored (START_GUARD_MS).
      await page.waitForTimeout(1_200);
      // The link turns slow under a take that is running; a stall starts here.
      await page.evaluate((profile) => window.__NARRATION_MOCK_DAW_LATENCY__?.(profile), text);
      await forgetErrorToasts(page);
      await stop(page).click();
      // The host waits for a stop the DAW has read, so the take ends when the stop lands and nothing says it failed on the way.
      await expect.poll(() => dawRecording(page), { timeout: ms + 5_000 }).toBe(false);
      await expect(record(page)).toBeVisible({ timeout: 5_000 });
      await expect(page.getByText(/not answering|did not confirm/)).toHaveCount(0);
      expect(await errorToasts(page)).toEqual([]);
    });

    test('the engine panel lists the tracks', async ({ page }) => {
      known('the engine panel lists the tracks', name);
      await collectErrorToasts(page);
      await page.goto(`/?mockDawLatency=${text}`);
      await settlePage(page);
      const reaper = page.locator('header').getByRole('button', { name: /^REAPER: / });
      await reaper.waitFor();
      await reaper.click();
      const panel = page.getByRole('dialog', { name: 'Audio engine' });
      await panel.getByRole('region', { name: 'REAPER project' }).waitFor();
      // A first launch has no copy: the saved project paints the tools while the first live read is out (#4327), so they are at once on every link.
      await expect(panel.getByRole('region', { name: 'REAPER tools' })).toBeVisible({ timeout: AT_ONCE_MS + 1_000 });
      const fallback = panel.getByText('REAPER is not answering, so these are the tracks as of the last save.');
      const live = panel.getByText('REAPER’s tracks now, saved or not.');
      // A DAW that is only slow is never reported as not answering: the live list arrives, late at worst.
      await expect(live.or(fallback)).toBeVisible({ timeout: Math.min(ms + 5_000, 20_000) });
      await expect(fallback).toHaveCount(0);
      expect(await errorToasts(page)).toEqual([]);
      // The panel is never blocked by the read.
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0, { timeout: AT_ONCE_MS });
    });

    // #4327: a first launch has no copy of an earlier run, and the saved project paints the tools while the live read is out. Never an expected failure.
    test('the engine panel draws the tools at once on a first launch', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto(`/?mockDawLatency=${text}`);
      await settlePage(page);
      const reaper = page.locator('header').getByRole('button', { name: /^REAPER: / });
      await reaper.waitFor();
      await reaper.click();
      const panel = page.getByRole('dialog', { name: 'Audio engine' });
      await expect(panel.getByRole('region', { name: 'REAPER tools' })).toBeVisible({ timeout: AT_ONCE_MS + 1_000 });
      expect(await errorToasts(page)).toEqual([]);
    });

    // #4303 stage B: the second launch of a project paints from the copy of the first (browser storage), so the tools need not wait for REAPER. The first visit is
    // on a fast link, the link is made slow, and the page is loaded again.
    test('the engine panel lists the tracks on a relaunch', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto('/?mockDawLatency=0ms');
      await settlePage(page);
      await expect(page.getByRole('table', { name: 'Chapter pipeline' })).toBeVisible({ timeout: 20_000 });
      // The copy is written when the browser is idle after the answers; wait for it before the reload.
      await expect
        .poll(() => page.evaluate(() => Object.keys(window.localStorage).some((key) => key.startsWith('narration.chapterTracks.copy.'))), { timeout: 10_000 })
        .toBe(true);
      await page.goto(`/?mockDawLatency=${text}`);
      await settlePage(page);
      await page
        .locator('header')
        .getByRole('button', { name: /^REAPER: / })
        .click();
      const panel = page.getByRole('dialog', { name: 'Audio engine' });
      await panel.getByRole('region', { name: 'REAPER project' }).waitFor();
      await expect(panel.getByRole('region', { name: 'REAPER tools' })).toBeVisible({ timeout: AT_ONCE_MS + 1_000 });
      expect(await errorToasts(page)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0, { timeout: AT_ONCE_MS });
    });

    // #4303: a slow read is not an error. Launching on a slow link says nothing about the DAW's speed on the Production page or in the Engine panel.
    test('launching raises no error toast and no "did not answer" line on Production or the Engine panel', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto(`/?mockDawLatency=${text}`);
      await settlePage(page);
      await expect(page.getByRole('table', { name: 'Chapter pipeline' })).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(Math.min(ms + 2_000, 12_000));
      expect(await errorToasts(page)).toEqual([]);
      await expect(page.getByText(NOT_ANSWERED)).toHaveCount(0);
      await page
        .locator('header')
        .getByRole('button', { name: /^REAPER: / })
        .click();
      const panel = page.getByRole('dialog', { name: 'Audio engine' });
      await panel.getByRole('region', { name: 'REAPER project' }).waitFor();
      await page.waitForTimeout(Math.min(ms + 2_000, 12_000));
      await expect(panel.getByText(NOT_ANSWERED)).toHaveCount(0);
      expect(await errorToasts(page)).toEqual([]);
    });

    test('Check recordings opens', async ({ page }) => {
      await collectErrorToasts(page);
      await page.goto(`/?mockDawLatency=${text}`);
      const table = page.getByRole('table', { name: 'Chapter pipeline' });
      await table.waitFor({ timeout: 20_000 });
      await table.getByRole('row').nth(2).locator('td').nth(1).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Check recordings' }).click();
      const dialog = page.getByRole('dialog', { name: 'Check recordings' });
      await expect(dialog.getByRole('button', { name: /^Check 1 chapter$/ })).toBeEnabled({ timeout: AT_ONCE_MS });
      await page.waitForTimeout(Math.min(ms + 1_000, 9_000));
      await expect(dialog.getByText(/not read in time|not answering/)).toHaveCount(0);
      expect(await errorToasts(page)).toEqual([]);
    });
  });
}

// #4303: the host itself can be busy at launch, so the binding that reads the tracks and the links answers late (`?mockHold=tracks:12s`, src/api/mockApi.ts).
// The page used to give those reads 10 s and then toast an error for a REAPER that had not failed. It now waits, says nothing and fills in when they land.
test.describe('a host that answers its track and link reads 12 s late', () => {
  test('raises no error toast and shows no "did not answer" line, on Production or the Engine panel, and fills in when the reads land', async ({ page }) => {
    await collectErrorToasts(page);
    await page.goto('/?mockHold=tracks:12s');
    await expect(page.getByRole('table', { name: 'Chapter pipeline' })).toBeVisible({ timeout: 20_000 });
    await page
      .locator('header')
      .getByRole('button', { name: /^REAPER: / })
      .click();
    const panel = page.getByRole('dialog', { name: 'Audio engine' });
    await panel.getByRole('region', { name: 'REAPER project' }).waitFor();
    // Past the 10 s the page used to give a read.
    await page.waitForTimeout(11_500);
    expect(await errorToasts(page)).toEqual([]);
    await expect(panel.getByText(NOT_ANSWERED)).toHaveCount(0);
    // The reads land at 12 s and the tracks are listed.
    await expect(panel.getByRole('region', { name: 'REAPER tools' })).toBeVisible({ timeout: 10_000 });
    expect(await errorToasts(page)).toEqual([]);
  });
});

test.describe('a host that holds its track and link reads past what the page waits for', () => {
  // A host that answers after the page has given the read up (60 s): the abandon is silent for every reader, the links' own among them (it once toasted "The read took too long").
  test('a host that answers 61 s late raises no toast when the page gives the read up', async ({ page }) => {
    await collectErrorToasts(page);
    await page.goto('/?mockHold=tracks:61s');
    await expect(page.getByRole('table', { name: 'Chapter pipeline' })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(63_000);
    expect(await errorToasts(page)).toEqual([]);
  });

  // The Booth's voice control is a neutral "Reading tracks…" while the read is out, never the "No voice tracks" warning, and becomes the voice when it lands.
  test('the Booth voice control says it is reading, not that there are no voice tracks, while the host holds the read', async ({ page }) => {
    await collectErrorToasts(page);
    await page.goto('/booth?mockVoiceFolders=1&mockHold=tracks:12s');
    await expect(page.getByRole('button', { name: /Reading tracks/ })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('No voice tracks')).toHaveCount(0);
    await page.waitForTimeout(6_000);
    await expect(page.getByText('No voice tracks')).toHaveCount(0);
    await expect(voiceButton(page)).toBeVisible({ timeout: 30_000 });
    expect(await errorToasts(page)).toEqual([]);
  });
});

// #4303 round 2 (ux-reviewer): the panel's Refresh pressed with the failure's toast up on a slow link drew "Refreshing the tracks…" beside the live toast for the whole read.
// The press takes the toast away when its read starts; the page shows one state until the read ends.
test.describe('the Engine panel Refresh with a failure toast up', () => {
  test('takes the toast away while the slow read is out, and the failure comes back only when it ends', async ({ page }) => {
    await page.goto('/?mockLiveTracks=failing');
    await settlePage(page);
    await page
      .locator('header')
      .getByRole('button', { name: /^REAPER: / })
      .click();
    const panel = page.getByRole('dialog', { name: 'Audio engine' });
    await panel.getByRole('region', { name: 'REAPER project' }).waitFor();
    const toast = page.locator('[data-toast-stack] > [data-tone="error"]').filter({ hasText: 'did not answer' });
    const refresh = panel.getByRole('button', { name: 'Read the tracks from REAPER again' }).first();
    // The first press fails after a good read: the toast stands and the line says the tracks are from the last read.
    await refresh.click();
    await expect(panel.getByText(/^REAPER did not answer · last read \d+ s ago$/)).toBeVisible({ timeout: 20_000 });
    await expect(toast).toHaveCount(1);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('3s'));
    await refresh.click();
    await expect(panel.getByText(/^Refreshing the tracks… · last read \d+ s ago$/)).toBeVisible();
    await expect(toast).toHaveCount(0);
    // The read ends in the same failure: the toast and the line say so again, once.
    await expect(panel.getByText(/^REAPER did not answer · last read \d+ s ago$/)).toBeVisible({ timeout: 15_000 });
    await expect(toast).toHaveCount(1);
  });
});

// #4355: a record start on a slow link is waited for and said to be waiting, never reported as failed; the take key calls it off; a start the DAW
// never confirms is not claimed either way. 4 and 5 s are where Record failed and the DAW recorded anyway.
const START_PROFILES = [
  { text: '0ms', ms: 0 },
  { text: '3s', ms: 3_000 },
  { text: '4s', ms: 4_000 },
  { text: '5s', ms: 5_000 },
  { text: '10s', ms: 10_000 },
  { text: 'stall-recover', ms: 8_000 },
] as const;

/** The Booth, up on a prompt link, then put on `profile` (a stall starts now). */
async function boothOnLink(page: Page, profile: string) {
  await collectErrorToasts(page);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(record(page)).toBeEnabled();
  await page.evaluate((text) => window.__NARRATION_MOCK_DAW_LATENCY__?.(text), profile);
  await forgetErrorToasts(page);
}
const main = (page: Page) => page.locator('#brec');
/** The word the reading is on: it may not move while a take has not started. */
const readingAt = (page: Page) =>
  page.evaluate(() => document.querySelector('[data-highlight="Cursor"]')?.closest('[data-word]')?.getAttribute('data-word') ?? 'the top');
const said = (page: Page, text: RegExp) => page.locator('[data-toast-stack]').getByText(text);

for (const { text, ms } of START_PROFILES) {
  test(`Record on a ${text} link: one take, waited for, and nothing says it failed`, async ({ page }) => {
    await boothOnLink(page, text);
    const began = await readingAt(page);
    await page.keyboard.press('Space');
    // The arm and the start are each held once.
    if (ms >= 3_000) {
      await expect(main(page)).toHaveAttribute('aria-busy', 'true');
      await expect(said(page, /^Waiting for REAPER to start the take\. Press again to call it off\.$/)).toBeVisible({ timeout: 6_000 });
      expect(await readingAt(page)).toBe(began);
    }
    await expect(stop(page)).toBeVisible({ timeout: 3 * ms + 10_000 });
    expect(await dawRecording(page)).toBe(true);
    await expect(said(page, /Waiting for REAPER/)).toHaveCount(0);
    expect(await errorToasts(page)).toEqual([]);
  });
}

test('the take key calls off a start on a 5 s link: the DAW is stopped when it starts, and the take is kept', async ({ page }) => {
  await boothOnLink(page, '5s');
  await page.keyboard.press('Space');
  await expect(main(page)).toHaveAttribute('aria-busy', 'true');
  // Past the second in which a second press is a double tap.
  await page.waitForTimeout(1_500);
  await page.keyboard.press('Space');
  await expect(said(page, /^Take called off\./)).toBeVisible();
  // REAPER records before its answer is back: the top bar says so, the message dismissed or not, and nothing in the bar or the footer moves.
  const tools = page.locator('[data-booth-tools]');
  const pill = tools.getByText('REC · stopping');
  const panel = tools.locator('#brailbtn');
  const before = [await panel.boundingBox(), await main(page).boundingBox()];
  await expect(pill).toBeVisible({ timeout: 30_000 });
  expect([await panel.boundingBox(), await main(page).boundingBox()]).toEqual(before);
  await expect(said(page, /had started the take you called off, so the Booth stopped it\. The short recording is kept in REAPER\./)).toBeVisible({
    timeout: 40_000,
  });
  await expect(pill).toHaveCount(0);
  expect(await dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible();
  expect(await errorToasts(page)).toEqual([]);
});

test('a start the DAW never confirms is said to be unknown with Check again, and the DAW is left stopped', async ({ page }) => {
  // The window where a second footer line pushed Record down.
  await page.setViewportSize({ width: 960, height: 600 });
  await boothOnLink(page, '5s');
  const began = await readingAt(page);
  const button = await main(page).boundingBox();
  await page.keyboard.press('Space');
  // The arm is on its way; the start command meets a link slower than the host waits.
  await page.waitForTimeout(3_000);
  await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('30s'));
  const unknown = said(page, /cannot tell whether REAPER started the take/);
  await expect(unknown).toBeVisible({ timeout: 40_000 });
  expect(await readingAt(page)).toBe(began);
  // The sentence adds no line to the footer: Record does not move under the next press.
  expect(await main(page).boundingBox()).toEqual(button);
  await expect(page.getByText(/did not confirm|not answering/)).toHaveCount(0);
  await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('0ms'));
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(said(page, /^REAPER is not recording now\.$/)).toBeVisible();
  await expect.poll(() => dawRecording(page), { timeout: 30_000 }).toBe(false);
});

test('a voice key while a start is out changes nothing and says so; the take still starts', async ({ page }) => {
  await collectErrorToasts(page);
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(voiceButton(page)).toContainText('Narrator');
  await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('5s'));
  await page.keyboard.press('Space');
  await page.waitForTimeout(1_500);
  await page.keyboard.press('Numpad2');
  await expect(said(page, /^A take is starting\. Choose the voice once it has started\.$/)).toBeVisible();
  await expect(stop(page)).toBeVisible({ timeout: 25_000 });
  expect(await dawRecording(page)).toBe(true);
  await expect(voiceButton(page)).toContainText('Narrator');
});

// The second the double-tap guard takes counts from the key, not from the take the page then starts for it (#5082). That take is asked of the DAW
// one second after the key (#5055), so a call-off then stops it as the DAW answers.
for (const [way, after] of [
  ['a click on the busy Record button', 1_100],
  ['a click on the busy Record button', 1_500],
  ['the take key', 1_100],
] as const) {
  test(`${way} ${after} ms after a voice key calls its take off, and nothing records`, async ({ page }) => {
    await collectErrorToasts(page);
    await page.goto('/?mockVoiceFolders=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect(voiceButton(page)).toContainText('Narrator');
    await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('5s'));
    await page.keyboard.press('Numpad2');
    await page.waitForTimeout(after);
    if (way === 'the take key') await page.keyboard.press('Space');
    else await page.getByRole('button', { name: 'Record, starting. Press to call it off' }).click();
    await expect(said(page, /^Take called off\./)).toBeVisible();
    // The second tap of a double tap starts nothing.
    await page.waitForTimeout(150);
    await page.keyboard.press('Space');
    // Past the start and the stop behind it on this link; nothing records then, and nothing starts after.
    await page.waitForTimeout(12_000);
    await expect.poll(() => dawRecording(page), { timeout: 30_000 }).toBe(false);
    await page.waitForTimeout(3_000);
    expect(await dawRecording(page)).toBe(false);
    await expect(record(page)).toBeVisible();
    expect(await errorToasts(page)).toEqual([]);
  });
}

test('a voice key and then the take key: the message says the take is called off, not that one is starting', async ({ page }) => {
  await page.goto('/?mockVoiceFolders=1');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(voiceButton(page)).toContainText('Narrator');
  await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('10s'));
  await page.keyboard.press('Space');
  await page.waitForTimeout(2_000);
  await page.keyboard.press('Numpad2');
  await expect(said(page, /^A take is starting\. Choose the voice once it has started\.$/)).toBeVisible();
  await page.keyboard.press('Space');
  await expect(said(page, /^Take called off\./)).toBeVisible({ timeout: 1_000 });
});

test('Stop and leave on a 10 s link: the called-off start is said until it is answered, and Record stays busy', async ({ page }) => {
  await collectErrorToasts(page);
  await boothOnLink(page, '10s');
  await page.keyboard.press('Space');
  await page.waitForTimeout(2_000);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /Stop and leave/ }).click();
  await expect(said(page, /^Take called off\. If REAPER starts it, the Booth stops it\.$/)).toBeVisible({ timeout: 15_000 });
  // Not goToPage: it waits for a button named Record, which this one is not until the start is answered.
  await clickNav(page, 'Booth');
  await expect(main(page)).toHaveAttribute('aria-busy', 'true');
  await expect(main(page)).toHaveAccessibleName('Record, called off');
  await expect(said(page, /so the Booth stopped it\. The short recording is kept in REAPER\./)).toBeVisible({ timeout: 60_000 });
  expect(await dawRecording(page)).toBe(false);
  await expect(record(page)).toBeVisible();
  expect(await errorToasts(page)).toEqual([]);
});

// Rule (a) with #3657: the first press starts a take once the voice lands, and a further one more than a second later calls it off.
for (const how of ['two Space presses', 'two Record clicks'] as const) {
  test(`${how} while a lane choice is out on a 3 s link end with no take`, async ({ page }) => {
    await collectErrorToasts(page);
    await page.goto('/?mockVoiceFolders=1');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await expect(record(page)).toBeEnabled();
    await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('3s'));
    await voiceButton(page).click();
    await page.getByRole('option', { name: /Extras/ }).click();
    await expect(voiceButton(page)).toContainText('Extras');
    // A key at the same instant as the click that picked the voice is that gesture, not a take key.
    await page.waitForTimeout(300);
    const press = () => (how === 'two Space presses' ? page.keyboard.press('Space') : main(page).click());
    await press();
    await expect(main(page)).toHaveAttribute('aria-busy', 'true');
    await page.waitForTimeout(1_200);
    await press();
    await expect(said(page, /^Take called off\./)).toBeVisible();
    await page.waitForTimeout(12_000);
    expect(await dawRecording(page)).toBe(false);
    await expect(record(page)).toBeVisible();
    expect(await errorToasts(page)).toEqual([]);
  });
}
