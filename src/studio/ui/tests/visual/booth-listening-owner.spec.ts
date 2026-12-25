// #3320: the stop side of a Record press has a limit, and a listening session is let go only by the press that owns it. The host's calls are held or
// refused through the mock's overrides (`__NARRATION_MOCK_OVERRIDES__`); the fake DAW is not real REAPER.
import { expect, test, type Page } from '@playwright/test';
import { settlePage } from './helpers/settle';
import { showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { pastStartGuard, slowPageClock } from './helpers/startGuard';

test.use({ viewport: { width: 1440, height: 900 } });
test.setTimeout(90_000);

type Calls = { stops: number; listeningStops: number; listeningStarts: number };
// Busy during a start, the button says so in its name (#4355).
const record = (page: Page) => page.getByRole('button', { name: /^Record(, starting\. Press to call it off)?$/, includeHidden: true });
// Records the text of everything added to the page from now on, with the time since this call: a toast a press raised and that has gone by the time a failed wait is read is still there.
const watchAddedText = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __added: string[] }).__added = seen;
    const from = Date.now();
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          const text = (node.textContent ?? '').trim();
          if (text && seen.length < 40) seen.push(`+${Date.now() - from}ms ${text.slice(0, 160)}`);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  });
// What a failed wait on the Record button found: the host's stop count, the main button's label and state, and every notice and dialog on the page.
const whatThePageShows = async (page: Page): Promise<string> => {
  const read = page.evaluate(() => {
    const main = document.getElementById('brec');
    return {
      stops: (window as unknown as { __calls: Calls }).__calls.stops,
      added: (window as unknown as { __added?: string[] }).__added ?? [],
      button: main ? `"${main.textContent?.trim()}" aria-disabled=${main.getAttribute('aria-disabled')}` : 'no #brec button',
      notices: [...document.querySelectorAll('[role="alert"], [role="status"], [role="alertdialog"], [role="dialog"], #brec-why')]
        .map((node) => node.textContent?.trim())
        .filter(Boolean),
    };
  });
  // A page that no longer answers must not swallow the failure this describes: give up after 3 s.
  const gaveUp = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000));
  const seen = await Promise.race([read, gaveUp]).catch(() => null);
  if (!seen) return 'The page did not answer when asked what it showed.';
  return `The page showed: host stops=${seen.stops}; main button ${seen.button}; notices ${JSON.stringify(seen.notices)}; text added since the click ${JSON.stringify(seen.added)}`;
};
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: Calls }).__calls);

async function openBooth(page: Page, overrides: 'stopNeverAnswers' | 'listeningStartLate' | 'listeningStartPastLimit'): Promise<void> {
  await page.addInitScript((which) => {
    const w = window as unknown as { __calls: Calls; __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
    w.__calls = { stops: 0, listeningStops: 0, listeningStarts: 0 };
    const map: Record<string, unknown> = {
      teleprompterStop: async () => void (w.__calls.listeningStops += 1),
    };
    if (which === 'stopNeverAnswers') {
      // The microphone is refused, so the take is dropped; the DAW's stop of it never answers.
      map.teleprompterStart = async () => {
        w.__calls.listeningStarts += 1;
        throw new Error('The microphone is in use by another application.');
      };
      map.readAloudRecordStop = () => {
        w.__calls.stops += 1;
        return new Promise(() => {});
      };
    } else {
      // Late by 3 s, or past the press's 45 s limit (the host's own limit is shorter, but a slow model load must not leave a session behind).
      const after = which === 'listeningStartLate' ? 3000 : 55_000;
      map.teleprompterStart = () => {
        w.__calls.listeningStarts += 1;
        return new Promise((resolve) => setTimeout(() => resolve({ status: 'started' }), after));
      };
    }
    w.__NARRATION_MOCK_OVERRIDES__ = map;
  }, overrides);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await showChapterTop(page);
}

test('the stop of a take whose listening failed ends at its limit with a sentence, and Stop stays for the take that still records', async ({ page }) => {
  await openBooth(page, 'stopNeverAnswers');
  await page.keyboard.press('Space');
  await expect(page.getByText(/The take could not be stopped: REAPER did not answer in time/).first()).toBeVisible({ timeout: 32_000 });
  // The DAW never answered the stop and still says it records on this lane: a non-answer keeps the claim, so the take is still the narrator's to stop
  // (Record would only be refused). The press is not left busy.
  const stop = page.getByRole('button', { name: /^Stop$/ });
  await expect(stop).toBeVisible();
  await expect(stop).not.toHaveAttribute('aria-busy', 'true');
  await expect(record(page)).toHaveCount(0);
  expect((await calls(page)).stops).toBe(1);
});

test('a press that is stopped while its listening is starting lets that session go, and the next press starts its own', async ({ page }) => {
  await openBooth(page, 'listeningStartLate');
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  // Past the start guard (a Stop within a moment of the start is ignored as a double tap), before the listening answers at 3 s.
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await calls(page)).listeningStops, { timeout: 8000 }).toBeGreaterThanOrEqual(1);
  await expect(record(page)).toBeVisible({ timeout: 8000 });
  await pastStartGuard(page);
  await page.keyboard.press('Space');
  await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBe(2);
});

