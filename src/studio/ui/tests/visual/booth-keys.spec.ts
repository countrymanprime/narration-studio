// Every popover, menu and dialog the Booth opens is opened and the keys the Booth owns (B, R, N, the arrows, Tab, PageDown, F11) are pressed with it
// open: the page behind must not act, focus must stay in the popup (or the popup must close), and Escape must close it and return focus to what opened it.
// The take keys (Space, Enter, the numpad's Enter) are not among them: they always start or stop the take and close the popup (owner rule, #4175), whatever
// has focus, and `booth-take-keys.spec.ts` sweeps them over every popup. A dialog or question keeps them (it is answered with Enter and Space), as does a
// text-entry control for Space.
import { enterHoldOver } from './helpers/enterHold';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { quiet } from './helpers/exitHold';
import { pastStartGuard } from './helpers/startGuard';
import { settlePage } from './helpers/settle';
import { boothChapterReady, showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';
import { raiseToast } from './helpers/raiseToast';

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });

async function openBooth(page: Page, query = '', recordReady = true): Promise<void> {
  await page.goto(`/${query}`);
  await settlePage(page);
  // `booth?chapter=…` opens the Booth itself, on that chapter.
  if (query.startsWith('booth')) await page.getByRole('button', { name: /^Chapter: .*Change chapter/ }).waitFor();
  else {
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
  }
  if (recordReady) await expect(record(page)).toBeEnabled();
}

/** The popup takes focus a moment after it opens; a pedal fires when the narrator likes, so the keys are pressed once focus has settled. */
async function focusSettled(page: Page, popup: Locator): Promise<void> {
  await expect(popup).toBeVisible();
  await expect
    .poll(() => popup.evaluate((el) => el.contains(document.activeElement)), { timeout: 2_000 })
    .toBe(true)
    .catch(() => {});
  await page.waitForTimeout(150);
}

/** What the page behind would show if a key had reached it: a take, a bookmark, a moved cursor, a chapter change. */
/**
 * Where focus is once a Tab has settled. The dialog library ends a modal popup with a focus guard (`data-base-ui-focus-guard`, an empty
 * focusable span): a Tab that lands on it is moved back inside on the next frame, so a single read right after the key press can catch
 * the guard under load and call a settled trap a leak. Poll for a moment; a guard that never hands focus back is still reported, with its markup.
 */
async function focusInside(page: Page, popup: Locator): Promise<{ inside: boolean; active: string }> {
  // A popup that closes between the caller's visibility check and this read (a Tab out of it closes it) is gone, which is an answer too: a read that waited
  // for it would wait for the whole test's time (#3931).
  const read = async () => {
    try {
      return await popup.evaluate(
        (el) => {
          const active = document.activeElement as HTMLElement | null;
          return { inside: el.contains(active), active: active ? active.outerHTML.slice(0, 240) : 'none' };
        },
        undefined,
        { timeout: 2000 },
      );
    } catch (error) {
      if ((await popup.count()) === 0) return { inside: true, active: 'the popup closed' };
      throw error;
    }
  };
  const deadline = Date.now() + 1500;
  let where = await read();
  while (!where.inside && (await popup.isVisible()) && Date.now() < deadline) {
    await page.waitForTimeout(50);
    where = await read();
  }
  return where;
}

async function behindTheOverlay(page: Page) {
  return page.evaluate(() => ({
    recording: !!Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Stop'),
    rec: !!Array.from(document.querySelectorAll('span,div')).find((e) => e.children.length === 0 && e.textContent?.trim() === 'REC'),
    cursor: document.querySelector('[data-highlight="Cursor"]')?.closest('[data-word]')?.getAttribute('data-word') ?? null,
    chapter: document.querySelector('[aria-label^="Chapter:"]')?.getAttribute('aria-label') ?? null,
    // A status inside an open dialog is the dialog's own (the jump menu announces its result count as keys are typed), not the page behind it.
    toasts: Array.from(document.querySelectorAll('[role="status"]'))
      .filter((e) => !e.closest('[role="dialog"]'))
      .map((e) => e.textContent?.trim() ?? '')
      .filter(Boolean)
      .join('|'),
    dialogs: document.querySelectorAll('[role="alertdialog"]').length,
    bookmarks: document.querySelectorAll('[data-bookmark]').length,
  }));
}

