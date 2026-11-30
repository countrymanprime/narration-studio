// Escape on Record options, the chapter list or the engine panel, then a key that leaves Enter and Space to the page (Ctrl+Alt+Space, a voice key) before the popup has finished leaving. Base UI
// gives focus back to the popup's trigger only when its exit ends (120 ms, --motion-fast; the engine panel's drawer, --motion-base); a key inside that window found focus on the leaving popup, moved nothing, started its
// take, and the hand-back then put focus on Record options: a footswitch Enter opened the options and the take went on recording. The rest of the visual suite runs with reduced
// motion (settlePage), where the exit is over within a frame, so these run with motion on: no settlePage. Every exit is held open until the case ends it (`holdExits`, `endExits`), so that every case
// can assert the popup is still leaving when the key is pressed: the lag is a delay between two steps of the case, never a race with a clock (a fixed 600 ms hold was shorter than a
// starved machine's round trips, and the popup was gone before the key: #4199).
import { expect, test, type Page } from '@playwright/test';
import { boothChapterReady, showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { pastStartGuard } from './helpers/startGuard';

/** How long a stop that no second key helps may take: far longer than any stop, and still short of a case's own timeout. */
const STOP_WITHIN_MS = 5_000;

/**
 * How long, after an exit has ended, a case watches for what must NOT happen (a pick, a dialog, a take, a hand-back to a trigger) before it says it did not. The effect of a key
 * the library should have ignored shows 30 to 200 ms after the popup goes (measured on a build without #4178's fix: the chapter changed up to 191 ms after `endExits` returned), and a
 * check that only proves an absence passes at once if it runs first. A wait here can only make such a check weaker on a slow machine, never fail a case that is right.
 */
const QUIET_AFTER_EXIT_MS = 1_000;
const quiet = (page: Page) => page.waitForTimeout(QUIET_AFTER_EXIT_MS);

/** The popups whose exit is held: the menus, the popovers and the slide-over. A tooltip, a check mark or a backdrop that is leaving ends by itself. */
const POPUPS = '[role="menu"], [data-popover-popup], [data-slide-over]';
type ExitHold = { __releaseExits: () => void; __armExits: () => void };

/**
 * An exit that ends when the case says so, not when a clock runs out. Base UI unmounts a popup once `getAnimations()` of it has finished, so a popup (`POPUPS`) that is leaving is
 * given one more animation that finishes only when the case releases it (the technique of the unit tests, `ChapterStepper.test.tsx`). Holding the exit with a long CSS duration
 * did not do it: on a starved machine the library reads the animations before the transition has started, finds none and unmounts at once (#4199). Entries are untouched.
 * While `endExits` releases, a popup that reads its animations late is not held either, and once nothing is leaving the next exit is held again.
 */
async function holdExits(page: Page): Promise<void> {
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
async function endExits(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as ExitHold).__releaseExits());
  await expect(page.locator(`:is(${POPUPS})[data-ending-style]`)).toHaveCount(0);
  await page.evaluate(() => (window as unknown as ExitHold).__armExits());
}
const stop = (page: Page) => page.getByText('REC', { exact: true });
const recordOptions = (page: Page) => page.getByRole('button', { name: 'Record options' });
const optionsDialog = (page: Page) => page.getByRole('dialog', { name: 'Record options' });
const chapterButton = (page: Page) => page.getByRole('button', { name: /^Chapter: / });
const leavingNow = (page: Page) => page.locator('[data-popover-popup][data-ending-style], [role="menu"][data-ending-style], [role="menu"][data-closed]');
const engineChip = (page: Page) => page.getByRole('button', { name: /^Recording setup/ });
const enginePanel = (page: Page) => page.locator('[data-slide-over]');
const panelLeaving = (page: Page) => page.locator('[data-slide-over][data-ending-style]');
/** The panel has slid in: closed halfway through its entry it would slide back only that far, and the exit would be over before the key. */
const openedFully = async (page: Page): Promise<void> => {
  await expect(enginePanel(page)).toBeVisible();
  await page.evaluate(() => Promise.all((document.querySelector('[data-slide-over]')?.getAnimations() ?? []).map((animation) => animation.finished)));
};
const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