// Break found by QA: the start answers ok after the press's limit and the press was stopped or left meanwhile. The session that comes up then has
// nobody else to stop it, so the late answer must be stopped (a stop sent earlier reached a host that was not listening yet).
for (const how of ['Stop', 'Stop and leave'] as const) {
  test(`a listening start that answers after its limit for a press the narrator ended with ${how} is stopped when it answers`, async ({ page }) => {
    test.setTimeout(120_000);
    await openBooth(page, 'listeningStartPastLimit');
    // The page clock runs the press's 45 s limit and the mock's 55 s answer in order, without waiting for them.
    await page.clock.install();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(1500);
    if (how === 'Stop') {
      await page.keyboard.press('Space');
    } else {
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Stop and leave/ }).click();
    }
    await page.clock.runFor(50_000);
    const before = (await calls(page)).listeningStops;
    // The start answers at 55 s.
    await page.clock.runFor(6000);
    await expect.poll(async () => (await calls(page)).listeningStops, { timeout: 15_000 }).toBeGreaterThan(before);
  });
}

// Break 3 (QA recheck): a press that joins a session another press is still starting waits for it. Left, or the chapter changed, while it waits, the session
// that then comes up has nobody else to stop it. The mock host here keeps one session like the real one: a stop while it is starting is a no-op that answers OK
// (service.go: the session has no child process yet), and the start answers ok at 20 s.
type Host = { state: string; effectiveStops: number };
async function openJoinerBooth(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __host: Host; __calls: Calls; __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
    w.__host = { state: 'idle', effectiveStops: 0 };
    w.__calls = { stops: 0, listeningStops: 0, listeningStarts: 0 };
    const listeners = new Set<(state: unknown) => void>();
    const publish = (phase: string) => {
      w.__host.state = phase;
      listeners.forEach((listener) => listener({ phase, message: '', engine: 'whisper', chapter: 'c1', script: null, position: null }));
    };
    let starts = 0;
    w.__NARRATION_MOCK_OVERRIDES__ = {
      teleprompterState: async () => ({ phase: w.__host.state, message: '', engine: 'whisper', chapter: 'c1', script: null, position: null }),
      subscribeTeleprompterState: (listener: (state: unknown) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      teleprompterStart: () => {
        w.__calls.listeningStarts += 1;
        if (w.__host.state === 'starting' || w.__host.state === 'running') return Promise.reject(new Error('a teleprompter session is already running'));
        publish('starting');
        return new Promise((resolve) =>
          setTimeout(() => {
            publish('running');
            resolve({ status: 'started' });
          }, 20_000),
        );
      },
      teleprompterStop: async () => {
        w.__calls.listeningStops += 1;
        if (w.__host.state === 'running') {
          w.__host.effectiveStops += 1;
          publish('stopped');
        }
      },
      // The second DAW start takes 8 s, so the chapter can still be changed while it is out.
      readAloudRecordStart: () => {
        starts += 1;
        return new Promise((resolve) => setTimeout(() => resolve({ outcome: 'started', position: 0, message: '' }), starts === 1 ? 0 : 8000));
      },
      readAloudRecordStop: async () => ({ outcome: 'stopped', message: '', undoPoints: 0 }),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await showChapterTop(page);
}
/** Escape leaves the Booth; a question about the running listening is answered yes. */
async function leaveBooth(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  const yes = page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^(Stop and leave|Leave)/ })
    .first();
  if (await yes.isVisible({ timeout: 1500 }).catch(() => false)) await yes.click();
  await page.getByRole('heading', { level: 1, name: 'Script' }).waitFor({ timeout: 8000 });
}
const hostState = (page: Page) => page.evaluate(() => (window as unknown as { __host: Host }).__host);