const KEYS = ['Space', 'KeyB', 'KeyR', 'KeyN', 'ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter', 'PageDown', 'Equal', 'F11'] as const;

type Overlay = {
  name: string;
  /** Opens the overlay; returns its popup and the control that opened it (focus returns there on Escape). */
  open: (page: Page) => Promise<{ popup: Locator; opener: Locator | null }>;
  /** A dialog the page itself asked (a question), not a popover: Escape answers it, so focus return is not asserted. */
  question?: boolean;
  /** A dialog that keeps Space (a question, the Jump menu); a menu or popover yields it to the take. */
  keepsSpace?: boolean;
  /** The question opens with focus on its safe button ("Keep recording", #2148): with focus there Space and Enter press that button, which closes the
   * question and lets the take go on, so they are not the keys a leak is judged by; the pass with focus on the page still is. */
  safeDefault?: boolean;
  /** Focus opens on a field that takes typed text: Space types a space there, and the pedal wins once focus is elsewhere. */
  typesSpace?: boolean;
  /** A menu closes on Tab by the platform's own convention; the others hold focus. */
  menu?: boolean;
  query?: string;
  /** False when the overlay is opened with Record unavailable (the DAW not answering). */
  recordReady?: boolean;
};

const OVERLAYS: Overlay[] = [
  {
    name: 'Levels popover',
    open: async (page) => {
      const opener = page.getByRole('button', { name: 'Record options' });
      await opener.click();
      return { popup: page.getByRole('dialog', { name: 'Record options' }), opener };
    },
  },
  {
    // The walkthrough's finding: with the DAW not answering there is nothing to focus in it, so focus sits on the popup itself.
    name: 'Levels popover with the DAW not answering (nothing focusable inside)',
    query: '?mockDaw=quiet',
    recordReady: false,
    open: async (page) => {
      // With REAPER not answering the setup dialog opens by itself (Record has no switch to stop it): close it to reach Levels.
      await page
        .getByRole('dialog', { name: /is not connected/ })
        .getByRole('button', { name: 'Close' })
        .click();
      const opener = page.getByRole('button', { name: 'Record options' });
      await opener.click();
      return { popup: page.getByRole('dialog', { name: 'Record options' }), opener };
    },
  },
  {
    name: 'Text settings popover',
    open: async (page) => {
      const opener = page.getByRole('button', { name: 'Text settings' });
      await opener.click();
      return { popup: page.getByRole('dialog', { name: /text settings/i }), opener };
    },
  },
  {
    name: 'voice list (a chapter linked to a folder of voices)',
    // Enter picks the highlighted voice and closes the list, as a menu closes on the item it chose; focus opens in its search box.
    menu: true,
    typesSpace: true,
    query: '?mockVoiceFolders=1',
    open: async (page) => {
      const opener = page.getByRole('button', { name: /^Voice:.*Narrator/ });
      await opener.click();
      return { popup: page.getByRole('dialog', { name: 'Voices' }), opener };
    },
  },
  {
    name: 'speaker popover (a named speaker)',
    typesSpace: true,
    open: async (page) => {
      const opener = page.getByRole('button', { name: /^Speaker Hatter\. Change speaker/ });
      await showChapterTop(page, opener);
      await opener.click();
      return { popup: page.locator('[data-popover-popup]').last(), opener };
    },
  },
  {
    name: 'speaker popover (an unassigned speaker)',
    typesSpace: true,
    // The demo book's one line with no speaker ("Have some wine") is at the tea-party.
    query: 'booth?chapter=chapter-7',
    open: async (page) => {
      const opener = page.getByRole('button', { name: /^Speaker \?\. Change speaker/ });
      await showChapterTop(page, opener);
      await opener.click();
      return { popup: page.locator('[data-popover-popup]').last(), opener };
    },
  },
  {
    name: 'chapter menu',
    menu: true,
    open: async (page) => {
      const opener = page.getByRole('button', { name: /^Chapter: .*Change chapter/ });
      await opener.click();
      return { popup: page.getByRole('menu').last(), opener };
    },
  },
  {
    name: 'right-click menu on a word',
    menu: true,
    open: async (page) => {
      await showChapterTop(page);
      await page.locator('[data-word]').nth(40).click({ button: 'right' });
      return { popup: page.getByRole('menu').last(), opener: null };
    },
  },
  {
    name: 'jump menu',
    keepsSpace: true,
    open: async (page) => {
      await page.keyboard.press('Control+KeyK');
      return { popup: page.getByRole('combobox', { name: 'Jump menu' }).locator('xpath=ancestor::*[@role="dialog"][1]'), opener: null };
    },
  },
  {
    name: 'leave dialog (a take is running)',
    question: true,
    keepsSpace: true,
    safeDefault: true,
    open: async (page) => {
      await record(page).click();
      await page.getByRole('button', { name: /^Stop$/ }).waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Escape');
      return { popup: page.getByRole('alertdialog', { name: 'Stop recording?' }), opener: null };
    },
  },
  {
    name: 'roll confirmation (a take is running)',
    question: true,
    keepsSpace: true,
    query: `?mockRollReplaces=1`,
    open: async (page) => {
      await record(page).click();
      await page.getByRole('button', { name: /^Stop$/ }).waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('r');
      return { popup: page.getByRole('alertdialog', { name: /^Roll again from ¶ \d+\?$/ }), opener: null };
    },
  },
];

