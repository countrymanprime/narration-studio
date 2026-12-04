import type { Page } from '@playwright/test';
import { slowClockSource } from '../../../scripts/slow-clock.mjs';
import { SAME_GESTURE_MS } from '../../../src/components/primitives/echoGuard';

/** The Booth ignores a Stop within START_GUARD_MS of a start, and a Record press within STOP_GUARD_MS of a stop (useRecordControl.ts, #3633); a test that stops a take it just started, or starts one right after a stop, waits this out first. */
const START_GUARD_PAUSE_MS = 1100;

/**
 * Waits START_GUARD_PAUSE_MS on the page's own clock, the one the guard reads: a wait in real time is shorter than the guard when the page's clock runs slow
 * (`slowPageClock`), and was only as long as the guard because the page's clock and the test's agree. Not for a test whose page clock is paused or frozen
 * (`page.clock.pauseAt`), where it never ends, nor across a navigation, which destroys the page it runs in.
 */
export const pastStartGuard = (page: Page): Promise<void> => waitOnPageClock(page, START_GUARD_PAUSE_MS);

/**
 * Waits out the Booth's same-gesture window (`SAME_GESTURE_MS`, echoGuard.ts): a key pressed that soon after a click on a control that has since left the page is read as part of
 * that click (an Enter that clicked a button), so a take key ignores it (#4268). A test that clicks a control which then goes (a radio in a popover that closes) and presses a
 * take key next must let a moment pass first, as a narrator does: Playwright's click, its checks and its key can fall inside 80 ms (#4279).
 */
export const pastSameGesture = (page: Page): Promise<void> => waitOnPageClock(page, SAME_GESTURE_MS + SAME_GESTURE_MARGIN_MS);
/** Over the window by this much, so a tick that fires a few ms early still ends past it. */
const SAME_GESTURE_MARGIN_MS = 70;

function waitOnPageClock(page: Page, ms: number): Promise<void> {
  return page.evaluate(
    (pause) =>
      new Promise<void>((resolve) => {
        const end = Date.now() + pause;
        const tick = () => (Date.now() >= end ? resolve() : void setTimeout(tick, 25));
        tick();
      }),
    ms,
  );
}

/**
 * Runs the page's clock at `rate` of real time, as if the steps before a Stop had gone faster than they do here: a CI runner is quicker than a laptop, and a test that
 * clicks Stop about a second after its start can find the Booth's guard still up (#3931). Used on the tests that wait past the guard, so one that stops waiting fails here.
 * The same source as the nightly run's build (`scripts/slow-clock.mjs`, .github/workflows/slow-clock.yml), which slows the clock once if both apply.
 */
export const slowPageClock = (page: Page, rate = 0.7): Promise<void> => page.addInitScript(slowClockSource(rate));