for (const how of ['leave', 'chapter change'] as const) {
  test(`a joiner whose ${how === 'leave' ? 'Booth is left' : 'chapter changes'} while the session it joined starts: the session is stopped when it comes up`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openJoinerBooth(page);
    // Press A: its take starts, its listening is pending. Stop it (the host ignores the session's stop while it starts), leave and come back.
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(1500);
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible({ timeout: 8000 });
    await leaveBooth(page);
    await goToPage(page, 'Booth');
    await expect(record(page)).toBeEnabled();
    // Press B joins the starting session and waits for it.
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    if (how === 'leave') await leaveBooth(page);
    else await page.getByRole('button', { name: 'Next chapter' }).click();
    // A's start answers ok at about 20 s after A's press.
    await expect.poll(async () => (await hostState(page)).state, { timeout: 40_000 }).not.toBe('starting');
    await expect.poll(async () => (await hostState(page)).state, { timeout: 20_000 }).not.toBe('running');
    expect((await hostState(page)).effectiveStops).toBeGreaterThanOrEqual(1);
  });
}

// Narrator walkthrough: a plain Stop the DAW never answers was silent for good (REC and the timer went on). It ends at its 10 s limit with a sentence.
test('a Stop the DAW never answers ends at its limit with a sentence, and Stop can be asked again', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: Calls; __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
    w.__calls = { stops: 0, listeningStops: 0, listeningStarts: 0 };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      readAloudRecordStop: () => {
        w.__calls.stops += 1;
        return new Promise(() => {});
      },
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await showChapterTop(page);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await expect(page.getByText(/Stop did not go through: REAPER did not answer in time/).first()).toBeVisible({ timeout: 32_000 });
  // The take may still be recording: Stop is still there and asks the DAW again.
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
  await page.keyboard.press('Space');
  await expect.poll(async () => (await calls(page)).stops, { timeout: 5000 }).toBe(2);
});

// QA r4: the host's session stop never finishes. Record used to start the take after the wait with no listening and no sentence.
test('a session stop the host never finishes: the next Record says the text cannot follow, and records nothing unheard', async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __calls: Calls; __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
    w.__calls = { stops: 0, listeningStops: 0, listeningStarts: 0 };
    let phase = 'idle';
    const listeners = new Set<(state: unknown) => void>();
    const publish = (next: string) => {
      phase = next;
      listeners.forEach((listener) => listener({ phase, message: '', engine: 'whisper', chapter: 'c1', script: null, position: null }));
    };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      teleprompterState: async () => ({ phase, message: '', engine: 'whisper', chapter: 'c1', script: null, position: null }),
      subscribeTeleprompterState: (listener: (state: unknown) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      teleprompterStart: async () => {
        w.__calls.listeningStarts += 1;
        if (phase !== 'idle' && phase !== 'stopped') throw new Error('a teleprompter session is already running');
        publish('running');
        return { status: 'started' };
      },
      teleprompterStop: async () => {
        w.__calls.listeningStops += 1;
        if (phase === 'running') publish('stopping');
      },
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await showChapterTop(page);
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await expect(record(page)).toBeVisible({ timeout: 8000 });
  await pastStartGuard(page);
  await page.keyboard.press('Space');
  await expect(page.getByText(/Recording did not start:/).first()).toBeVisible({ timeout: 30_000 });
  // The sentence holds its two lines beside Retry (#4095): it does not scroll inside the toast.
  const failed = await page
    .locator('[data-toast-region] [data-toast-text]')
    .filter({ hasText: /Recording did not start:/ })
    .evaluate((el) => ({ clientHeight: el.clientHeight, scrollHeight: el.scrollHeight }));
  expect(failed.scrollHeight).toBeLessThanOrEqual(failed.clientHeight + 1);
  await expect(record(page)).toBeVisible();
  expect((await calls(page)).listeningStarts).toBe(2);
});