// #3931: the read of where focus is must not wait for a popup that has just closed.
test('focusInside answers for a popup that is gone, instead of waiting out the test', async ({ page }) => {
  await page.setContent('<div role="dialog" aria-label="Gone" tabindex="-1">x</div>');
  const popup = page.getByRole('dialog', { name: 'Gone' });
  await expect(popup).toBeVisible();
  await page.evaluate(() => document.querySelector('[role="dialog"]')?.remove());
  const started = Date.now();
  expect(await focusInside(page, popup)).toEqual({ inside: true, active: 'the popup closed' });
  expect(Date.now() - started).toBeLessThan(5000);
});

for (const overlay of OVERLAYS) {
  test.describe(`Booth keys with the ${overlay.name} open`, () => {
    test('no key reaches the page behind it', async ({ page }) => {
      await openBooth(page, overlay.query, overlay.recordReady);
      const { popup } = await overlay.open(page);
      await focusSettled(page, popup);
      const before = await behindTheOverlay(page);
      // With focus wherever the popup put it, and again with focus on nothing (the page body), as when a pedal fires after a click on a label.
      // Judged after every key: a Space that starts a take and the next one that stops it must not cancel out.
      for (const focusBody of [false, true]) {
        if (focusBody) await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        for (const key of KEYS) {
          // The take keys beat an open popup (#4175): only a question or a dialog (the Jump menu) keeps them, and `booth-take-keys.spec.ts` judges the rest.
          if ((key === 'Space' || key === 'Enter') && !overlay.keepsSpace) continue;
          // With focus on the question's safe button, Space and Enter press it (the next test); only the pass with focus on the page judges them.
          if (overlay.safeDefault && !focusBody && (key === 'Space' || key === 'Enter')) continue;
          await page.keyboard.press(key);
          // A popover or a question stays until Escape or its own button; only a menu may close on a key (it chose an item).
          if (!overlay.menu) await expect(popup, `${key} closed the open ${overlay.name}`).toBeVisible();
          else if (!(await popup.isVisible())) return;
          const after = await behindTheOverlay(page);
          expect(after, `${key} reached the page behind the open ${overlay.name}`).toEqual(before);
        }
      }
    });

    if (overlay.safeDefault)
      test('the question opens on its safe button: Space presses it, the question closes and the take goes on', async ({ page }) => {
        await openBooth(page, overlay.query, overlay.recordReady);
        const { popup } = await overlay.open(page);
        await focusSettled(page, popup);
        await expect(popup.getByRole('button', { name: 'Keep recording' })).toBeFocused();
        // The question takes no Enter or Space for its first 400 ms (#3405): wait for that to end, as a narrator who read it would.
        await enterHoldOver(popup);
        await page.keyboard.press('Space');
        await expect(popup).toBeHidden();
        expect((await behindTheOverlay(page)).recording).toBe(true);
      });

    if (!overlay.keepsSpace)
      test('a pedal Space closes it and starts the take, and with a take running stops it', async ({ page }) => {
        await openBooth(page, overlay.query, overlay.recordReady);
        if (overlay.recordReady === false) return;
        const { popup, opener } = await overlay.open(page);
        await focusSettled(page, popup);
        if (overlay.typesSpace) {
          await page.keyboard.press('Space');
          await expect(popup).toBeVisible();
          await expect(record(page)).toBeVisible();
          await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        }
        await page.keyboard.press('Space');
        await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
        await expect(popup).toBeHidden();
        // The chapter and speaker pickers are off while a take runs, so only the others can be opened again to stop it.
        if (opener && !(await opener.isEnabled())) return;
        const reopened = await overlay.open(page);
        await focusSettled(page, reopened.popup);
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await pastStartGuard(page);
        await page.keyboard.press('Space');
        await expect(record(page)).toBeVisible();
        await expect(reopened.popup).toBeHidden();
        expect(await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording)).toBe(false);
      });

    test('Tab keeps focus in the popup or closes it, and Escape closes it with focus returned', async ({ page }) => {
      await openBooth(page, overlay.query, overlay.recordReady);
      const { popup, opener } = await overlay.open(page);
      await focusSettled(page, popup);
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        if (!(await popup.isVisible())) break;
        const where = await focusInside(page, popup);
        if (!(await popup.isVisible())) break;
        expect(where.inside, `Tab ${i + 1} left the open ${overlay.name}: focus is on ${where.active}`).toBe(true);
      }
      if (await popup.isVisible()) {
        await page.keyboard.press('Escape');
        await expect(popup).toBeHidden();
        if (opener && !overlay.question) await expect(opener).toBeFocused();
      }
      // A take that was not started is not running now.
      if (!overlay.question && overlay.recordReady !== false) expect((await behindTheOverlay(page)).recording).toBe(false);
    });
  });
}

