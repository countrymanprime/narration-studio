// The take keys beat focus in the Booth (#4175, owner rule): Space starts or stops a take wherever focus is and whatever is open, and closes the popup that is open; Enter and the numpad's Enter do
// the same with no picker open. An open picker (a menu, a list, a popover) keeps Enter (#4339): it chooses there and never starts or stops a take (`booth-enter-picker.spec.ts` says what it
// chooses). This opens every popup the Booth has, from the keyboard's own point of view (focus inside it, and on the control that opened it), and presses each take key. The exits are held open
// (`holdExits`, `endExits`: the popup is still leaving when the key lands), a check for what must not happen waits the quiet period after the exit has ended (`quiet`), and no case waits a fixed time
// for a thing to start.
// What else keeps the key: a question or dialog, and Space in a text-entry control. Shift+Enter and Shift+Space are not the take: they press the focused control.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { key, pressedApart } from './helpers/pressedApart';
import { endExits, holdExits, quiet } from './helpers/exitHold';
import { enterHoldOver } from './helpers/enterHold';
import { pastStartGuard } from './helpers/startGuard';
import { boothChapterReady, showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { raiseToast } from './helpers/raiseToast';
import { boothDrivers } from './drivers/booth';

const KEYS = ['Enter', 'NumpadEnter', 'Space'] as const;
type Key = (typeof KEYS)[number];

const stop = (page: Page) => page.getByText('REC', { exact: true });
const recordOptions = (page: Page) => page.getByRole('button', { name: 'Record options' });
const chapterButton = (page: Page) => page.getByRole('button', { name: /^Chapter: .*Change chapter/ });
const engineChip = (page: Page) => page.getByRole('button', { name: /^Recording setup/ });
const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);
const POPUPS = '[role="menu"], [data-popover-popup], [data-slide-over]';
const open = (page: Page) => page.locator(`:is(${POPUPS}):not([data-ending-style])`);

async function openBooth(page: Page, query = '?mockVoiceFolders=1', recordReady = true): Promise<void> {
  await page.goto(`/${query}`);
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  if (recordReady) await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
  // The popup really animates here (no settlePage): the exit is what is held.
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(false);
  await holdExits(page);
}

type Surface = {
  name: string;
  /** Opens the popup; returns the control that opened it (null for a right click) and a control inside the popup that can have focus. */
  open: (page: Page) => Promise<{ trigger: Locator | null; inside: Locator }>;
  /** Focus opens in a search box: Space types there (its own case below), so Space inside the popup is not a take key. */
  typesSpace?: true;
  /** A panel of settings, not a picker: Enter there is still the take. */
  notAPicker?: true;
};

/**
 * Opens the chapter list with the pointer and waits for focus on the chapter shown. The list is visible a frame before it takes focus, and a key pressed in between
 * goes to the button that opened it: Enter there chose nothing and left the list open (#4495).
 */
async function openChapterList(page: Page): Promise<void> {
  await chapterButton(page).click();
  await expect(page.getByRole('menuitemradio', { checked: true })).toBeFocused();
}

const SURFACES: Surface[] = [
  {
    name: 'Record options',
    notAPicker: true,
    open: async (page) => {
      await recordOptions(page).click();
      const popup = page.getByRole('dialog', { name: 'Record options' });
      await expect(popup).toBeVisible();
      return { trigger: recordOptions(page), inside: popup.getByRole('radio').first() };
    },
  },
  {
    name: 'Text settings',
    notAPicker: true,
    open: async (page) => {
      const trigger = page.getByRole('button', { name: 'Text settings' });
      await trigger.click();
      const popup = page.getByRole('dialog', { name: /text settings/i });
      await expect(popup).toBeVisible();
      return { trigger, inside: popup.getByRole('slider').first() };
    },
  },
  {
    name: 'the chapter list',
    open: async (page) => {
      await openChapterList(page);
      return { trigger: chapterButton(page), inside: page.getByRole('menuitemradio').first() };
    },
  },
  {
    name: 'the engine panel',
    notAPicker: true,
    open: async (page) => {
      await engineChip(page).click();
      await expect(page.locator('[data-slide-over]')).toBeVisible();
      await page.evaluate(() => Promise.all((document.querySelector('[data-slide-over]')?.getAnimations() ?? []).map((animation) => animation.finished)));
      // The panel is modal: the chip behind it cannot take focus while it is open.
      return { trigger: null, inside: page.locator('[data-slide-over]').getByRole('button').first() };
    },
  },
  {
    name: 'the right-click menu',
    open: async (page) => {
      await showChapterTop(page);
      await page.locator('[data-word]').nth(40).click({ button: 'right' });
      await expect(page.getByRole('menu')).toBeVisible();
      return { trigger: null, inside: page.getByRole('menuitem').first() };
    },
  },
  {
    name: 'the speaker list',
    typesSpace: true,
    open: async (page) => {
      const trigger = page.getByRole('button', { name: /^Speaker Hatter\. Change speaker/ });
      await showChapterTop(page, trigger);
      await trigger.click();
      const popup = page.locator('[data-popover-popup]').last();
      await expect(popup).toBeVisible();
      return { trigger, inside: popup.getByRole('combobox').first() };
    },
  },
  {
    name: 'the voice list',
    typesSpace: true,
    open: async (page) => {
      const trigger = page.getByRole('button', { name: /^Voice:.*Narrator/ });
      await trigger.click();
      const popup = page.getByRole('dialog', { name: 'Voices' });
      await expect(popup).toBeVisible();
      return { trigger, inside: popup.getByRole('combobox').first() };
    },
  },
];

/** The popup triggers the page has by their names: a trigger that is not in `SURFACES` has no sweep, so it fails here before any case runs. */
const SWEPT_TRIGGERS = ['Chapter', 'Record options', 'Text settings', 'Recording setup', 'Speaker', 'Voice'];
test('every popup trigger of the Booth is swept', async ({ page }) => {
  await openBooth(page);
  const names = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[aria-haspopup]'))
      .filter((trigger) => !(trigger as HTMLButtonElement).disabled)
      .map((trigger) => trigger.getAttribute('aria-label') ?? trigger.textContent?.trim() ?? ''),
  );
  const unswept = names.filter((name) => !SWEPT_TRIGGERS.some((known) => name.startsWith(known)));
  expect(unswept, 'a popup trigger that no SURFACES entry opens: add it').toEqual([]);
});

const press = (page: Page, key: Key) => page.keyboard.press(key);