const installHeldTake = () => {
  const w = window as unknown as {
    __calls: Calls;
    __recording: boolean;
    __refuseListening: Array<(ok: boolean) => void>;
    __transport: Set<(transport: unknown) => void>;
    __NARRATION_MOCK_OVERRIDES__: Record<string, unknown>;
  };
  w.__calls = { stops: 0, listeningStops: 0, listeningStarts: 0 };
  w.__recording = false;
  w.__refuseListening = [];
  w.__transport = new Set();
  (w as unknown as { __ignoreStop: boolean }).__ignoreStop = false;
  // The host's one session, published as the real host does: the next chapter's page sees it starting and asks for none of its own.
  let phase = 'idle';
  let coldRead = false;
  (w as unknown as { __phase: () => string }).__phase = () => phase;
  const phases = new Set<(state: unknown) => void>();
  const publish = (next: string) => {
    phase = next;
    phases.forEach((listener) => listener(state()));
  };
  const state = () => ({ phase, message: '', engine: 'whisper', chapter: null, paused: false, coldRead, script: null, position: null });
  const push = () => {
    (w as unknown as { __lastPush: boolean | null }).__lastPush = w.__recording;
    w.__transport.forEach((listener) => listener({ playing: w.__recording, recording: w.__recording, position: 1 }));
  };
  w.__NARRATION_MOCK_OVERRIDES__ = {
    // The fake DAW's take is on the chapter's armed lane in the linked project, as the host answers it (the Booth follows only such a take).
    readAloudReaperState: async () => ({
      status: w.__recording ? 'recording_here' : 'ready',
      message: '',
      trackGuid: '{11111111-1111-4111-8111-111111111111}',
      armedCount: 1,
      playing: w.__recording,
      recording: w.__recording,
    }),
    subscribeDawTransport: (listener: (transport: unknown) => void) => (w.__transport.add(listener), () => w.__transport.delete(listener)),
    dawProjectState: async () => ({ savedAt: null, unsavedChanges: false, playState: w.__recording ? 'recording' : 'stopped', playPosition: 0 }),
    teleprompterState: async () => state(),
    subscribeTeleprompterState: (listener: (state: unknown) => void) => (phases.add(listener), () => phases.delete(listener)),
    teleprompterStart: (options?: { coldRead?: boolean }) =>
      new Promise((resolve, reject) => {
        w.__calls.listeningStarts += 1;
        if (phase === 'starting' || phase === 'running') return reject(new Error('a teleprompter session is already running'));
        coldRead = Boolean(options?.coldRead);
        // A cold read comes up at once; a take's listening is held for the test to answer.
        if (coldRead) {
          publish('running');
          return resolve({ status: 'started' });
        }
        publish('starting');
        w.__refuseListening.push((ok) => {
          publish(ok ? 'running' : 'error');
          if (ok) resolve({ status: 'started' });
          else reject(new Error('The microphone is in use by another application.'));
        });
      }),
    teleprompterStop: async () => {
      w.__calls.listeningStops += 1;
      // A host ignores a stop while its session is still starting (service.go: no child process yet); the default here ends it at once.
      if (phase === 'starting') {
        if (!(w as unknown as { __ignoreStop: boolean }).__ignoreStop) publish('stopped');
        return;
      }
      if (phase === 'running') {
        // A cold read takes its time to wind down, as a sidecar still decoding does.
        if (coldRead) await new Promise((resolve) => setTimeout(resolve, 2500));
        coldRead = false;
        publish('stopped');
      }
    },
    readAloudRecordStart: async () => {
      w.__recording = true;
      setTimeout(push, 20);
      return { outcome: 'started', position: 0, message: '' };
    },
    readAloudRecordStop: async () => {
      w.__calls.stops += 1;
      // The first stop (the leave question's) fails; the narrator's own Stop later goes through.
      if (w.__calls.stops <= ((w as unknown as { __failStops?: number }).__failStops ?? 1)) throw new Error('REAPER did not answer.');
      w.__recording = false;
      // The host pushes the transport on a tick after a stop as after a start (api/dawMock.ts: "the host pushes the transport on a tick, never inside the call").
      setTimeout(push, 20);
      return { outcome: 'stopped', message: '', undoPoints: 0 };
    },
  };
};