async function openBoothWithMotion(page: Page): Promise<void> {
  await page.goto('/?mockVoiceFolders=1');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
  // The popup really animates here: the suite's reduced-motion default is not set.
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
  await holdExits(page);
}

/** Enter and Space are Record's only from the page itself: any focused control keeps them. The page's <main> has focus, not <body> (a Tab from <body> goes to the skip link). */
const onThePage = (page: Page) => page.evaluate(() => document.activeElement?.tagName === 'MAIN');
/**
 * Focus is on the page after an exit, and stays there. The first sample is enough to know the hand-back has run (it runs a moment after the unmount, so one read can come too early); a
 * hand-back that went to a trigger would come after it, so the quiet window follows and the page must still have the focus at its end.
 */
async function staysOnThePage(page: Page): Promise<void> {
  await expect.poll(() => onThePage(page)).toBe(true);
  await quiet(page);
  expect(await onThePage(page)).toBe(true);
}

/** Opens Record options, picks a mode and presses Escape, then waits `lag` ms: the popover is still leaving. */
async function escapeFromOptions(page: Page, mode: 'Cold read' | 'Record', lag: number): Promise<void> {
  await recordOptions(page).click();
  await page.getByRole('radio', { name: mode, exact: true }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(lag);
  await expect(leavingNow(page)).toHaveCount(1);
}

/** Opens the chapter list and leaves it (Escape, or a click on the chapter it already shows), then waits `lag` ms: the menu is still leaving. */
async function leaveChapterList(page: Page, how: 'Escape' | 'click', lag: number): Promise<void> {
  await chapterButton(page).click();
  const current = page.getByRole('menuitemradio', { checked: true });
  await expect(current).toBeVisible();
  if (how === 'click') await current.click();
  else await page.keyboard.press('Escape');
  await page.waitForTimeout(lag);
  await expect(leavingNow(page)).toHaveCount(1);
}

/** The take runs, the page has focus after the exit has long ended, and Enter stops it: nothing opened, no question asked, the mock DAW is not recording. */
async function expectEnterStopsTheTake(page: Page, key: 'Enter' | 'NumpadEnter'): Promise<void> {
  await expect(stop(page)).toBeVisible();
  expect(await dawRecording(page)).toBe(true);
  // Past the end of the exit, where the hand-back used to land.
  await endExits(page);
  await staysOnThePage(page);
  await expect(recordOptions(page)).not.toBeFocused();
  await expect(chapterButton(page)).not.toBeFocused();
  await pastStartGuard(page);
  await page.keyboard.press(key);
  await expect(stop(page)).toHaveCount(0);
  expect(await dawRecording(page)).toBe(false);
  await expect(optionsDialog(page)).toHaveCount(0);
  await expect(page.getByRole('alertdialog', { name: 'Stop recording?' })).toHaveCount(0);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(engineChip(page)).not.toBeFocused();
  await expect(enginePanel(page)).toHaveCount(0);
}

for (const lag of [20, 60]) {
  test.describe(`${lag} ms after leaving a popup in the Booth, with motion on`, () => {
    for (const key of ['Enter', 'NumpadEnter'] as const) {
      test(`Escape on Record options, Ctrl+Alt+Space starts the take and ${key} stops it instead of opening the options`, async ({ page }) => {
        await openBoothWithMotion(page);
        await escapeFromOptions(page, 'Cold read', lag);
        await page.keyboard.press('Control+Alt+Space');
        await expectEnterStopsTheTake(page, key);
      });
    }

    test('Escape on Record options, a voice key records on its lane and Enter stops it instead of opening the options', async ({ page }) => {
      await openBoothWithMotion(page);
      await escapeFromOptions(page, 'Record', lag);
      await page.keyboard.press('Numpad1');
      await expectEnterStopsTheTake(page, 'Enter');
    });

    for (const how of ['Escape', 'click'] as const) {
      test(`${how} on the chapter list, Ctrl+Alt+Space starts the take and Enter stops it without opening the list or asking`, async ({ page }) => {
        await openBoothWithMotion(page);
        await page.getByRole('button', { name: /^Record options$/ }).click();
        await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
        await page.keyboard.press('Escape');
        // The set-up popup is not what the case is about: its held exit ends here.
        await endExits(page);
        await expect(optionsDialog(page)).toHaveCount(0);
        await leaveChapterList(page, how, lag);
        await page.keyboard.press('Control+Alt+Space');
        await expectEnterStopsTheTake(page, 'Enter');
      });
    }

    for (const key of ['NumpadAdd', 'NumpadSubtract']) {
      test(`Escape on Record options, the step voice key ${key} leaves focus on the page, not on Record options`, async ({ page }) => {
        await openBoothWithMotion(page);
        await escapeFromOptions(page, 'Record', lag);
        await page.keyboard.press(key);
        await endExits(page);
        await staysOnThePage(page);
        await expect(recordOptions(page)).not.toBeFocused();
      });
    }
  });
}

const alertQuestion = (page: Page) => page.getByRole('alertdialog', { name: 'Stop recording?' });
const coldRunning = (page: Page) => page.getByText('Mic on · cold read', { exact: true });

/** The chapter list opened from the keyboard (Enter on its button): the highlighted item keeps focus while the list leaves, so it is what a key pressed inside the exit lands on. */
async function leaveChapterListFromKeyboard(page: Page, lag: number): Promise<string | null> {
  const label = await chapterButton(page).getAttribute('aria-label');
  await chapterButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[role="menuitemradio"]:focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(lag);
  await expect(leavingNow(page)).toHaveCount(1);
  return label;
}

// The same list left from the keyboard: the chord's Space went to the highlighted item and Base UI clicked it, so the chapter changed, "Stop recording?" opened with "Keep recording"
// focused and the footswitch's first Enter pressed it (the second stopped the take). A list that is leaving takes no press.
for (const lag of [20, 60]) {
  test(`${lag} ms after leaving the chapter list from the keyboard in Cold read, Ctrl+Alt+Space starts the take, picks nothing and the first Enter stops it`, async ({
    page,
  }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
    await page.keyboard.press('Escape');
    // The set-up popup is not what the case is about: its held exit ends here.
    await endExits(page);
    await expect(optionsDialog(page)).toHaveCount(0);
    await expect(recordOptions(page)).toBeFocused();
    const before = await leaveChapterListFromKeyboard(page, lag);
    await page.keyboard.press('Control+Alt+Space');
    await expectEnterStopsTheTake(page, 'Enter');
    await expect(chapterButton(page)).toHaveAttribute('aria-label', before ?? '');
    await expect(alertQuestion(page)).toHaveCount(0);
  });

  test(`${lag} ms after leaving the chapter list from the keyboard in Record, Ctrl+Alt+Space starts the cold read and picks no chapter`, async ({ page }) => {
    await openBoothWithMotion(page);
    const before = await leaveChapterListFromKeyboard(page, lag);
    await page.keyboard.press('Control+Alt+Space');
    await expect(coldRunning(page)).toBeVisible();
    await endExits(page);
    await quiet(page);
    await expect(chapterButton(page)).toHaveAttribute('aria-label', before ?? '');
    await expect(alertQuestion(page)).toHaveCount(0);
    await staysOnThePage(page);
  });
}

// A chord the Booth refuses (a take already runs) takes nothing from a popup that is leaving: its own hand-back stands, and the take goes on.
test('Ctrl+Alt+Space refused while a take runs leaves Record options its hand-back, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
  await recordOptions(page).click();
  await expect(optionsDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(20);
  await expect(leavingNow(page)).toHaveCount(1);
  await page.keyboard.press('Control+Alt+Space');
  await endExits(page);
  await expect(recordOptions(page)).toBeFocused();
  await expect(stop(page)).toBeVisible();
  expect(await dawRecording(page)).toBe(true);
});

// The engine panel (a SlideOver, the 'Recording setup' chip) leaves on --motion-base, longer than a popover: the same hand-back landed on the chip after Ctrl+Alt+Space
// had started the take, and the Enter that should stop it reopened the panel with the take still recording.
for (const lag of [20, 60, 120]) {
  test(`Escape on the engine panel, ${lag} ms later Ctrl+Alt+Space starts the take, focus is on the page and Enter stops it instead of reopening the panel`, async ({
    page,
  }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
    await page.keyboard.press('Escape');
    // The set-up popup is not what the case is about: its held exit ends here.
    await endExits(page);
    await expect(optionsDialog(page)).toHaveCount(0);
    await engineChip(page).click();
    await openedFully(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(lag);
    await expect(panelLeaving(page)).toHaveCount(1);
    await page.keyboard.press('Control+Alt+Space');
    await expectEnterStopsTheTake(page, 'Enter');
    await expect(enginePanel(page)).toHaveCount(0);
  });
}

// The take keys themselves (#4181): Enter, the numpad's Enter and Space start the take (or the cold read) from inside the exit of Record options or the engine panel, and the
// hand-back that then ended on the trigger left the next Enter to reopen it with the take running. Past the start, focus is on the page and the first Enter stops it.
for (const surface of ['Record options', 'the engine panel'] as const) {
  for (const mode of ['Record', 'Cold read'] as const) {
    for (const lag of [20, 60]) {
      for (const key of ['Enter', 'NumpadEnter', 'Space'] as const) {
        test(`Escape on ${surface} in ${mode}, ${lag} ms later ${key} starts it, focus is on the page and Enter stops it`, async ({ page }) => {
          await openBoothWithMotion(page);
          if (surface === 'Record options' && mode === 'Record') {
            await recordOptions(page).click();
            await expect(optionsDialog(page)).toBeVisible();
            await page.keyboard.press('Escape');
            await page.waitForTimeout(lag);
            await expect(leavingNow(page)).toHaveCount(1);
          } else if (surface === 'Record options') {
            // Cold read is picked on a radio, which keeps focus through the exit: an Enter there would be the radio's own press. Reopened and left without touching a control,
            // focus is on the popup itself, as in Record.
            await recordOptions(page).click();
            await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
            await page.keyboard.press('Escape');
            await endExits(page);
            await expect(optionsDialog(page)).toHaveCount(0);
            await recordOptions(page).click();
            await expect(optionsDialog(page)).toBeVisible();
            await page.keyboard.press('Escape');
            await page.waitForTimeout(lag);
            await expect(leavingNow(page)).toHaveCount(1);
          } else {
            await recordOptions(page).click();
            await page.getByRole('radio', { name: mode, exact: true }).click();
            await page.keyboard.press('Escape');
            await endExits(page);
            await expect(optionsDialog(page)).toHaveCount(0);
            await engineChip(page).click();
            await openedFully(page);
            await page.keyboard.press('Escape');
            await page.waitForTimeout(lag);
            await expect(panelLeaving(page)).toHaveCount(1);
          }
          await page.keyboard.press(key);
          if (mode === 'Record') await expectEnterStopsTheTake(page, 'Enter');
          else {
            await expect(coldRunning(page)).toBeVisible();
            await endExits(page);
            await staysOnThePage(page);
            await expect(recordOptions(page)).not.toBeFocused();
            await expect(engineChip(page)).not.toBeFocused();
            await pastStartGuard(page);
            await page.keyboard.press('Enter');
            await expect(coldRunning(page)).toHaveCount(0, { timeout: STOP_WITHIN_MS });
            await quiet(page);
            await expect(optionsDialog(page)).toHaveCount(0);
            await expect(enginePanel(page)).toHaveCount(0);
          }
        });
      }
    }
  }
}

/** The popup takes focus a moment after it opens; a pedal fires when the narrator likes, so the key is pressed once focus is inside it (a condition, not a wait). */
const focusInsidePopup = (page: Page) =>
  expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="menu"], [data-popover-popup], [role="dialog"]'))).toBe(true);

// The pedal's Space with a popup still OPEN (#4181): it sends Escape to the popup that has focus and starts the take in the same tick, before the popup has begun to leave, so there was
// nothing to mark and the exit's hand-back put focus on the trigger: the next footswitch Enter reopened the popup with the take recording.
test.describe('the pedal Space with a popup open, with motion on', () => {
  test('pedal Space with Record options open starts the take and the first Enter stops it', async ({ page }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await expect(optionsDialog(page)).toBeVisible();
    await focusInsidePopup(page);
    await page.keyboard.press('Space');
    await expectEnterStopsTheTake(page, 'Enter');
  });

  test('pedal Space with Text settings open starts the take and the first Enter stops it', async ({ page }) => {
    await openBoothWithMotion(page);
    await page.getByRole('button', { name: 'Text settings' }).click();
    await expect(page.locator('[data-popover-popup]')).toBeVisible();
    await focusInsidePopup(page);
    await page.keyboard.press('Space');
    await expectEnterStopsTheTake(page, 'Enter');
    await expect(page.getByRole('button', { name: 'Text settings' })).not.toBeFocused();
  });

  test('pedal Space with the chapter list open in Cold read starts the cold read and the first Enter stops it', async ({ page }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
    await page.keyboard.press('Escape');
    await endExits(page);
    await expect(optionsDialog(page)).toHaveCount(0);
    await chapterButton(page).click();
    await expect(page.getByRole('menuitemradio', { checked: true })).toBeVisible();
    await focusInsidePopup(page);
    await page.keyboard.press('Space');
    await expect(coldRunning(page)).toBeVisible();
    await endExits(page);
    await staysOnThePage(page);
    await expect(chapterButton(page)).not.toBeFocused();
    await pastStartGuard(page);
    await page.keyboard.press('Enter');
    await expect(coldRunning(page)).toHaveCount(0, { timeout: STOP_WITHIN_MS });
    await quiet(page);
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(alertQuestion(page)).toHaveCount(0);
  });
});

// R before a take is Record (#3858), so it is a take key too: Escape on Record options, R inside the exit.
for (const lag of [20, 60]) {
  test(`Escape on Record options, ${lag} ms later R starts the take and Enter stops it instead of opening the options`, async ({ page }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await expect(optionsDialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(lag);
    await expect(leavingNow(page)).toHaveCount(1);
    await page.keyboard.press('r');
    await expectEnterStopsTheTake(page, 'Enter');
  });
}

// What the rule must not break: with no key in between, Escape still gives focus back to the control that opened the popup.
test('Escape on Record options with no key after it still gives focus back to Record options, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await recordOptions(page).click();
  await expect(optionsDialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await endExits(page);
  await expect(recordOptions(page)).toBeFocused();
});

test('Escape on the engine panel with no key after it still gives focus back to the Recording setup chip, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await engineChip(page).click();
  await openedFully(page);
  await page.keyboard.press('Escape');
  await endExits(page);
  await expect(engineChip(page)).toBeFocused();
});

test('Escape on the chapter list with no key after it still gives focus back to the chapter button, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await chapterButton(page).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await endExits(page);
  await expect(chapterButton(page)).toBeFocused();
});