/** Where focus is once the popup has gone: on the page's <main> (not the trigger, which would draw its focus ring and open its tooltip over the text, and not <body>, where the next Tab starts at the skip link). */
async function expectFocusOnThePage(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  // <main> itself matches :focus-visible and draws no ring; any other control that does is the trigger's ring over the text.
  expect(await page.evaluate(() => Array.from(document.querySelectorAll(':focus-visible')).filter((el) => el.tagName !== 'MAIN').length)).toBe(0);
}

for (const surface of SURFACES) {
  for (const where of ['inside the popup', 'on the control that opened it'] as const) {
    for (const key of KEYS) {
      const picks = !surface.notAPicker && key !== 'Space';
      const outcome = picks
        ? 'is the picker’s: no take starts, and the key is the take once it has closed'
        : 'starts the take once, closes the popup and presses nothing; the next press stops it';
      test(`${key} ${where} of ${surface.name} ${outcome}`, async ({ page }) => {
        await openBooth(page);
        const { trigger, inside } = await surface.open(page);
        if (surface.typesSpace && key === 'Space' && where === 'inside the popup') return;
        if (where === 'on the control that opened it') {
          if (!trigger) return;
          await trigger.focus();
        } else {
          await inside.focus();
        }
        await press(page, key);
        if (picks) {
          await endExits(page);
          await quiet(page);
          expect(await dawRecording(page)).toBeFalsy();
          // A choice closes the picker; a key with nothing to choose leaves it open.
          for (let layer = 0; layer < 2 && (await open(page).count()) > 0; layer++) {
            await page.keyboard.press('Escape');
            await endExits(page);
          }
          await expect(open(page)).toHaveCount(0);
          // What a choice opened (a confirm, a note) is not this case's subject.
          if ((await page.getByRole('dialog').or(page.getByRole('alertdialog')).count()) > 0) return;
          await pastStartGuard(page);
          await press(page, key);
          await expect(stop(page)).toBeVisible();
          expect(await dawRecording(page)).toBe(true);
          return;
        }
        await expect(stop(page)).toBeVisible();
        await endExits(page);
        await expect(open(page)).toHaveCount(0);
        await quiet(page);
        await expectFocusOnThePage(page);
        // Exactly one start: the take is running, no question and no second popup.
        expect(await dawRecording(page)).toBe(true);
        await expect(page.getByRole('alertdialog')).toHaveCount(0);
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await pastStartGuard(page);
        await press(page, key);
        await expect(stop(page)).toHaveCount(0);
        expect(await dawRecording(page)).toBe(false);
        await quiet(page);
        await expect(open(page)).toHaveCount(0);
        await expectFocusOnThePage(page);
      });
    }
  }
}

// The engine panel behind a note an icon opened (a focused icon shows its tooltip, a popover) or a row's "More actions" menu: an Escape closes one layer, so the take key's first Escape went to the note or
// the menu and left the panel open over half the script. The take key closes every layer it found, a frame at a time.
for (const how of ['an icon button with its note open', 'a row menu open'] as const) {
  for (const key of KEYS) {
    // A row menu is a picker: Enter there chooses its item and starts no take (#4339). A note is not one.
    const picks = how === 'a row menu open' && key !== 'Space';
    // The narrator tabbed to that icon: Enter presses it (#5145).
    const presses = how === 'an icon button with its note open' && key !== 'Space';
    const outcome = picks ? 'is the menu’s and starts no take' : presses ? 'presses the button and starts no take' : 'starts the take and closes the panel';
    test(`${key} on the engine panel with ${how} ${outcome}`, async ({ page }) => {
      await openBooth(page);
      await engineChip(page).click();
      await expect(page.locator('[data-slide-over]')).toBeVisible();
      await page.evaluate(() => Promise.all((document.querySelector('[data-slide-over]')?.getAnimations() ?? []).map((animation) => animation.finished)));
      const panel = page.locator('[data-slide-over]');
      if (how === 'an icon button with its note open') {
        // Tab walks to the icon, as a keyboard narrator does: its note opens on the keyboard focus.
        const icon = panel.getByRole('button', { name: 'Change the linked file' });
        await panel.getByRole('button', { name: 'Close the engine panel' }).focus();
        for (let step = 0; step < 12 && !(await icon.evaluate((el) => el === document.activeElement)); step++) await page.keyboard.press('Tab');
        await expect(icon).toBeFocused();
        await expect(page.getByRole('tooltip')).toHaveCount(1);
      } else {
        const more = panel.getByRole('button', { name: /^More actions for / }).first();
        await more.scrollIntoViewIfNeeded();
        await more.click();
        await expect(page.getByRole('menu')).toBeVisible();
      }
      await press(page, key);
      if (picks || presses) {
        await endExits(page);
        await quiet(page);
        expect(await dawRecording(page)).toBeFalsy();
        if (presses) await expect(panel).toBeVisible();
        return;
      }
      await expect(stop(page)).toBeVisible();
      await endExits(page);
      await expect(panel).toHaveCount(0);
      await expect(open(page)).toHaveCount(0);
      await quiet(page);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      expect(await dawRecording(page)).toBe(true);
    });
  }
}

// A button of the panel the narrator clicked or tabbed to is pressed by Enter (#5145); focus the panel placed itself is still the take's (the surfaces above).
for (const how of ['tabbed to', 'clicked'] as const) {
  for (const key of ['Enter', 'NumpadEnter'] as const) {
    test(`${key} on a button of the engine panel ${how} presses it`, async ({ page }) => {
      await openBooth(page);
      await engineChip(page).click();
      const panel = page.locator('[data-slide-over]');
      await expect(panel).toBeVisible();
      await page.evaluate(() => Promise.all((document.querySelector('[data-slide-over]')?.getAnimations() ?? []).map((animation) => animation.finished)));
      const button = panel.getByRole('button', { name: 'Show what each recording tool can do' });
      const opened = page.getByRole('dialog', { name: 'What each tool can do' });
      if (how === 'clicked') {
        await button.click();
        await expect(opened).toBeVisible();
        await page.keyboard.press('Escape');
        await endExits(page);
        await expect(opened).toHaveCount(0);
      } else {
        for (let step = 0; step < 60 && !(await button.evaluate((el) => el === document.activeElement)); step++) await page.keyboard.press('Tab');
      }
      await expect(button).toBeFocused();
      await press(page, key);
      await expect(opened).toBeVisible();
      await quiet(page);
      expect(await dawRecording(page)).toBeFalsy();
    });
  }
}

