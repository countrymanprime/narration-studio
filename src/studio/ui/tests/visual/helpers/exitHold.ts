import { expect, type Page } from '@playwright/test';

/**
 * How long, after an exit has ended, a case watches for what must NOT happen (a pick, a dialog, a take, a hand-back to a trigger) before it says it did not. The effect of a key
 * the library should have ignored shows 30 to 200 ms after the popup goes (measured on a build without #4178's fix: the chapter changed up to 191 ms after `endExits` returned), and a
 * check that only proves an absence passes at once if it runs first. A wait here can only make such a check weaker on a slow machine, never fail a case that is right.
 */
const QUIET_AFTER_EXIT_MS = 1_000;
export const quiet = (page: Page) => page.waitForTimeout(QUIET_AFTER_EXIT_MS);

/** The popups whose exit is held: the menus, the popovers and the slide-over. A tooltip, a check mark or a backdrop that is leaving ends by itself. */
const POPUPS = '[role="menu"], [data-popover-popup], [data-slide-over]';
type ExitHold = { __releaseExits: () => void; __armExits: () => void };

/**
 * An exit that ends when the case says so, not when a clock runs out. Base UI unmounts a popup once `getAnimations()` of it has finished, so a popup (`POPUPS`) that is leaving is
 * given one more animation that finishes only when the case releases it (the technique of the unit tests, `ChapterStepper.test.tsx`). Holding the exit with a long CSS duration
 * did not do it: on a starved machine the library reads the animations before the transition has started, finds none and unmounts at once (#4199). Entries are untouched.
 * While `endExits` releases, a popup that reads its animations late is not held either, and once nothing is leaving the next exit is held again.
 */
export async function holdExits(page: Page): Promise<void> {
  await page.evaluate((popups) => {
    const original = Element.prototype.getAnimations;
    const state = { released: false, release: () => {}, finished: Promise.resolve() };
    const arm = () => {
      state.released = false;
      state.finished = new Promise<void>((resolve) => (state.release = resolve));
    };
    arm();
    Element.prototype.getAnimations = function (this: Element, options?: GetAnimationsOptions) {
      const animations = original.call(this, options);
      return !state.released && this.matches(`:is(${popups})[data-ending-style]`)
        ? [...animations, { finished: state.finished } as unknown as Animation]
        : animations;
    };
    const exits = window as unknown as ExitHold;
    exits.__releaseExits = () => {
      state.released = true;
      state.release();
    };
    exits.__armExits = arm;
  }, POPUPS);
}
/** Ends every exit that is held: the popups go and the library hands focus back, as it does when an exit runs out. The next exit is held again. */
export async function endExits(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as ExitHold).__releaseExits());
  await expect(page.locator(`:is(${POPUPS})[data-ending-style]`)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as ExitHold).__armExits());
}