// The independent walkthrough's blocker: closing an overlay returns focus to the button that opened it, a focused button took the pedal's Space, and the
// pedal went dead until the narrator clicked something.
test.describe('the pedal works after an overlay closes', () => {
  const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

  test('leave question, Escape, Escape (Keep recording), Space stops the take', async ({ page }) => {
    await openBooth(page);
    await record(page).click();
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await pastStartGuard(page);
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible();
    expect(await dawRecording(page)).toBe(false);
  });

  test('Levels, Escape, Space toggles the take instead of opening Levels again', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Space');
    await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Record options' })).toHaveCount(0);
    await pastStartGuard(page);
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible();
  });

  test('Escape with a toolbar button focused still asks during a take', async ({ page }) => {
    await openBooth(page);
    await record(page).click();
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await page.getByRole('button', { name: 'Toggle the side panel' }).focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('alertdialog', { name: 'Stop recording?' })).toBeVisible();
  });
});

test.describe('a pedal Space with a popup open, by the control that has focus', () => {
  test('the Font select and the Size slider in Text settings hand Space to the take', async ({ page }) => {
    for (const name of [/^Font$/, /^Size/]) {
      await openBooth(page);
      await page.getByRole('button', { name: 'Text settings' }).click();
      const popup = page.getByRole('dialog', { name: /text settings/i });
      await focusSettled(page, popup);
      await popup.getByRole(name.source === '^Font$' ? 'combobox' : 'slider', { name }).focus();
      await page.keyboard.press('Space');
      await expect(page.getByRole('button', { name: /^Stop$/ })).toBeVisible();
      await expect(popup).toBeHidden();
      await pastStartGuard(page);
      await page.keyboard.press('Space');
      await expect(record(page)).toBeVisible();
    }
  });

  test('a take running, a right click and Space stops the take and closes the menu', async ({ page }) => {
    await openBooth(page);
    await record(page).click();
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await showChapterTop(page);
    await page.locator('[data-word]').nth(40).click({ button: 'right' });
    const menu = page.getByRole('menu').last();
    await expect(menu).toBeVisible();
    await pastStartGuard(page);
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible();
    await expect(menu).toBeHidden();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
  });

  test('a text field inside a popup keeps its Space', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    const popup = page.getByRole('dialog', { name: 'Record options' });
    await focusSettled(page, popup);
    await popup.evaluate((el) => {
      const field = document.createElement('input');
      field.type = 'text';
      field.setAttribute('aria-label', 'scratch');
      el.append(field);
    });
    await popup.getByLabel('scratch').fill('a');
    await page.keyboard.press('Space');
    await expect(popup.getByLabel('scratch')).toHaveValue('a ');
    await expect(record(page)).toBeVisible();
    await expect(popup).toBeVisible();
  });
});