// Enter on the panel's own Close closes it; the second Enter of a double press lands on the Booth and starts nothing.
test('a double Enter on the engine panel’s Close starts no take', async ({ page }) => {
  await openBooth(page);
  await engineChip(page).click();
  const panel = page.locator('[data-slide-over]');
  await expect(panel).toBeVisible();
  await page.evaluate(() => Promise.all((document.querySelector('[data-slide-over]')?.getAnimations() ?? []).map((animation) => animation.finished)));
  const close = panel.getByRole('button', { name: 'Close the engine panel' });
  for (let step = 0; step < 60 && !(await close.evaluate((el) => el === document.activeElement)); step++) await page.keyboard.press('Tab');
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await endExits(page);
  await expect(panel).toHaveCount(0);
  await quiet(page);
  expect(await dawRecording(page)).toBeFalsy();
});

// Stop stops any take: Space on a button of the panel the narrator moved to still stops it, and so does Enter on the panel's own focus.
test('Space on a tabbed-to button of the engine panel starts and stops the take', async ({ page }) => {
  await openBooth(page);
  for (const recording of [true, false]) {
    await engineChip(page).click();
    const panel = page.locator('[data-slide-over]');
    const settings = panel.getByRole('button', { name: 'Recording settings' });
    for (let step = 0; step < 60 && !(await settings.evaluate((el) => el === document.activeElement)); step++) await page.keyboard.press('Tab');
    await expect(settings).toBeFocused();
    await press(page, 'Space');
    await endExits(page);
    await expect(panel).toHaveCount(0);
    await expect.poll(() => dawRecording(page)).toBe(recording);
    if (recording) await pastStartGuard(page);
  }
});

// A track or folder picker opened inside the engine panel (a popover with a search box over the panel): Space types in the box, and Enter is the picker's (#4339), so no take starts.
test('Enter in the picker opened inside the engine panel starts no take; Space types', async ({ page }) => {
  await openBooth(page);
  await engineChip(page).click();
  const panel = page.locator('[data-slide-over]');
  await expect(panel).toBeVisible();
  await panel
    .getByRole('button', { name: /Choose a (track|folder)$/ })
    .first()
    .click();
  const search = page.getByLabel(/^Search tracks$/);
  await expect(search).toBeFocused();
  await page.keyboard.press('Space');
  await expect(search).toHaveValue(' ');
  await search.fill('');
  await page.keyboard.press('Enter');
  await endExits(page);
  await quiet(page);
  // Nothing is highlighted while focus is in this tree's search box, so there is nothing to choose and the picker stays.
  await expect(search).toBeFocused();
  expect(await dawRecording(page)).toBeFalsy();
});