// A key the Booth refuses (a voice key in Cold read: a notice, no take) did not take the page's focus: the popover's own hand-back stands.
test('a voice key refused in Cold read leaves Record options its hand-back, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await escapeFromOptions(page, 'Cold read', 20);
  await page.keyboard.press('Numpad1');
  await endExits(page);
  await expect(recordOptions(page)).toBeFocused();
  await quiet(page);
  await expect(stop(page)).toHaveCount(0);
});

// A menu that has been closed stays drawn for its exit with its highlighted item focused: the Enter of a footswitch inside that exit pressed the item (#4183). With a take running the
// right-click menu's "Roll again" ran and the take went on recording; the Editing DAW tools and Story Bible More actions menus opened their dialog. A leaving menu takes no press.
const menuItem = (page: Page, name: string | RegExp) => page.getByRole('menuitem', { name });

/** ArrowDown until the item named `name` is the focused one: what a narrator who walked to it does before Escape. */
async function highlight(page: Page, name: string | RegExp, timeout = 5_000): Promise<void> {
  for (let step = 0; step < 14; step++) {
    // Bounded: a menu that has gone fails here, not by the test's own timeout.
    if (await menuItem(page, name).evaluate((item) => document.activeElement === item, undefined, { timeout })) return;
    await page.keyboard.press('ArrowDown');
  }
  throw new Error(`could not walk to ${name}`);
}