// The take key beats a toast's button too (#4175, owner): Space or Enter on a focused Retry or Dismiss starts or stops the take and presses nothing. What stays from #4094 is the same
// tap: a take key within 600 ms of a press on a toast's button (a click, or Shift+Enter) is swallowed and starts nothing, so a double press does not start a take the narrator did not mean.
test.describe('a toast button and the take key (#4094, #4175)', () => {
  const dawRecording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);

  for (const [name, key] of [
    ['Retry', 'Space'],
    ['Dismiss message', 'Space'],
    ['Retry', 'Enter'],
    ['Dismiss message', 'NumpadEnter'],
  ] as const) {
    test(`${key} on the toast's ${name} starts the take and presses nothing`, async ({ page }) => {
      await openBooth(page);
      await pastStartGuard(page);
      await raiseToast(page, 'The save failed. Try again.');
      const button = page.locator('[data-toast-region]').getByRole('button', { name });
      await expect(button).toBeVisible();
      await button.focus();
      await page.keyboard.press(key);
      await expect(page.getByText('REC', { exact: true })).toBeVisible();
      expect(await dawRecording(page)).toBe(true);
      // The button was not pressed: its toast is still up.
      await expect(page.getByText('The save failed. Try again.')).toBeVisible();
    });
  }

  test("Space on the toast's Dismiss with Text settings open starts the take, closes the popover and presses nothing", async ({ page }) => {
    await openBooth(page);
    await pastStartGuard(page);
    await page.getByRole('button', { name: 'Text settings' }).click();
    const popup = page.getByRole('dialog', { name: /text settings/i });
    await focusSettled(page, popup);
    await raiseToast(page, 'The save failed. Try again.');
    const dismiss = page.locator('[data-toast-region]').getByRole('button', { name: 'Dismiss message' });
    await expect(dismiss).toBeVisible();
    await dismiss.focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('REC', { exact: true })).toBeVisible();
    await expect(popup).toBeHidden();
    expect(await dawRecording(page)).toBe(true);
    await expect(page.getByText('The save failed. Try again.')).toBeVisible();
  });

  test("during a take, Space on the toast's Dismiss still stops the take", async ({ page }) => {
    await openBooth(page);
    await record(page).click();
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await pastStartGuard(page);
    await raiseToast(page, 'The save failed. Try again.');
    const dismiss = page.locator('[data-toast-region]').getByRole('button', { name: 'Dismiss message' });
    await expect(dismiss).toBeVisible();
    await dismiss.focus();
    await page.keyboard.press('Space');
    await expect(record(page)).toBeVisible();
    expect(await dawRecording(page)).toBe(false);
  });

  // The same tap: a press on the button with the pointer, and a take key right behind it (a footswitch's double press, or a hand that pressed twice).
  for (const [name, key] of [
    ['Retry', 'Space'],
    ['Dismiss message', 'Space'],
    ['Retry', 'Enter'],
    ['Retry', 'NumpadEnter'],
  ] as const) {
    test(`a ${key} just after a click on the toast's ${name} starts no take`, async ({ page }) => {
      await openBooth(page);
      await pastStartGuard(page);
      for (const text of ['One.', 'Two.']) await raiseToast(page, text);
      const button = page.locator('[data-toast-region]').getByRole('button', { name });
      await expect(button).toBeVisible();
      await button.click();
      await page.waitForTimeout(30);
      await page.keyboard.press(key);
      await expect(record(page)).toBeVisible();
      await quiet(page);
      expect(await dawRecording(page)).toBe(false);
    });
  }

  // The keyboard's own double press: Shift+Enter or Shift+Space presses the toast's button (a click), and the Enter or Space right behind it is the same tap.
  for (const [press, key] of [
    ['Shift+Enter', 'Enter'],
    ['Shift+Space', 'Space'],
    ['Shift+Enter', 'NumpadEnter'],
  ] as const) {
    test(`a ${key} just after ${press} on the toast's Retry starts no take`, async ({ page }) => {
      await openBooth(page);
      await pastStartGuard(page);
      for (const text of ['One.', 'Two.']) await raiseToast(page, text);
      const retry = page.locator('[data-toast-region]').getByRole('button', { name: 'Retry' });
      await expect(retry).toBeVisible();
      await retry.focus();
      await page.keyboard.press(press);
      await page.waitForTimeout(30);
      await page.keyboard.press(key);
      await expect(record(page)).toBeVisible();
      await quiet(page);
      expect(await dawRecording(page)).toBe(false);
    });
  }

  // The 700 ms is the thing under test here (the swallow lasts 600 ms), so this one waits on a clock.
  test("a take key 700 ms after a click on the toast's Dismiss starts the take", async ({ page }) => {
    await openBooth(page);
    await pastStartGuard(page);
    await raiseToast(page, 'One.');
    await page.locator('[data-toast-region]').getByRole('button', { name: 'Dismiss message' }).click();
    await page.waitForTimeout(700);
    await page.keyboard.press('Space');
    await expect(page.getByText('REC', { exact: true })).toBeVisible();
  });

  for (const name of ['Retry', 'Dismiss message']) {
    test(`during a cold read, Space on the toast's ${name} stops the cold read`, async ({ page }) => {
      await openBooth(page);
      await page.getByRole('button', { name: 'Record options' }).click();
      await page.getByRole('radio', { name: 'Cold read' }).click();
      await page.keyboard.press('Escape');
      await pastStartGuard(page);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Space');
      await expect(page.getByText('Mic on · cold read', { exact: true })).toBeVisible();
      await pastStartGuard(page);
      await raiseToast(page, 'The save failed. Try again.');
      const button = page.locator('[data-toast-region]').getByRole('button', { name });
      await expect(button).toBeVisible();
      await button.focus();
      await page.keyboard.press('Space');
      await expect(page.getByText('Mic on · cold read', { exact: true })).toHaveCount(0);
    });
  }
});