test('a take key stops a running take from the open engine panel without leaving the Booth (the panel closes on one Escape, the Booth stays)', async ({
  page,
}) => {
  await openBooth(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(stop(page)).toBeVisible();
  await engineChip(page).click();
  await expect(page.locator('[data-slide-over]')).toBeVisible();
  await pastStartGuard(page);
  await page.keyboard.press('Enter');
  await expect(stop(page)).toHaveCount(0);
  await endExits(page);
  await quiet(page);
  // The Escape the take key sent to close the panel did not reach the Booth's own Escape (`booth.exit`): no "Stop recording?" and still on the page.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();
});

// #4175 item 1: after Escape closes a popup, focus is back on its trigger, and a take key there starts the take instead of opening the popup again.
for (const name of ['Text settings', 'the speaker list', 'the voice list'] as const) {
  for (const key of ['Enter', 'Space'] as const) {
    test(`${key} on the trigger of ${name} after Escape closed it starts the take and does not reopen it`, async ({ page }) => {
      await openBooth(page);
      const surface = SURFACES.find((candidate) => candidate.name === name)!;
      const { trigger } = await surface.open(page);
      await page.keyboard.press('Escape');
      await endExits(page);
      await expect(open(page)).toHaveCount(0);
      await expect(trigger!).toBeFocused();
      await press(page, key);
      await expect(stop(page)).toBeVisible();
      await quiet(page);
      await expect(open(page)).toHaveCount(0);
      expect(await dawRecording(page)).toBe(true);
    });
  }
}

// #4200, the Booth half: with the chapter list open, a held Enter chooses the highlighted chapter once (the one shown, so nothing changes) and its repeats start nothing and reopen nothing.
test('a held Enter with the chapter list open chooses once and starts no take', async ({ page }) => {
  await openBooth(page);
  const before = await chapterButton(page).getAttribute('aria-label');
  await openChapterList(page);
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await endExits(page);
  await quiet(page);
  await expect(open(page)).toHaveCount(0);
  await expect(chapterButton(page)).toHaveAttribute('aria-label', before ?? '');
  expect(await dawRecording(page)).toBeFalsy();
});

test.describe('what keeps the key, and what does not count as the take', () => {
  test('Shift+Enter and Shift+Space press the focused control and start nothing', async ({ page }) => {
    await openBooth(page);
    for (const key of ['Shift+Enter', 'Shift+Space']) {
      await recordOptions(page).focus();
      await page.keyboard.press(key);
      await expect(page.getByRole('dialog', { name: 'Record options' })).toBeVisible();
      await page.keyboard.press('Escape');
      await endExits(page);
      await expect(page.getByRole('dialog', { name: 'Record options' })).toHaveCount(0);
      expect(await dawRecording(page)).toBeFalsy();
    }
  });

  test('Space in the voice list search types a space and starts nothing; Enter in it picks and starts no take', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Voice:.*Narrator/ }).click();
    const popup = page.getByRole('dialog', { name: 'Voices' });
    await expect(popup).toBeVisible();
    const search = popup.getByRole('combobox', { name: 'Search voices' });
    await search.focus();
    await search.fill('a');
    await page.keyboard.press('Space');
    await expect(search).toHaveValue('a ');
    await quiet(page);
    expect(await dawRecording(page)).toBeFalsy();
    await search.fill('');
    await page.keyboard.press('Enter');
    await endExits(page);
    await expect(open(page)).toHaveCount(0);
    await quiet(page);
    expect(await dawRecording(page)).toBeFalsy();
  });

  for (const key of ['Enter', 'Space'])
    test(`${key} answers "Roll again from ¶ N?" with Keep recording, so the take goes on (#4218)`, async ({ page }) => {
      await openBooth(page, '?mockVoiceFolders=1&mockRollReplaces=1');
      await page.getByRole('button', { name: /^Record$/ }).click();
      await expect(stop(page)).toBeVisible();
      await pastStartGuard(page);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('r');
      const question = page.getByRole('alertdialog', { name: /^Roll again from/ });
      await expect(question.getByRole('button', { name: 'Keep recording' })).toBeFocused();
      await page.keyboard.press(key);
      await expect(question).toBeHidden();
      await quiet(page);
      expect(await dawRecording(page)).toBe(true);
      await expect(stop(page)).toBeVisible();
    });

  // "Stop recording?" is answered by the take key (the owner's decision, #4175): focus opens on the question itself (no button), the key stops the take, and the question closes once nothing records. Keep recording is one Escape away.
  test('"Stop recording?" opens with no button focused; the take key stops the take and leaves no question behind', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await expect(question.getByRole('button').and(page.locator(':focus'))).toHaveCount(0);
    await pastStartGuard(page);
    await page.keyboard.press('Enter');
    await expect(stop(page)).toHaveCount(0);
    await expect(question).toHaveCount(0);
    expect(await dawRecording(page)).toBe(false);
    // Still in the Booth, with nothing left to answer.
    await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  for (const key of ['NumpadEnter', 'Space'] as const) {
    test(`${key} answers "Stop recording?" the same way`, async ({ page }) => {
      await openBooth(page);
      await page.getByRole('button', { name: /^Record$/ }).click();
      await expect(stop(page)).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Escape');
      await expect(page.getByRole('alertdialog', { name: 'Stop recording?' })).toBeVisible();
      await pastStartGuard(page);
      await page.keyboard.press(key);
      await expect(page.getByRole('alertdialog')).toHaveCount(0);
      expect(await dawRecording(page)).toBe(false);
    });
  }

  // The question takes focus a frame after it shows. A Tab pressed before that lands on the focus guard and reaches its last button, not Keep recording (#4316: 22 ms after the
  // Escape in the one run in about 400 that missed it, on a loaded runner). So the case waits, as a narrator would see it, until focus is in the question; the second run holds
  // animation frames back (as `daw-slow-link` and the voice-key spec hold them) so that wait is always needed and a case that stops waiting fails here.
  for (const framesHeld of [false, true]) {
    test(`Keep recording is one Escape away from "Stop recording?", or Tab then Enter, which does what the focused button says${framesHeld ? ' (frames held back)' : ''}`, async ({
      page,
    }) => {
      if (framesHeld) {
        await page.addInitScript(() => {
          const raf = window.requestAnimationFrame.bind(window);
          window.requestAnimationFrame = (callback) => raf((time) => void window.setTimeout(() => callback(time), 300));
        });
      }
      await openBooth(page);
      await page.getByRole('button', { name: /^Record$/ }).click();
      await expect(stop(page)).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Escape');
      const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
      await expect(question).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(question).toHaveCount(0);
      expect(await dawRecording(page)).toBe(true);
      await page.keyboard.press('Escape');
      await expect(question).toBeVisible();
      await expect.poll(() => question.evaluate((el) => el.contains(document.activeElement)), { message: 'the question has taken focus' }).toBe(true);
      await page.keyboard.press('Tab');
      await expect(question.getByRole('button', { name: 'Keep recording' })).toBeFocused();
      // The one exception to the take key: on a focused button of this question Enter does what the button says (the question takes no Enter for its first 400 ms).
      await enterHoldOver(question);
      await page.keyboard.press('Enter');
      await expect(question).toHaveCount(0);
      expect(await dawRecording(page)).toBe(true);
    });
  }

  test('a question opened by a click on a jump menu row opens with no button focused, and the take key stops the take', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.keyboard.press('Control+KeyK');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Script');
    await page
      .getByRole('option', { name: /Script/ })
      .first()
      .click();
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    // No button carries focus (so no ring claims it does what its label says): focus is on the question.
    await expect(question.getByRole('button').and(page.locator(':focus'))).toHaveCount(0);
    await pastStartGuard(page);
    await enterHoldOver(question);
    await page.keyboard.press('Enter');
    await expect(question).toHaveCount(0);
    await expect.poll(() => dawRecording(page)).toBe(false);
  });

  test('"Stop recording?" shows Esc beside Keep recording; Enter on a button the narrator moved to does what it says; a pedal and a rebound key stop the take there', async ({
    page,
  }) => {
    await openBooth(page, '?mockVoiceFolders=1');
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await pastStartGuard(page);
    const open = async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Escape');
      const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
      await expect(question).toBeVisible();
      await enterHoldOver(question);
      return question;
    };
    let question = await open();
    // The cap beside the decline button names its key; the stop button carries no hint (the take key does not press it).
    await expect(question.locator('kbd', { hasText: 'Esc' })).toBeVisible();
    await expect(question.getByRole('button', { name: /^Stop and/ })).not.toHaveAttribute('title', /.+/);
    // Keep recording focused: Enter keeps recording.
    await question.getByRole('button', { name: 'Keep recording' }).focus();
    await page.keyboard.press('Enter');
    await expect(question).toHaveCount(0);
    expect(await dawRecording(page)).toBe(true);
    // A take key waits a second after Keep recording was chosen by one (a bounce must not stop the take it kept).
    await page.waitForTimeout(1100);
    // Stop and leave reached by two Tabs: Enter stops the take and leaves the Booth.
    question = await open();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(question.getByRole('button', { name: /^Stop and leave/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Script' })).toBeVisible();
    await expect.poll(() => dawRecording(page)).toBe(false);
  });

  // The key line of "Stop recording?" (designer, #4209): the caps never break inside themselves, the line wraps between chords, and nothing in the question scrolls.
  test('the take-key line of "Stop recording?" keeps every cap on one line and nothing scrolls, at every size', async ({ page }) => {
    for (const size of [
      { width: 1440, height: 900 },
      { width: 800, height: 600 },
      { width: 480, height: 640 },
    ]) {
      await page.setViewportSize(size);
      await openBooth(page);
      await page.getByRole('button', { name: /^Record$/ }).click();
      await expect(stop(page)).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Escape');
      const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
      await expect(question).toBeVisible();
      const caps = await question
        .locator('kbd')
        .evaluateAll((all) => all.map((cap) => ({ text: cap.textContent, height: cap.getBoundingClientRect().height, lines: cap.getClientRects().length })));
      expect(caps.length).toBeGreaterThan(0);
      for (const cap of caps) {
        expect(cap.height, `${cap.text} at ${size.width}`).toBeLessThanOrEqual(24);
        expect(cap.lines, `${cap.text} at ${size.width}`).toBe(1);
      }
      const body = await question.evaluate((dialog) => {
        const region = dialog.querySelector('[data-dialog-content]')!.parentElement as HTMLElement;
        return { scrollH: region.scrollHeight, clientH: region.clientHeight, scrollW: region.scrollWidth, clientW: region.clientWidth };
      });
      expect(body.scrollW, `no sideways spill at ${size.width}`).toBeLessThanOrEqual(body.clientW);
      if (size.height >= 600) expect(body.scrollH, `no scroll track at ${size.width}`).toBeLessThanOrEqual(body.clientH);
      await expect(question.locator('kbd', { hasText: 'Esc' })).toBeVisible();
      // The keys are in the description as plain words, and the drawn line is hidden from a screen reader.
      const described = await question.evaluate((dialog) => document.getElementById(dialog.getAttribute('aria-describedby')!)?.textContent ?? '');
      expect(described).toMatch(/The take keys are Space, Enter or Num Enter\. They stop the take and stay in the Booth/);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  });

  // The shortcut sheet in the Booth (persona): the Booth's rows lead, Editing's Space is not there, and it opens on no button, so Enter is the take key.
  test("the shortcut sheet in the Booth leads with the Booth, hides Editing's rows, and opens on no button", async ({ page }) => {
    await openBooth(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Shift+Slash');
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading', { level: 3 }).first()).toHaveText('Booth');
    await expect(sheet.getByText('Play or pause the chapter')).toHaveCount(0);
    await expect(sheet.getByRole('button').and(page.locator(':focus'))).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(sheet).toHaveCount(0);
    await expect(stop(page)).toBeVisible();
  });

  // The key strip: Exit keeps the first row, and Shift+/ and Shift+Enter are on it.
  test('the Booth key strip keeps Exit on the first row and names Shift+/ and Shift+Enter', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBooth(page);
    const strip = page.getByRole('note', { name: 'Keyboard shortcuts' });
    await expect(strip.locator('#hint-help\\.shortcuts')).toBeVisible();
    await expect(strip.locator('#hint-booth\\.focused\\.press')).toBeVisible();
    const top = async (id: string) => (await strip.locator(`#${id.replace(/\./g, '\\.')}`).boundingBox())!.y;
    expect(Math.abs((await top('hint-booth.exit')) - (await top('hint-reading.toggle')))).toBeLessThan(2);
  });

  // The question's text takes focus, but a ring on plain text reads as a field: no ring unless the body scrolls.
  test('the focus ring is not drawn around the text of "Stop recording?" when it does not scroll', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    // A body that does not scroll is no region and no tab stop (its role tree is the bare dialog's), and it draws no ring.
    await expect(question.getByRole('region', { name: 'Question' })).toHaveCount(0);
    const body = question.locator('[data-dialog-content]').locator('..');
    await expect(body).toHaveCSS('box-shadow', 'none');
    await page.keyboard.press('Escape');
  });

  // "Show all shortcuts" lands on the Shortcuts list of Appearance & keys, scrolled into view.
  test('Show all shortcuts opens Settings on the Shortcuts list, in view', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.press('Shift+Slash');
    await page.getByRole('button', { name: 'Show all shortcuts' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByLabel('Find a shortcut')).toBeInViewport({ timeout: 15000 });
  });

  // Persona (#4253): with focus on a toast's Undo (F6 or a Tab), the take key starts the take and removes nothing; Shift+Enter presses the button.
  const bookmarkToast = async (page: Page) => {
    await openBooth(page);
    await pastStartGuard(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('b');
    await expect(page.locator('[data-bmk-margin] [data-bm]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Undo' }).first()).toBeVisible();
  };

  test("With focus on a toast's Undo (as F6 leaves it), Space starts a take and removes nothing", async ({ page }) => {
    await bookmarkToast(page);
    await page.getByRole('button', { name: 'Undo' }).first().focus();
    await page.keyboard.press('Space');
    await expect(stop(page)).toBeVisible();
    await expect(page.locator('[data-bmk-margin] [data-bm]')).toHaveCount(1);
  });

  test("With focus on a toast's Undo (as F6 leaves it), Shift+Enter presses it: the bookmark is undone and no take starts", async ({ page }) => {
    await bookmarkToast(page);
    await page.getByRole('button', { name: 'Undo' }).first().focus();
    await page.keyboard.press('Shift+Enter');
    await expect(page.locator('[data-bmk-margin] [data-bm]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Record$/ })).toBeVisible();
  });

  // B19/B24: a take key with a modifier is never a button press, and in this question every take key stops the take: Ctrl+Alt+Space (the mode switch) on a Stop and leave the narrator moved to stops it and stays in the Booth.
  test('Ctrl+Alt+Space in "Stop recording?" stops the take and stays in the Booth, also with Stop and leave focused', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await pastStartGuard(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await enterHoldOver(question);
    await question.getByRole('button', { name: /^Stop and leave/ }).focus();
    await page.keyboard.press('Control+Alt+Space');
    await expect(question).toHaveCount(0);
    await expect.poll(() => dawRecording(page)).toBe(false);
    await expect(page.getByRole('heading', { level: 1, name: 'Booth' })).toBeVisible();
  });

  // B23: when the take key stops the take from the question, focus is in <main>, not on <body>.
  test('after the take key stops the take from "Stop recording?" focus is in the page\'s main area', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await pastStartGuard(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await enterHoldOver(question);
    await page.keyboard.press('Enter');
    await expect(question).toHaveCount(0);
    await expect.poll(() => dawRecording(page)).toBe(false);
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe('MAIN');
  });

  // The keyboard way to choose a speaker: with the search open and an option highlighted, Enter picks it and closes the popup, and no take starts.
  test('in the speaker search Enter picks the highlighted speaker and starts no take', async ({ page }) => {
    await openBooth(page);
    const trigger = page.getByRole('button', { name: /^Speaker Hatter\. Change speaker/ });
    await showChapterTop(page, trigger);
    await trigger.click();
    const popup = page.getByRole('dialog', { name: 'Speaker' });
    await expect(popup).toBeVisible();
    const search = popup.getByRole('combobox').first();
    await search.fill('Alice');
    await expect(popup.getByRole('option', { name: /Alice/ }).first()).toBeVisible();
    await page.keyboard.press('Enter');
    // The exits are held open in this spec: let the popup leave, then it must not come back (a page command that pressed the focused trigger would reopen it).
    await endExits(page);
    await expect(popup).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Speaker Alice\. Change speaker/ }).first()).toBeVisible();
    await expect(stop(page)).toHaveCount(0);
    expect(await dawRecording(page)).toBe(false);
  });

  // B16: Enter on a focused Keep recording keeps the take, and the take key waits a second, so a bounce or a double press does not stop the take it kept.
  test('a second Enter right after Enter on a focused Keep recording does not stop the take it kept', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await pastStartGuard(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await enterHoldOver(question);
    await question.getByRole('button', { name: 'Keep recording' }).focus();
    await pressedApart(page, key('Enter'), 200);
    await expect(question).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(await dawRecording(page)).toBe(true);
  });

  // A bouncing pedal or a double press on the question stops the take once: the second press, inside the stop guard (#3633), starts no new take.
  test('a double press of the take key on "Stop recording?" stops the take once and starts no new one', async ({ page }) => {
    await openBooth(page, '?mockVoiceFolders=1&mockCallLog=1');
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await pastStartGuard(page);
    // Two presses a few milliseconds apart, as a bouncing pedal (sent in one task: a driver's own round trips are not the bounce): main's stop guard (#3633) holds off the start.
    await page.evaluate(() => {
      const press = () => {
        const target = document.activeElement ?? document.body;
        for (const type of ['keydown', 'keyup'])
          target.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
      };
      press();
      press();
    });
    await expect(question).toHaveCount(0);
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => (window.__hostCalls ?? []).map((call) => call.name).filter((n) => n.startsWith('readAloudRecord')));
    expect(seen, 'the second press starts nothing').toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
    expect(await dawRecording(page)).toBe(false);
    await expect(stop(page)).toHaveCount(0);
  });

  test('a second take key 200 ms after the one that stopped the take starts no new take either (the stop guard, #3633)', async ({ page }) => {
    await openBooth(page, '?mockVoiceFolders=1&mockCallLog=1');
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await pastStartGuard(page);
    await pressedApart(page, key('Enter'), 200);
    await expect(question).toHaveCount(0);
    await page.waitForTimeout(700);
    const seen = await page.evaluate(() => (window.__hostCalls ?? []).map((call) => call.name).filter((n) => n.startsWith('readAloudRecord')));
    expect(seen, 'the second press starts nothing').toEqual(['readAloudRecordStart', 'readAloudRecordStop']);
    expect(await dawRecording(page)).toBe(false);
    await expect(stop(page)).toHaveCount(0);
  });

  test('after a refused stop the question opens on Keep recording, has no take key marker, and Enter keeps the take running', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.refuseNextRecord('Disk full.', 'stop'));
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await enterHoldOver(question);
    await question.getByRole('button', { name: /^Stop and leave/ }).click();
    const refused = page.getByRole('alertdialog', { name: 'Could not stop the take' });
    await expect(refused).toBeVisible();
    await expect(refused).not.toHaveAttribute('data-take-key', /.*/);
    await expect(refused.getByRole('button', { name: 'Keep recording' })).toBeFocused();
    await enterHoldOver(refused);
    await page.keyboard.press('Enter');
    await expect(refused).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Booth' })).toBeVisible();
    expect(await dawRecording(page)).toBe(true);
  });

  test('with the shortcut sheet open the take key closes it and starts the take; during a take it stops it', async ({ page }) => {
    await openBooth(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Shift+Slash');
    const sheet = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(stop(page)).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await quiet(page);
    await expectFocusOnThePage(page);
    expect(await dawRecording(page)).toBe(true);
    await pastStartGuard(page);
    await page.keyboard.press('Shift+Slash');
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Space');
    await expect(stop(page)).toHaveCount(0);
    await expect(sheet).toHaveCount(0);
    expect(await dawRecording(page)).toBe(false);
  });

  test('a held Enter starts the take once: its repeats are taken and run nothing', async ({ page }) => {
    await openBooth(page);
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(stop(page)).toBeVisible();
    await quiet(page);
    expect(await dawRecording(page)).toBe(true);
  });

  test('a number box in an open popup commits its value when the take key closes the popup (blur)', async ({ page }) => {
    // Audacity has no pre-roll of its own, so Record options offers the app's "Punch pre-roll (seconds)" box.
    await openBooth(page, '?mockDaw=Audacity', false);
    await recordOptions(page).click();
    const box = page.getByRole('textbox', { name: /Punch pre-roll/ }).or(page.getByRole('spinbutton', { name: /Punch pre-roll/ }));
    await box.fill('3');
    // Whether or not Audacity can record here, the take key took the key and closed the popup, so the box was blurred and committed.
    await page.keyboard.press('Enter');
    await endExits(page);
    await expect(page.getByRole('dialog', { name: 'Record options' })).toHaveCount(0);
    await quiet(page);
    await recordOptions(page).click();
    await expect(page.getByRole('textbox', { name: /Punch pre-roll/ }).or(page.getByRole('spinbutton', { name: /Punch pre-roll/ }))).toHaveValue(/^3/);
  });
});