// #3409: the narrator left a take recording on purpose (the stop failed, then "Leave anyway") and changed chapter while the take's listening was still
// starting. The next chapter's page adopts the take; the listening then fails. The take is not stopped behind the narrator, and the Booth says that the
// text could not follow it. (The fake DAW reports the project as recording once its start answered; none of this is real REAPER.)
for (const ending of ['fails', 'comes up and is let go'] as const) {
  test(`a chapter left with a take recording, whose listening then ${ending}, says the text could not follow the take and stops nothing`, async ({ page }) => {
    await slowPageClock(page);
    await page.addInitScript(installHeldTake);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await expect(record(page)).toBeEnabled();
    await page.keyboard.press('Space');
    const stop = page.getByRole('button', { name: /^Stop$/ });
    await expect(stop).toBeVisible({ timeout: 8000 });
    await page.evaluate(() => {
      window.history.pushState(null, '', '/booth?chapter=chapter-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const question = page.getByRole('alertdialog');
    await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
    const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
    await expect(anyway).toBeVisible({ timeout: 8000 });
    // The button ignores a press for a moment after it appears (a double-click on the one it replaced).
    await page.waitForTimeout(600);
    await anyway.click();
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await expect(stop).toBeVisible({ timeout: 8000 });
    await page.evaluate(
      (ok) => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[0](ok),
      ending === 'comes up and is let go',
    );
    const sentence = page.locator('[data-toast-stack]').getByText('The text could not follow your voice for this take. Press Stop, then record again.');
    await expect(sentence).toBeVisible({ timeout: 8000 });
    await expect(page.getByText(/Recording did not start/)).toHaveCount(0);
    // Nothing stopped the take behind the narrator; Stop is theirs and works.
    expect((await calls(page)).stops).toBe(1);
    await expect(stop).toBeVisible();
    // The Booth ignores a Stop within a second of the start; the steps above take about as long, so on a fast machine Stop would be ignored.
    await pastStartGuard(page);
    await watchAddedText(page);
    const clicked = Date.now();
    await stop.click();
    // When Record does not come back, the failure says what the page showed: the press that never sent the stop (`stops` 1: a notice says why), the stop that
    // went through and the take taken again (`stops` 2, Stop still showing), or something else (#3931).
    try {
      // The press must reach the host first, then Record returns: one 8 s limit from the click for both, as the one wait had.
      await expect.poll(async () => (await calls(page)).stops, { message: "the narrator's Stop reached the host", timeout: 8000 }).toBe(2);
      await expect(record(page), 'Record is back once the stop is answered').toBeVisible({ timeout: Math.max(1, 8000 - (Date.now() - clicked)) });
    } catch (error) {
      throw new Error(`${(error as Error).message}\n${await whatThePageShows(page)}`, { cause: error });
    }
    expect((await calls(page)).stops, 'nothing sent a third stop while Record came back').toBe(2);
    // The fake DAW said it stopped, as the host does: the page never has to wait for its project poll to learn it.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __lastPush: boolean | null }).__lastPush), {
        message: 'the DAW pushed that it stopped recording',
      })
      .toBe(false);
    // The sentence goes with the take: it does not stay beside "Stopped. Recorded".
    await expect(sentence).toHaveCount(0);
  });
}

// att15 N1d: the stale press's listening fails while the next chapter's page shows no take (the DAW reads stopped), and the DAW then pushes the same take:
// the page adopts it and starts the listening that follows it, so the report that waited for it says nothing.
test('a report that waits for adoption says nothing when the page then starts its own listening and it follows', async ({ page }) => {
  await page.addInitScript(installHeldTake);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await page.keyboard.press('Space');
  const stop = page.getByRole('button', { name: /^Stop$/ });
  await expect(stop).toBeVisible({ timeout: 8000 });
  await page.evaluate(() => {
    (window as unknown as { __recording: boolean }).__recording = false;
    window.history.pushState(null, '', '/booth?chapter=chapter-2');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const question = page.getByRole('alertdialog');
  await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
  const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
  await expect(anyway).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await anyway.click();
  await expect(page).toHaveURL(/chapter=chapter-2/);
  await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[0](false));
  // The same take is reported by the DAW: the page adopts it and asks for its own listening, which stays out.
  await page.evaluate(() => {
    const w = window as unknown as { __recording: boolean; __transport: Set<(transport: unknown) => void> };
    w.__recording = true;
    w.__transport.forEach((listener) => listener({ playing: true, recording: true, position: 1 }));
  });
  await expect(stop).toBeVisible({ timeout: 8000 });
  await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1500);
  await expect(page.locator('[data-toast-region]').getByText('The text could not follow your voice for this take. Press Stop, then record again.')).toHaveCount(
    0,
  );
});

// att16 K1: the report waits on a page with no take; the narrator starts a cold read there; the DAW then reports the take, the page ends the cold read and
// listens for the take, and that listening follows it: the sentence is never said, not even in the moment between the cold read's end and the new start.
test('a report that waits for adoption says nothing when the adopting page ends a cold read and its own listening follows the take', async ({ page }) => {
  await page.addInitScript(installHeldTake);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await page.keyboard.press('Space');
  const stop = page.getByRole('button', { name: /^Stop$/ });
  await expect(stop).toBeVisible({ timeout: 8000 });
  await page.evaluate(() => {
    (window as unknown as { __recording: boolean }).__recording = false;
    window.history.pushState(null, '', '/booth?chapter=chapter-2');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  const question = page.getByRole('alertdialog');
  await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
  const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
  await expect(anyway).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await anyway.click();
  await expect(page).toHaveURL(/chapter=chapter-2/);
  await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[0](false));
  // A cold read on this page, then the DAW reports the take.
  await page.getByRole('button', { name: 'Record options' }).click();
  await page.getByRole('radiogroup', { name: 'Main button' }).getByRole('radio', { name: 'Cold read' }).click();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Cold read', exact: true }).click();
  await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBe(2);
  await page.evaluate(() => {
    const w = window as unknown as { __recording: boolean; __transport: Set<(transport: unknown) => void> };
    w.__recording = true;
    w.__transport.forEach((listener) => listener({ playing: true, recording: true, position: 1 }));
  });
  // The cold read ends and the page asks for the take's own listening.
  await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBe(3);
  // The drawn toast and its read-out line: nothing is said (TypeScript review of b32bfd567: the stack alone missed a toast that waits).
  const sentence = page.locator('[data-toast-region]').getByText('The text could not follow your voice for this take. Press Stop, then record again.');
  await page.waitForTimeout(1000);
  await expect(sentence).toHaveCount(0);
  // It follows the take.
  await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[1](true));
  await page.waitForTimeout(1000);
  await expect(sentence).toHaveCount(0);
});

// att17 breaks A and B: the page waits for the cold read to end before it listens for the take it adopted. If the take ends meanwhile, or the Booth is left,
// the listening is not started: it would leave a session running with no take to follow and no control to stop it.
for (const meanwhile of ['the take ends', 'the Booth is left'] as const) {
  test(`an adopted take's listening is not started when ${meanwhile} while the cold read winds down`, async ({ page }) => {
    await page.addInitScript(installHeldTake);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await expect(record(page)).toBeEnabled();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
    await page.evaluate(() => {
      (window as unknown as { __recording: boolean }).__recording = false;
      window.history.pushState(null, '', '/booth?chapter=chapter-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const question = page.getByRole('alertdialog');
    await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
    const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
    await expect(anyway).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(600);
    await anyway.click();
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[0](false));
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.getByRole('radiogroup', { name: 'Main button' }).getByRole('radio', { name: 'Cold read' }).click();
    await page.keyboard.press('Escape');
    // The narrator here waits a moment before the cold read (a chapter change no longer holds the take key, #4175).
    await pastStartGuard(page);
    await page.getByRole('button', { name: 'Cold read', exact: true }).click();
    await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBe(2);
    await page.evaluate(() => {
      const w = window as unknown as { __recording: boolean; __transport: Set<(transport: unknown) => void> };
      w.__recording = true;
      w.__transport.forEach((listener) => listener({ playing: true, recording: true, position: 1 }));
    });
    // The page asks the cold read to end (its stop takes 2.5 s here), and meanwhile:
    await expect.poll(async () => (await calls(page)).listeningStops, { timeout: 8000 }).toBeGreaterThanOrEqual(1);
    if (meanwhile === 'the take ends') {
      await page.evaluate(() => {
        const w = window as unknown as { __recording: boolean; __transport: Set<(transport: unknown) => void> };
        w.__recording = false;
        w.__transport.forEach((listener) => listener({ playing: false, recording: false, position: 1 }));
      });
    } else {
      await page.keyboard.press('Escape');
      await page
        .getByRole('alertdialog')
        .getByRole('button', { name: /^Stop and leave/ })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Script' })).toBeVisible({ timeout: 8000 });
    }
    await page.waitForTimeout(4500);
    expect((await calls(page)).listeningStarts).toBe(2);
  });
}

// att18 break C: the take ends while the adopted listening start is still out. A host that ignores a stop while it starts (or honours it at once and then
// answers the start ok) leaves a session running with no take, so the page lets it go when the start answers.
for (const [name, cold, ignoreStop] of [
  ['after a cold read, the host honours the stop at once', true, false],
  ['after a cold read, the host ignores a stop while starting', true, true],
  ['with no cold read, the host ignores a stop while starting', false, true],
] as const) {
  test(`a take that ends while its adopted listening start is in flight leaves no session running (${name})`, async ({ page }) => {
    await slowPageClock(page);
    await page.addInitScript(installHeldTake);
    await page.addInitScript((ignore) => void ((window as unknown as { __ignoreStop: boolean }).__ignoreStop = ignore), ignoreStop);
    await page.goto('/');
    await settlePage(page);
    await goToPage(page, 'Booth');
    await expect(record(page)).toBeEnabled();
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
    await page.evaluate(() => {
      (window as unknown as { __recording: boolean }).__recording = false;
      window.history.pushState(null, '', '/booth?chapter=chapter-2');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    const question = page.getByRole('alertdialog');
    await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
    const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
    await expect(anyway).toBeVisible({ timeout: 8000 });
    await page.waitForTimeout(600);
    await anyway.click();
    await expect(page).toHaveURL(/chapter=chapter-2/);
    await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[0](false));
    if (cold) {
      await page.getByRole('button', { name: 'Record options' }).click();
      await page.getByRole('radiogroup', { name: 'Main button' }).getByRole('radio', { name: 'Cold read' }).click();
      await page.keyboard.press('Escape');
      // The narrator here waits a moment before the cold read (a chapter change no longer holds the take key, #4175).
      await pastStartGuard(page);
      await page.getByRole('button', { name: 'Cold read', exact: true }).click();
      await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 8000 }).toBe(2);
    }
    await page.evaluate(() => {
      const w = window as unknown as { __recording: boolean; __transport: Set<(transport: unknown) => void> };
      w.__recording = true;
      w.__transport.forEach((listener) => listener({ playing: true, recording: true, position: 1 }));
    });
    // The page's own listening for the adopted take is asked for (after the cold read's 2.5 s stop, if there is one) and is held.
    await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 10_000 }).toBe(cold ? 3 : 2);
    // The narrator stops the take while that start is out, and then the host answers it ok.
    await pastStartGuard(page);
    await page.getByRole('button', { name: /^Stop$/ }).click();
    await expect(page.getByRole('button', { name: /^Stop$/ })).toHaveCount(0, { timeout: 8000 });
    await page.evaluate(() => (window as unknown as { __refuseListening: Array<(ok: boolean) => void> }).__refuseListening[1](true));
    await page.waitForTimeout(1500);
    expect(
      await page.evaluate(() => (window as unknown as { __phase: () => string }).__phase()),
      'a session came up with no take and was left running',
    ).not.toBe('running');
  });
}