// A take key on a Booth control that has focus (#4184, #4175): it starts the take and the control does not act, then the next one stops it (opening Record options, Text settings or the
// chapter list with the take recording, or doing nothing on Next chapter, was the bug). Where focus ends is not asserted: the take key beats it.
test.describe('Space on a focused Booth control starts the take and the control does not act', () => {
  const recording = (page: Page) => page.evaluate(() => window.__NARRATION_MOCK_DAW__?.state().recording);
  for (const name of ['Record options', 'Text settings', 'Next chapter']) {
    test(`${name}`, async ({ page }) => {
      await openBooth(page);
      await page.getByRole('button', { name, exact: true }).focus();
      await page.keyboard.press('Space');
      await expect(page.getByText('REC', { exact: true })).toBeVisible();
      expect(await recording(page)).toBe(true);
      // The control did not act: a popup it would open shows within the quiet period, and none does.
      await quiet(page);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await pastStartGuard(page);
      await page.keyboard.press('Enter');
      await expect(page.getByText('REC', { exact: true })).toHaveCount(0);
      expect(await recording(page)).toBe(false);
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page.getByRole('menu')).toHaveCount(0);
    });
  }

  test('the chapter picker in Cold read', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.getByRole('radio', { name: 'Cold read' }).click();
    await page.keyboard.press('Escape');
    await pastStartGuard(page);
    await page.getByRole('button', { name: /^Chapter: .*Change chapter/ }).focus();
    await page.keyboard.press('Space');
    await expect(page.getByText('Mic on · cold read', { exact: true })).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await pastStartGuard(page);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Mic on · cold read', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('menu')).toHaveCount(0);
  });
});