// At 800 px the side panel is a drawer over the text. A take key closes the popup that is open over it (Text settings) with its Escape, and the drawer stays: the drawer's own capture-phase Escape listener yields to a popup above it.
test('at 800 px with the drawer open, a take key closes the popover on top and starts the take', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 700 });
  await openBooth(page);
  await page.getByRole('button', { name: 'Toggle the side panel' }).click();
  await expect(page.locator('#booth-side')).toBeVisible();
  await page.getByRole('button', { name: 'Text settings' }).click();
  const popup = page.getByRole('dialog', { name: /text settings/i });
  await expect(popup).toBeVisible();
  await page.keyboard.press('Space');
  await expect(stop(page)).toBeVisible();
  await endExits(page);
  await expect(popup).toHaveCount(0);
  await quiet(page);
  expect(await dawRecording(page)).toBe(true);
  await expect(page.locator('#booth-side')).toBeVisible();
});

// A MIDI pedal (Web MIDI stubbed): learned as another key for "Record or stop" in Settings.
const MIDI_STUB = `(() => { const ls = new Set(); const input = { addEventListener: (t, l) => ls.add(l), removeEventListener: (t, l) => ls.delete(l) };
  const access = { inputs: new Map([['fake', input]]), outputs: new Map(), onstatechange: null };
  navigator.requestMIDIAccess = async () => access;
  window.__midiPress = (note = 64) => { const d = new Uint8Array([0x90, note, 100]); ls.forEach((l) => l({ data: d })); setTimeout(() => { const off = new Uint8Array([0x80, note, 0]); ls.forEach((l) => l({ data: off })); }, 50); return ls.size; };
})();`;
const pedal = (page: Page) => page.evaluate(() => (window as unknown as { __midiPress: () => number }).__midiPress());
/** Settings > Appearance & keys: "Record or stop" learns what `learn` presses, as another key; then the Booth. */
async function learnAnotherKey(page: Page, learn: () => Promise<unknown>): Promise<void> {
  await page.goto('/?mockVoiceFolders=1');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Settings');
  await page
    .getByRole('button', { name: /^Appearance & keys/ })
    .or(page.getByRole('tab', { name: /^Appearance & keys/ }))
    .or(page.getByRole('link', { name: /^Appearance & keys/ }))
    .first()
    .click();
  await page.getByRole('button', { name: 'Change the shortcut for Record or stop' }).click();
  await learn();
  await page.getByRole('button', { name: /^Add$/i }).click();
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
}
async function learnMidiPedal(page: Page): Promise<void> {
  await page.addInitScript(MIDI_STUB);
  await learnAnotherKey(page, () => expect.poll(() => pedal(page)).toBeGreaterThan(0));
}