// att19 break D: the Booth is left with Leave anyway while the adopted listening start is out, and the narrator comes back to the take that still records.
// The start answers ok for a page that is gone; the Booth that came back follows that take, so the answer must not stop the session. A Booth that shows
// another chapter follows something else, and one that was left again has nobody to hand the session to: both let it go.
type Held = {
  __recording: boolean;
  __failStops: number;
  __transport: Set<(transport: unknown) => void>;
  __refuseListening: Array<(ok: boolean) => void>;
  __phase: () => string;
};
const setDawRecording = (page: Page, recording: boolean) =>
  page.evaluate((on) => {
    const w = window as unknown as Held;
    w.__recording = on;
    w.__transport.forEach((listener) => listener({ playing: on, recording: on, position: 1 }));
  }, recording);
const phaseOf = (page: Page) => page.evaluate(() => (window as unknown as Held).__phase());
const gotoBooth = (page: Page, chapter: string) =>
  page.evaluate((id) => {
    window.history.pushState(null, '', `/booth?chapter=${id}`);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, chapter);

/** The adopted take's listening start is held; the Booth is left with Leave anyway; the narrator comes back to `chapter` with the take still recording. */
const leaveDuringAdoptedStartAndReturn = async (page: Page, chapter: string) => {
  await page.addInitScript(installHeldTake);
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Booth');
  await expect(record(page)).toBeEnabled();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  await page.evaluate(() => {
    (window as unknown as Held).__recording = false;
  });
  await gotoBooth(page, 'chapter-2');
  const question = page.getByRole('alertdialog');
  await question.getByRole('button', { name: /^Stop and (leave|open)/ }).click();
  const anyway = question.getByRole('button', { name: /^(Leave|Open) anyway/ });
  await expect(anyway).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await anyway.click();
  await expect(page).toHaveURL(/chapter=chapter-2/);
  await page.evaluate(() => (window as unknown as Held).__refuseListening[0](false));
  await page.evaluate(() => void ((window as unknown as Held).__failStops = 3));
  await setDawRecording(page, true);
  // The page's own listening for the adopted take is asked for and held. The narrator leaves again (REAPER does not answer the stop) and comes back.
  await expect.poll(async () => (await calls(page)).listeningStarts, { timeout: 10_000 }).toBe(2);
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: /^Stop and leave/ }).click();
  await expect(anyway).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await anyway.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Script' })).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(1000);
  await gotoBooth(page, chapter);
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible({ timeout: 8000 });
  return { anyway, question };
};
const answerHeldStart = (page: Page) => page.evaluate(() => (window as unknown as Held).__refuseListening[1](true));

