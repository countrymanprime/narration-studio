// The take keys beat focus in the Booth (#4175, owner rule): Enter, the numpad's Enter and Space start or stop a take wherever focus is and whatever is open, and close the popup that is open. This
// opens every popup the Booth has, from the keyboard's own point of view (focus inside it, and on the control that opened it), and presses each take key: the take starts exactly once, the popup goes, the
// next press stops it, and nothing the popup holds was pressed. The exits are held open (`holdExits`, `endExits`: the popup is still leaving when the key lands), a check for what must not happen waits the
// quiet period after the exit has ended (`quiet`), and no case waits a fixed time for a thing to start.
// What keeps the key (the only exceptions): a question or dialog (answered with Enter), and Space in a text-entry control. Shift+Enter and Shift+Space are not the take: they press the focused control.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { endExits, holdExits, quiet } from './helpers/exitHold';
import { pastStartGuard } from './helpers/startGuard';
import { boothChapterReady, showChapterTop } from './helpers/viewTop';
import { goToPage } from './drivers/shared';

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
};

const SURFACES: Surface[] = [
  {
    name: 'Record options',
    open: async (page) => {
      await recordOptions(page).click();
      const popup = page.getByRole('dialog', { name: 'Record options' });
      await expect(popup).toBeVisible();
      return { trigger: recordOptions(page), inside: popup.getByRole('radio').first() };
    },
  },
  {
    name: 'Text settings',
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
      await chapterButton(page).click();
      await expect(page.getByRole('menu')).toBeVisible();
      return { trigger: chapterButton(page), inside: page.getByRole('menuitemradio').first() };
    },
  },
  {
    name: 'the engine panel',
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

for (const surface of SURFACES) {
  for (const where of ['inside the popup', 'on the control that opened it'] as const) {
    for (const key of KEYS) {
      test(`${key} ${where} of ${surface.name} starts the take once, closes the popup and presses nothing; the next press stops it`, async ({ page }) => {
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
        await expect(stop(page)).toBeVisible();
        await endExits(page);
        await expect(open(page)).toHaveCount(0);
        await quiet(page);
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
      });
    }
  }
}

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

  test('Space in the voice list search types a space and starts nothing; Enter in it is the take', async ({ page }) => {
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
    await page.keyboard.press('Enter');
    await expect(stop(page)).toBeVisible();
    await endExits(page);
    await expect(open(page)).toHaveCount(0);
  });

  test('a question keeps Enter: "Stop recording?" is answered with Keep recording and the take goes on', async ({ page }) => {
    await openBooth(page);
    await page.getByRole('button', { name: /^Record$/ }).click();
    await expect(stop(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await expect(question).toBeVisible();
    await expect(question.getByRole('button', { name: 'Keep recording' })).toBeFocused();
    await pastStartGuard(page);
    await page.keyboard.press('Enter');
    await expect(question).toBeHidden();
    expect(await dawRecording(page)).toBe(true);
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