test.describe('a MIDI pedal is a take key', () => {
  test('with Record options open it closes the popup and starts the take, and stops it', async ({ page }) => {
    await learnMidiPedal(page);
    await recordOptions(page).click();
    await expect(page.getByRole('dialog', { name: 'Record options' })).toBeVisible();
    await pedal(page);
    await expect(stop(page)).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Record options' })).toHaveCount(0);
    await pastStartGuard(page);
    await pedal(page);
    await expect(stop(page)).toHaveCount(0);
  });

  // "Stop recording?": a pedal is never a button press, so it stops the take from the stop button, the body or a focused Keep recording.
  // A pedal is never a button press (the one exception names Enter, the numpad's Enter and Space only): it stops the take from anywhere in the question, Keep recording focused too.
  test('with "Stop recording?" open the pedal stops the take, also with Keep recording focused', async ({ page }) => {
    await learnMidiPedal(page);
    await pedal(page);
    await expect(stop(page)).toBeVisible();
    await pastStartGuard(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await enterHoldOver(question);
    await question.getByRole('button', { name: 'Keep recording' }).focus();
    await pedal(page);
    await expect(question).toHaveCount(0);
    await expect.poll(() => dawRecording(page)).toBe(false);
  });

  test('right after a toast button was clicked it starts the take', async ({ page }) => {
    await learnMidiPedal(page);
    await raiseToast(page, 'One.');
    await page.locator('[data-toast-region] [data-tone]', { hasText: 'One.' }).getByRole('button', { name: 'Dismiss message' }).click();
    await pedal(page);
    await expect(stop(page)).toBeVisible();
  });
});

// A footswitch bound to a key that types nothing (F8) takes from a search box too: only a key that would insert text stays with the box.
test('a footswitch bound to F8 starts a take from the speaker search', async ({ page }) => {
  await learnAnotherKey(page, () => page.keyboard.press('F8'));
  await holdExits(page);
  const surface = SURFACES.find((candidate) => candidate.name === 'the speaker list')!;
  const { inside } = await surface.open(page);
  await inside.focus();
  await page.keyboard.press('F8');
  await expect(stop(page)).toBeVisible();
  await endExits(page);
  await expect(open(page)).toHaveCount(0);
});

// A take key while a chapter change is under way is REFUSED with a message, never queued (`useBoothPage`'s `chapterOpening`: the address asks for a chapter the session does not draw). So it
// starts nothing in the chapter being left, and nothing can start after the narrator has left the Booth. Once the chapter is drawn the next press acts at once. A 5000-chapter book on a
// CPU slowed six times is the slow machine these cases are about.
type HostCall = { name: string; args?: string; start?: number };
const hostCalls = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as { __hostCalls?: HostCall[] }).__hostCalls ?? []).map((call) => ({ name: call.name, args: call.args ?? '', start: call.start ?? 0 })),
  );