test("an adopted take's late start answer keeps the listening when the Booth was left with Leave anyway and came back", async ({ page }) => {
  await leaveDuringAdoptedStartAndReturn(page, 'chapter-2');
  const stopsBefore = (await calls(page)).listeningStops;
  await answerHeldStart(page);
  await page.waitForTimeout(1500);
  expect(await phaseOf(page), 'the late answer stopped the listening a Booth follows').toBe('running');
  expect((await calls(page)).listeningStops).toBe(stopsBefore);
  await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
});

test('a late start answer does not hand its listening to a Booth showing a take in another chapter', async ({ page }) => {
  await leaveDuringAdoptedStartAndReturn(page, 'chapter-3');
  const stopsBefore = (await calls(page)).listeningStops;
  await answerHeldStart(page);
  await expect.poll(() => phaseOf(page), { timeout: 5000 }).not.toBe('running');
  expect((await calls(page)).listeningStops).toBeGreaterThan(stopsBefore);
});

test('a listening handed to a Booth that is then left with Leave anyway is let go, so a take that ends while away leaves nothing running', async ({ page }) => {
  const { anyway, question } = await leaveDuringAdoptedStartAndReturn(page, 'chapter-2');
  await answerHeldStart(page);
  await page.waitForTimeout(500);
  expect(await phaseOf(page)).toBe('running');
  await page.keyboard.press('Escape');
  await question.getByRole('button', { name: /^Stop and leave/ }).click();
  await expect(anyway).toBeVisible({ timeout: 8000 });
  await page.waitForTimeout(600);
  await anyway.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Script' })).toBeVisible({ timeout: 8000 });
  await setDawRecording(page, false);
  await expect.poll(() => phaseOf(page), { timeout: 5000 }).not.toBe('running');
});
