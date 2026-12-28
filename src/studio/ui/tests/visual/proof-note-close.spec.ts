// #4810: a note typed for a decision and not saved is held in memory, so a window close, a reload and a project switch ask before losing it, once, for
// every such note, whether its finding is the one shown or another chapter's. Moves inside the project never ask.
import { expect, test, type Page } from '@playwright/test';
import { goToPage } from './drivers/shared';
import { settlePage } from './helpers/settle';

test.setTimeout(60_000);

type Host = { __close: () => void; __answers: boolean[] };
const TYPED = 'Say it slower.';
const SENTENCE = 'Your note on 1 finding was not saved. Discard it before leaving?';

const box = (page: Page) => page.getByRole('textbox', { name: /^Note with the decision/ });
const question = (page: Page) => page.getByRole('alertdialog', { name: 'Unsaved changes' });

async function open(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as Host & { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
    w.__answers = [];
    w.__NARRATION_MOCK_OVERRIDES__ = {
      subscribeWindowCloseRequested: (listener: Host['__close']) => ((w.__close = listener), () => {}),
      windowCloseAnswer: async (close: boolean) => void w.__answers.push(close),
    };
  });
  await page.goto('/');
  await settlePage(page);
  await goToPage(page, 'Proof');
}

/** Types a note on the finding shown; with `elsewhere`, then steps to another chapter, which shows another finding. */
async function holdNote(page: Page, elsewhere: boolean): Promise<void> {
  await box(page).fill(TYPED);
  if (!elsewhere) return;
  await box(page).blur();
  // From All chapters the first step opens the note's own chapter; the second leaves it.
  await page.getByRole('button', { name: 'Next chapter' }).click();
  await page.getByRole('button', { name: 'Next chapter' }).click();
  // Another chapter's finding is shown, or none where it has no notes: either way the typed text is off screen.
  await expect.poll(() => box(page).evaluateAll((all) => all.map((one) => (one as HTMLTextAreaElement).value))).not.toContain(TYPED);
  await expect(question(page)).toHaveCount(0);
}

const exits = {
  'a window close': (page: Page) => page.evaluate(() => (window as unknown as Host).__close()),
  'a project switch': (page: Page) => page.getByRole('button', { name: /, switch project$/ }).click(),
};
const answers = (page: Page) => page.evaluate(() => (window as unknown as Host).__answers);

for (const size of [
  { width: 960, height: 640 },
  { width: 1440, height: 900 },
]) {
  for (const elsewhere of [false, true]) {
    const where = `${size.width}x${size.height}, the note ${elsewhere ? 'on another chapter’s finding' : 'on the finding shown'}`;
    for (const [name, leave] of Object.entries(exits)) {
      test(`${name} asks, and Keep editing shows the note (${where})`, async ({ page }) => {
        await page.setViewportSize(size);
        await open(page);
        await holdNote(page, elsewhere);
        await leave(page);
        await expect(question(page)).toContainText(SENTENCE);
        await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused();
        await question(page).getByRole('button', { name: 'Keep editing' }).click();
        await expect(question(page)).toHaveCount(0);
        await expect(box(page)).toHaveValue(TYPED);
        if (name === 'a window close') expect(await answers(page)).toEqual([false]);
      });

      test(`${name} goes on after Discard & continue (${where})`, async ({ page }) => {
        await page.setViewportSize(size);
        await open(page);
        await holdNote(page, elsewhere);
        await leave(page);
        await question(page).getByRole('button', { name: 'Discard & continue' }).click();
        if (name === 'a window close') await expect.poll(() => answers(page)).toEqual([true]);
        else await expect(page.getByRole('heading', { name: 'Choose your project' })).toBeVisible();
      });
    }

    test(`a reload asks (${where})`, async ({ page }) => {
      await page.setViewportSize(size);
      await open(page);
      await holdNote(page, elsewhere);
      const asked = page.waitForEvent('dialog');
      const closing = page.close({ runBeforeUnload: true });
      const dialog = await asked;
      expect(dialog.type()).toBe('beforeunload');
      await dialog.dismiss();
      // Both waited for: left to run, the close could still be going when the test ended, and the clean-up ran into it (#4863).
      await closing;
      // The narrator stayed: the page still answers. A note on screen still holds what was typed; one off screen is not read here.
      if (!elsewhere) await expect(box(page)).toHaveValue(TYPED);
      else await expect(page.locator('section[aria-label="Notes"]')).toBeVisible();
    });
  }
}

test('Keep editing from another chapter goes to the note typed on, not the first one', async ({ page }) => {
  await open(page);
  await page.getByRole('region', { name: 'Notes' }).locator('tr[data-row]').nth(1).click();
  await holdNote(page, true);
  await exits['a window close'](page);
  await question(page).getByRole('button', { name: 'Keep editing' }).click();
  await expect(box(page)).toHaveValue(TYPED);
});

// Keep editing puts the keyboard in the box, at the end of the text: what is typed next is the note, never a decision key.
for (const from of ['the finding shown', 'another chapter', 'another page'] as const) {
  test(`after Keep editing from ${from}, typing goes on in the note and decides nothing`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 640 });
    await open(page);
    await holdNote(page, from === 'another chapter');
    if (from === 'another page') await goToPage(page, 'Schedule');
    await exits['a window close'](page);
    await expect(question(page).getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(box(page)).toBeFocused();
    await expect(box(page)).toBeInViewport();
    await page.keyboard.type(' pew d');
    await expect(box(page)).toHaveValue(`${TYPED} pew d`);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toHaveCount(0);
  });
}

test('text put back to what is saved is not asked about', async ({ page }) => {
  await open(page);
  await box(page).fill(TYPED);
  await box(page).fill('');
  await exits['a project switch'](page);
  await expect(page.getByRole('heading', { name: 'Choose your project' })).toBeVisible();
});