const recordStarts = async (page: Page) => (await hostCalls(page)).filter((call) => call.name === 'readAloudRecordStart');

async function openSlowBigBook(page: Page): Promise<void> {
  await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
  await page.goto('/?mockBooth=many-chapters&mockCallLog=1');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
}

for (const route of ['Next chapter', 'the chapter list'] as const) {
  test(`a take key while the picked chapter is opening starts nothing in the chapter left, and acts once it is drawn (${route})`, async ({ page }) => {
    test.setTimeout(120_000);
    await openSlowBigBook(page);
    if (route === 'Next chapter') await page.getByRole('button', { name: 'Next chapter' }).click();
    else {
      await chapterButton(page).focus();
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Shift+Enter');
    }
    // A separate press while the pick is still opening: refused (or, on a fast run, the chapter is already drawn and it acts there), never a start in chapter-1.
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    expect((await recordStarts(page)).filter((call) => call.args.includes('chapter-1'))).toEqual([]);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    // Pressing again, as the message says, starts the take in the picked chapter once it is drawn.
    await expect
      .poll(
        async () => {
          if (await stop(page).isVisible()) return true;
          await page.keyboard.press('Enter');
          await page.waitForTimeout(500);
          return stop(page).isVisible();
        },
        { timeout: 60_000 },
      )
      .toBe(true);
    expect(new URL(page.url()).searchParams.get('chapter')).toBe('chapter-2');
    const starts = await recordStarts(page);
    expect(starts).toHaveLength(1);
    expect(starts[0].args).toContain('chapter-2');
    expect(starts[0].args).not.toContain('chapter-1');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });
}

test('Escape leaves the Booth, and a take key pressed through the exit starts no take once the address is outside it', async ({ page }) => {
  test.setTimeout(120_000);
  // The moment the address first leaves the Booth, as the page itself sees it.
  await page.addInitScript(() => {
    const note = () => {
      const w = window as unknown as { __leftAt?: number };
      if (w.__leftAt === undefined && location.pathname !== '/' && !location.pathname.startsWith('/booth')) w.__leftAt = performance.now();
    };
    for (const method of ['pushState', 'replaceState'] as const) {
      const original = history[method].bind(history);
      history[method] = (...args: Parameters<History['pushState']>) => {
        original(...args);
        note();
      };
    }
    window.addEventListener('popstate', note);
  });
  await page.goto('/?mockCallLog=1');
  await page.waitForLoadState('networkidle');
  await goToPage(page, 'Booth');
  await boothChapterReady(page);
  await expect(page.getByRole('button', { name: /^Record$/ })).toBeEnabled();
  await page.keyboard.press('Escape');
  // The Booth is still on screen while it leaves: pressing the take key all through the exit starts nothing on the page it is going to.
  for (let press = 0; press < 40; press++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(15);
  }
  await page.waitForURL(/\/script/, { timeout: 30_000 });
  await page.waitForTimeout(2000);
  const leftAt = await page.evaluate(() => (window as unknown as { __leftAt?: number }).__leftAt ?? 0);
  expect(leftAt).toBeGreaterThan(0);
  expect((await recordStarts(page)).filter((call) => call.start > leftAt)).toEqual([]);
});