/** A take runs and the right-click menu is open on a word, with "Roll again" or `item` highlighted by the arrow keys. */
async function rightClickDuringTake(page: Page, item?: string | RegExp): Promise<void> {
  await openBoothWithMotion(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(stop(page)).toBeVisible();
  await pastStartGuard(page);
  // A word that is in the window now: the reading follows the take, and `showChapterTop` (which wheels and re-measures a word for seconds) can lose its word to a re-render on a loaded machine.
  const index = await page.locator('[data-booth-text] [data-word]').evaluateAll((words) => {
    const height = window.innerHeight;
    return words.findIndex((word) => {
      const box = word.getBoundingClientRect();
      return box.left > 40 && box.right < window.innerWidth - 40 && box.top > 160 && box.bottom < height * 0.7;
    });
  });
  expect(index).toBeGreaterThanOrEqual(0);
  await page.locator('[data-booth-text] [data-word]').nth(index).click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  // No item: the menu opened by the pointer keeps focus on its own popup until an arrow moves it onto a row.
  if (item !== undefined) await highlight(page, item, 3_000);
}

/** The one key stops the take: with no second key the DAW stops recording, and no item ran. */
async function expectThisKeyStoppedTheTake(page: Page, key: 'Enter' | 'NumpadEnter'): Promise<void> {
  await page.keyboard.press(key);
  // Without the fix the take is not stopped at all until a second Enter, so any wait tells the two apart. The stop itself reaches the DAW in tens of milliseconds on a quiet machine, and a
  // fixed 500 ms missed on a starved one (#4199): the bound is a generous one, not a latency the case measures.
  await expect.poll(() => dawRecording(page), { timeout: STOP_WITHIN_MS }).toBe(false);
  await expect(stop(page)).toHaveCount(0);
  await expect(page.getByText(/Rolling again/)).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
}

for (const lag of [20, 60]) {
  for (const key of ['Enter', 'NumpadEnter'] as const) {
    test(`${key} ${lag} ms into the right-click menu's exit during a take presses no item and stops the take, with motion on`, async ({ page }) => {
      await rightClickDuringTake(page, /^Roll again/);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(lag);
      await expect(leavingNow(page)).toHaveCount(1);
      await expectThisKeyStoppedTheTake(page, key);
      // The exit ends with focus on the page, not on a control the next Enter would press.
      await endExits(page);
      await staysOnThePage(page);
    });
  }
}

// The usual mouse path: a right click, no arrow (or a row hovered and the pointer moved off), Escape, the footswitch. Focus is on the menu's own popup, not on a row.
for (const how of ['no arrow key', 'the pointer moved off the menu'] as const) {
  for (const lag of [20, 60]) {
    for (const key of ['Enter', 'NumpadEnter'] as const) {
      test(`${key} ${lag} ms into the exit of the right-click menu with ${how} stops the take, with motion on`, async ({ page }) => {
        await rightClickDuringTake(page);
        if (how === 'the pointer moved off the menu') {
          await menuItem(page, /^Roll again/).hover();
          await page.mouse.move(4, 4);
        }
        // Focus is on the menu's own popup, not on a row: the case exercises the popup clause, not the item one.
        await expect.poll(() => page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('menu');
        await page.keyboard.press('Escape');
        await page.waitForTimeout(lag);
        await expect(leavingNow(page)).toHaveCount(1);
        await expectThisKeyStoppedTheTake(page, key);
        // The exit ends with focus on the page, as it does after a key that went to an item.
        await endExits(page);
        await staysOnThePage(page);
      });
    }
  }
}

// The menu left by a pick: "Bookmark here" by Enter or by a click, and the footswitch's Enter 20 ms into the exit.
for (const how of ['Enter', 'click'] as const) {
  test(`Enter 20 ms after picking Bookmark here by ${how} stops the take, with motion on`, async ({ page }) => {
    await rightClickDuringTake(page, /^Bookmark here/);
    if (how === 'Enter') await page.keyboard.press('Enter');
    else await menuItem(page, /^Bookmark here/).click();
    await page.waitForTimeout(20);
    await expect(leavingNow(page)).toHaveCount(1);
    await expectThisKeyStoppedTheTake(page, 'Enter');
  });
}

test('Escape twice, then Enter 20 ms later, stops the take, with motion on', async ({ page }) => {
  await rightClickDuringTake(page, /^Roll again/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(20);
  await expectThisKeyStoppedTheTake(page, 'Enter');
});

// The chapter list's items are menu items too: with a cold read running (the picker stays on) a footswitch Enter in its exit stops the cold read (a #4190 cell).
for (const lag of [20, 60]) {
  test(`Enter ${lag} ms into the exit of the chapter list during a cold read stops it, with motion on`, async ({ page }) => {
    await openBoothWithMotion(page);
    await recordOptions(page).click();
    await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
    await page.keyboard.press('Escape');
    // The set-up popup is not what the case is about: its held exit ends here.
    await endExits(page);
    await expect(optionsDialog(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Cold read$/ }).click();
    await expect(coldRunning(page)).toBeVisible();
    await pastStartGuard(page);
    const before = await leaveChapterListFromKeyboard(page, lag);
    await page.keyboard.press('Enter');
    await expect(coldRunning(page)).toHaveCount(0, { timeout: STOP_WITHIN_MS });
    // A pick of a chapter by that Enter would change the picker's label.
    await expect(chapterButton(page)).toHaveAttribute('aria-label', before ?? '');
  });
}

// No take running: an Enter in the menu's exit stays swallowed. It presses no item and starts no take (a double Enter on a pick must not record).
for (const lag of [20, 60]) {
  test(`a double Enter on a pick, the second ${lag} ms into the right-click menu's exit with no take running, starts no take, with motion on`, async ({
    page,
  }) => {
    await openBoothWithMotion(page);
    await showChapterTop(page);
    await page.locator('[data-word]').nth(40).click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await highlight(page, /^Bookmark here/);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(lag);
    await expect(leavingNow(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await endExits(page);
    await quiet(page);
    await expect(stop(page)).toHaveCount(0);
    expect(await dawRecording(page)).toBeFalsy();
    await staysOnThePage(page);
  });
}

// No take running: the chord (Ctrl+Alt+Space) inside the exit starts the cold read, and the highlighted item must not run with it ("Read to here" would mark the chapter's stopping place).
for (const lag of [20, 60]) {
  test(`Ctrl+Alt+Space ${lag} ms into the right-click menu's exit presses no item and starts the cold read, with motion on`, async ({ page }) => {
    await openBoothWithMotion(page);
    await showChapterTop(page);
    await page.locator('[data-word]').nth(40).click({ button: 'right' });
    await expect(page.getByRole('menu')).toBeVisible();
    await highlight(page, /^Read to here/);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(lag);
    await expect(leavingNow(page)).toHaveCount(1);
    await page.keyboard.press('Control+Alt+Space');
    await expect(coldRunning(page)).toBeVisible();
    await endExits(page);
    await quiet(page);
    await expect(page.getByRole('button', { name: /^Read to here/ })).toHaveCount(0);
    expect(await dawRecording(page)).toBeFalsy();
    await staysOnThePage(page);
  });
}

for (const lag of [20, 60]) {
  test(`Enter ${lag} ms into the exit of the Editing DAW tools menu opens no dialog, with motion on`, async ({ page }) => {
    await page.goto('/?mockChapterLink=confirmed');
    await page.waitForLoadState('networkidle');
    await goToPage(page, 'Editing');
    await holdExits(page);
    const tools = page.getByRole('button', { name: 'DAW tools' });
    await tools.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menu').getByText('Reading the REAPER project…')).toHaveCount(0);
    await highlight(page, /^Prepare chapter render/);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(lag);
    await expect(leavingNow(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await endExits(page);
    await quiet(page);
    await expect(page.getByRole('dialog', { name: /Prepare chapter render/ })).toHaveCount(0);
    await expect(tools).toBeFocused();
  });

  test(`Enter ${lag} ms into the exit of the Story Bible More actions menu opens no dialog, with motion on`, async ({ page }) => {
    await page.goto('/?mockVoiceFolders=1');
    await page.waitForLoadState('networkidle');
    await goToPage(page, 'Story Bible');
    await holdExits(page);
    const more = page.getByRole('button', { name: 'More actions' });
    await more.focus();
    await page.keyboard.press('Enter');
    await highlight(page, /^Scan the manuscript/);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(lag);
    await expect(leavingNow(page)).toHaveCount(1);
    await page.keyboard.press('Enter');
    await endExits(page);
    await quiet(page);
    await expect(page.getByRole('dialog', { name: /Scan the manuscript/ })).toHaveCount(0);
    await expect(more).toBeFocused();
  });
}

// A chord is the page's, not the item's, when the popup is still OPEN (#4195): Base UI presses a focused item on the keydown of Space whatever else is held, so Ctrl+Alt+Space picked the
// highlighted chapter of an open list (and, with the list closed by that pick, asked "Stop recording?" with a take running), and pressed "Bookmark here" of the open right-click menu.
// The popup stays open and nothing starts: the Booth says no to the chord while a popup has the keyboard.
for (const mode of ['Record', 'Cold read'] as const) {
  for (const how of ['keyboard', 'click'] as const) {
    test(`Ctrl+Alt+Space with the chapter list open (by the ${how}) in ${mode} picks no chapter and starts nothing, with motion on`, async ({ page }) => {
      await openBoothWithMotion(page);
      if (mode === 'Cold read') {
        await recordOptions(page).click();
        await page.getByRole('radio', { name: 'Cold read', exact: true }).click();
        await page.keyboard.press('Escape');
        await endExits(page);
        await expect(optionsDialog(page)).toHaveCount(0);
      }
      const before = await chapterButton(page).getAttribute('aria-label');
      if (how === 'keyboard') {
        await chapterButton(page).focus();
        await page.keyboard.press('Enter');
        await expect(page.locator('[role="menuitemradio"]:focus')).toHaveCount(1);
      } else {
        await chapterButton(page).click();
        await expect(page.getByRole('menu')).toBeVisible();
        // Opened by a click no item is highlighted yet, so the chord would have nothing to press: the pointer walks onto a chapter that is not the current one, as a narrator's does.
        await page.getByRole('menuitemradio', { checked: false }).first().hover();
      }
      await expect(page.locator('[role="menuitemradio"][data-highlighted]')).toHaveCount(1);
      await expect(page.locator('[role="menuitemradio"]:focus')).toHaveCount(1);
      // The item the chord would press is not the current chapter: a pick would change the picker's label, so the label check below can fail.
      await expect(page.locator('[role="menuitemradio"]:focus')).toHaveAttribute('aria-checked', 'false');
      await page.keyboard.press('Control+Alt+Space');
      // Past the time a pick would have shown itself: the list is still there, the chapter is the same, and nothing is recording or asking.
      await quiet(page);
      await expect(page.getByRole('menu')).toBeVisible();
      // Visible is not enough: a menu that a pick had closed stays on screen while its exit is held. It is open, not leaving.
      await expect(leavingNow(page)).toHaveCount(0);
      await expect(chapterButton(page)).toHaveAttribute('aria-label', before ?? '');
      await expect(coldRunning(page)).toHaveCount(0);
      await expect(stop(page)).toHaveCount(0);
      await expect(alertQuestion(page)).toHaveCount(0);
      expect(await dawRecording(page)).toBeFalsy();
      // The list is still an ordinary open list: Escape closes it and focus goes back to its button.
      await page.keyboard.press('Escape');
      await endExits(page);
      await expect(chapterButton(page)).toBeFocused();
    });
  }
}

test('Ctrl+Alt+Space with the right-click menu open presses no item and starts nothing, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await showChapterTop(page);
  await page.locator('[data-word]').nth(40).click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await highlight(page, /^Read to here/);
  await page.keyboard.press('Control+Alt+Space');
  await quiet(page);
  await expect(page.getByRole('menu')).toBeVisible();
  // Visible is not enough: a menu that a press had closed stays on screen while its exit is held. It is open, not leaving.
  await expect(leavingNow(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Read to here/ })).toHaveCount(0);
  await expect(coldRunning(page)).toHaveCount(0);
  await expect(stop(page)).toHaveCount(0);
  expect(await dawRecording(page)).toBeFalsy();
});

// A button of the engine panel is a toolbar item: Base UI pressed it on the keydown of the chord's Space although the Booth had refused the chord.
test('Ctrl+Alt+Space on a focused button of the open engine panel opens no dialog, and a plain Space still does, with motion on', async ({ page }) => {
  await openBoothWithMotion(page);
  await engineChip(page).click();
  await openedFully(page);
  const cleanup = page.getByRole('button', { name: 'Open the cleanup tools', exact: true });
  await cleanup.focus();
  await page.keyboard.press('Control+Alt+Space');
  await quiet(page);
  await expect(page.getByRole('dialog', { name: 'Cleanup tools' })).toHaveCount(0);
  await expect(enginePanel(page)).toBeVisible();
  expect(await dawRecording(page)).toBeFalsy();
  await expect(coldRunning(page)).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(page.getByRole('dialog', { name: 'Cleanup tools' })).toBeVisible();
});