test('Next then Previous on a slow machine never starts a take in the chapter the address has left', async ({ page }) => {
  test.setTimeout(120_000);
  await openSlowBigBook(page);
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: 'Previous chapter' }).click();
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(3000);
  expect((await recordStarts(page)).filter((call) => call.args.includes('chapter-2'))).toEqual([]);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('chapter') ?? 'chapter-1').toBe('chapter-1');
});

test('Next then Previous on a slow machine, then Record clicked at once, starts nothing in the chapter the address has left', async ({ page }) => {
  test.setTimeout(120_000);
  await openSlowBigBook(page);
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await page.waitForTimeout(100);
  await page.getByRole('button', { name: 'Previous chapter' }).click();
  // The click is the page's own, with no wait for a chapter to be drawn: the page may be drawing chapter 2 or chapter 1 right now, and either way the address says chapter 1.
  await page.evaluate(() => (document.getElementById('brec') as HTMLButtonElement).click());
  await page.waitForTimeout(3000);
  const starts = await recordStarts(page);
  expect(starts.filter((call) => call.args.includes('chapter-2'))).toEqual([]);
  // Never a take in the chapter left. The click may land on a disabled Record (the page is loading) and do nothing, be refused, or record in chapter 1 once it is drawn: the refusal itself is held by
  // `BoothNextPage.startRefusals.test.tsx`, which fails with each refusal removed alone; this case guards the end-to-end result on a slow page.
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});

test('with a DAW input read that never answers, the take key stops a take started by clicking Record', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      teleprompterReaperInput: () => new Promise(() => {}),
    };
  });
  await openBooth(page);
  // Within the first seconds the microphone is still being read and a start is refused with a message; past them a start is not refused for a read that never comes.
  await page.waitForTimeout(3600);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(stop(page)).toBeVisible({ timeout: 15_000 });
  await pastStartGuard(page);
  await page.keyboard.press('Enter');
  await expect(stop(page)).toHaveCount(0);
  expect(await dawRecording(page)).toBeFalsy();
});

// A speech listener devices read that never answers is given up with the others: a press in the first seconds is kept, and past them it goes to the host (which says what it needs, here a microphone to
// listen on). One press is enough, and nothing asks for another (#5019).
test('with a speech-listener devices read that never answers, one press of Record is kept and, past the 3 s, is answered by the host', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      teleprompterDevices: () => new Promise(() => {}),
    };
  });
  await openBooth(page);
  await page.getByRole('button', { name: /^Record$/ }).click();
  await expect(page.locator('[data-toast-text]', { hasText: 'Getting the microphone ready, then the take starts.' })).toBeVisible();
  expect(await dawRecording(page)).toBeFalsy();
  await expect(page.locator('[data-toast-text]', { hasText: 'Recording did not start' })).toBeVisible({ timeout: 15_000 });
});

// Designer review of f1578a213 (B1): "Stop recording?" opens with no button focused, and focus never rests outside it. With the page's clock held (the `leave-dialog` driver, the way the designer reached it) it
// opened with focus on <body>: one Tab went to Record options behind the question (hidden from a screen reader) and Shift+Enter there opened its popover over the question with the take still running.
for (const via of ['a click on Record, then Escape', 'the leave-dialog driver (the page clock held)'] as const) {
  test(`"Stop recording?" opened by ${via} keeps Tab and Shift+Tab inside it, and focus sent to the page behind opens nothing there`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    if (via === 'a click on Record, then Escape') {
      await openBooth(page);
      await page.getByRole('button', { name: /^Record$/ }).click();
      await expect(stop(page)).toBeVisible();
      await page.keyboard.press('Escape');
    } else {
      await boothDrivers['leave-dialog']!(page);
    }
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    const inside = () =>
      page.evaluate(() => {
        const q = document.querySelector('[role="alertdialog"]');
        const active = document.activeElement;
        return !!q && !!active && (q.contains(active) || active.hasAttribute('data-base-ui-focus-guard'));
      });
    // One Tab from wherever focus opened, as the designer pressed it.
    await page.keyboard.press('Tab');
    expect(await inside(), 'the first Tab left the question').toBe(true);
    for (let presses = 0; presses < 6; presses += 1) {
      await page.keyboard.press('Tab');
      expect(await inside(), `Tab ${presses + 2} left the question`).toBe(true);
    }
    for (let presses = 0; presses < 6; presses += 1) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${presses + 1} left the question`).toBe(true);
    }
    // The walk can end on one of the dialog's focus guards (`inside` allows it), which hands focus on to a control a moment later. Sent away before that, focus came
    // back to the question's text and the late hand-off then moved it to "Stop and leave", which Shift+Enter pressed. The hand-off runs in an animation frame, and focus
    // being inside does not mean none is pending (a later Tab can leave the guard before it runs), so wait one frame, which runs after it, and then for focus to be
    // inside. With the page's clock held the hand-off never runs, so there is none to wait for.
    if (via === 'a click on Record, then Escape') {
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)));
      await expect.poll(() => question.evaluate((el) => el.contains(document.activeElement)), { message: 'focus rests in the question' }).toBe(true);
    }
    // Focus sent to the page behind (a script, a stray click) comes back, so Shift+Enter presses nothing there: no popover opens over the question and the take runs on.
    await page.evaluate(() => document.getElementById('blevels')?.focus());
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('dialog', { name: 'Record options' })).toHaveCount(0);
    await expect(question).toBeVisible();
    expect(await dawRecording(page)).toBe(true);
  });
}

// B2 (#4209): "REAPER is not connected" is a question that keeps the take key, and it covers the page: Enter or Space with focus on a control behind it presses nothing (a take key a question
// keeps never reaches a focused control outside it).
for (const key of ['Enter', 'Space'] as const) {
  test(`${key} on a control behind "REAPER is not connected" presses nothing`, async ({ page }) => {
    await openBooth(page, '?mockDaw=live', false);
    const question = page.getByRole('dialog', { name: 'REAPER is not connected' });
    await expect(question).toBeVisible({ timeout: 15_000 });
    await page
      .getByRole('button', { name: 'Text settings' })
      .focus({ timeout: 2000 })
      .catch(() => undefined);
    await page.evaluate(() => (document.querySelector('[aria-label="Text settings"]') as HTMLElement | null)?.focus());
    await page.keyboard.press(key);
    await quiet(page);
    await expect(page.locator('[data-popover-popup]')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Text settings' })).toHaveCount(0);
  });
}
