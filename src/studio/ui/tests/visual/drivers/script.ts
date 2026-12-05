// How to reach each `script` state in STATE_CATALOG (see app.drivers.ts): the rebuilt Script page (SN-B77, swapped in by SN-B8).
import { expect, type Locator, type Page } from '@playwright/test';
import { settlePage } from '../helpers/settle';
import {
  type Driver,
  chooseTheme,
  clickNav,
  clickVisible,
  confirmDialog,
  goToPage,
  openSettings,
  selectReaderWord,
  openWithoutManuscript,
  showSettingsRow,
} from './shared';
import { alerts } from '../helpers/toastQuery';

const RAIL = 'Words, Story Bible and marks';

/** Chooses the first match of `term` in the jump menu, then opens Ctrl+F again on its Search group: Find's steps and its count. */
async function showFindSteps(page: Page, term: string): Promise<void> {
  await goToPage(page, 'Script');
  await page.keyboard.press('Control+f');
  await page.getByRole('combobox', { name: 'Jump menu' }).fill(term);
  await page.getByRole('option', { name: /¶/ }).first().click();
  await page.getByRole('combobox', { name: 'Jump menu' }).waitFor({ state: 'detached' });
  await page.locator('.a-find-cur').waitFor();
  await page.keyboard.press('Control+f');
  await page.getByRole('option', { name: /^Search/ }).click();
  await page.getByRole('option', { name: /^Clear the search/ }).waitFor();
}

/** The speaker chip of the mock book's one attributed phrase, and the picker a press on it (or the phrase's menu item) opens. */
export const speakerChip = (page: Page): Locator => page.locator('button[data-chip]').first();
export const speakerPicker = (page: Page): Locator => page.getByRole('dialog', { name: 'Who says this' });

/**
 * Turns the wheel over the reader until the speaker chip is against the reader's top or bottom edge or at its middle, and fails when it is not there
 * afterwards: a case that says where the chip is has proved it. The wheel, because the reader keeps the place it first drew until the narrator
 * scrolls (Reader.tsx `held`), so a scripted `scrollIntoView` can be undone a moment later.
 */
export async function wheelSpeakerChipTo(page: Page, where: 'top' | 'middle' | 'bottom'): Promise<void> {
  const measure = () =>
    speakerChip(page).evaluate((chip, to) => {
      let reader = chip.parentElement;
      while (reader && !(reader.scrollHeight > reader.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(reader).overflowY)))
        reader = reader.parentElement;
      if (!reader) throw new Error('the speaker chip is in nothing that scrolls');
      const box = chip.getBoundingClientRect();
      const frame = reader.getBoundingClientRect();
      const off = to === 'top' ? box.top - frame.top : to === 'bottom' ? box.bottom - frame.bottom : (box.top + box.bottom - frame.top - frame.bottom) / 2;
      return { off, x: frame.left + frame.width / 2, y: frame.top + frame.height / 2 };
    }, where);
  // More than one turn: text drawn on the way (the chapters between a far place and the chip) moves the chip after the first.
  for (let turn = 0; turn < 6; turn += 1) {
    const { off, x, y } = await measure();
    if (Math.abs(off) <= 2) break;
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, off);
    await page.waitForTimeout(100);
  }
  await expect.poll(async () => Math.abs((await measure()).off), { message: `the speaker chip is at the ${where} of the reader` }).toBeLessThanOrEqual(2);
}

export const scriptDrivers: Record<string, Driver> = {
  // The chapters never answer, so `goToPage` (which waits for the reader) is not used.
  loading: async (page) => {
    await page.goto('/?mockChapters=loading');
    await settlePage(page);
    await clickNav(page, 'Script');
    await page.getByRole('group', { name: 'Loading the Script' }).waitFor();
  },
  'invalid-payload': async (page) => {
    await page.goto('/?mockInvalidPayload=manuscript');
    await settlePage(page);
    // The page's own content never loads here, so goToPage (which waits for it) is not used: the inline error is the proof.
    await clickNav(page, 'Script');
    // The page shows its own inline error with Retry, and the toast that said the same is cleared by it (#2494), so the words are on
    // screen once.
    await page.getByRole('button', { name: 'Retry' }).waitFor();
    await page.getByText('The app received data it could not read.').waitFor();
    await page.locator('[data-tone]').first().waitFor({ state: 'detached' });
  },
  // The cue read fails: the text is drawn without its speaker chips and the toast says why, with Retry.
  'cue-read-failed': async (page) => {
    await page.goto('/?mockCuesRead=fails');
    await settlePage(page);
    await goToPage(page, 'Script');
    await alerts(page).filter({ hasText: 'The dialogue cues could not be read' }).getByRole('button', { name: 'Retry' }).waitFor();
  },
  reader: async (page) => {
    await goToPage(page, 'Script');
    await page.getByRole('heading', { level: 2, name: 'Chapter 1: Down the Rabbit-Hole' }).first().waitFor();
  },
  'rail-words': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'tired');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Look up in the dictionary or the Story Bible' }).click();
    const rail = await openRail(page);
    await rail
      .getByRole('group', { name: /^Word: / })
      .first()
      .waitFor();
  },
  // Deleting a note takes the reply typed under it along, so it asks first (#3400).
  'note-delete-confirm': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem').first().click();
    const composer = page.getByRole('dialog');
    await composer.getByRole('textbox').first().fill('First message');
    await composer
      .getByRole('button', { name: /^(Add|Save|Mark)/ })
      .last()
      .click();
    const rail = await openRail(page);
    await rail.getByRole('tab', { name: 'Notes', exact: true }).click();
    const card = rail.getByRole('article').first();
    await card.getByRole('textbox', { name: /^(Add to this note|Reply or note)$/ }).fill('A reply not added yet');
    await card.getByRole('button', { name: 'Delete the note' }).click();
    await confirmDialog(page, 'Delete the note?').waitFor();
  },
  // A pronunciation typed under Save to my dictionary waits for its Save, so leaving with it asks first (#3400).
  'rail-pronunciation-leave-confirm': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'tired');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Look up in the dictionary or the Story Bible' }).click();
    const rail = await openRail(page);
    await rail.getByLabel('Pronunciation of tired for my dictionary').fill('TY-erd');
    await clickNav(page, 'Production');
    await confirmDialog(page, 'Unsaved changes').waitFor();
  },
  // A Story Bible name chosen on the Words tab: the card's How I will say it is the Story Bible entry's own row (#2595).
  'rail-words-name': async (page) => {
    await openRailTab(page, 'Words');
    const rail = await openRail(page);
    await rail.getByRole('row', { name: /^White Rabbit\b/ }).click();
    await rail.getByRole('group', { name: 'Word: White Rabbit' }).waitFor();
    await rail.getByLabel('How I say White Rabbit').waitFor();
  },
  // The dictionaries' candidates for a name, opened on its Words card (#2595).
  'rail-words-candidates': async (page) => {
    await openRailTab(page, 'Words');
    const rail = await openRail(page);
    await rail.getByRole('row', { name: /^Alice\b/ }).click();
    await rail.getByRole('group', { name: 'Word: Alice' }).waitFor();
    await rail.getByRole('button', { name: 'From the dictionaries' }).click();
    await rail.getByRole('list', { name: 'Dictionary candidates for Alice' }).getByRole('listitem').first().waitFor();
  },
  'rail-story-bible': async (page) => openRailTab(page, 'Story Bible'),
  'rail-notes': async (page) => openRailTab(page, 'Notes'),
  // The first-use tip over the reader, as the narrator meets it the first time Script opens.
  'first-use-tip': async (page) => {
    await goToPage(page, 'Script', { keepTips: true });
    await page.getByRole('complementary', { name: 'Tip' }).waitFor();
  },
  // The narrator picks a chapter in the jump menu: focus lands on that chapter's heading, drawn with its ring (#2902).
  'chapter-jump-focus': async (page) => {
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+k');
    const field = page.getByRole('combobox', { name: 'Jump menu' });
    await field.fill('chapter 3');
    await page.getByRole('option').first().waitFor();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'detached' });
    await expect(page.locator('h2:focus')).toHaveCount(1);
  },
  'chapter-list': async (page) => {
    await goToPage(page, 'Script');
    const drawerButton = page.getByRole('button', { name: 'Chapters', exact: true });
    if (await drawerButton.isVisible()) await drawerButton.click();
    const list = page.getByRole('list', { name: 'Chapters' }).and(page.locator(':visible'));
    await list.getByRole('button', { name: /Chapter 3/ }).click();
    // Choosing a chapter closes the drawer; it is opened again on the chapter now current, which is the picture.
    if (await drawerButton.isVisible()) await drawerButton.click();
    await list
      .locator('[aria-current="true"]')
      .getByText(/Chapter 3|Pool of Tears/)
      .first()
      .waitFor();
  },
  'reader-context-menu': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'tired');
    await page.getByRole('toolbar', { name: 'Selection tools' }).waitFor();
    const at = await page.evaluate(() => {
      const box = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    // The selection toolbar can sit over the word it belongs to; the menu answers for the word under the pointer as well, so close the toolbar first.
    await page.keyboard.press('Escape');
    await page.getByRole('toolbar', { name: 'Selection tools' }).waitFor({ state: 'detached' });
    await page.mouse.click(at.x, at.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Mark as' }).waitFor();
  },
  'speaker-picker': async (page) => {
    await goToPage(page, 'Script');
    await page.locator('button[data-chip]').first().click();
    await page.getByRole('combobox', { name: 'Search speakers' }).waitFor();
    await page.getByRole('listbox', { name: 'Speakers' }).waitFor();
  },
  // The local model is off until Settings turns it on; the mock's stand-in then suggests a speaker for the line the rules left unknown.
  'speaker-suggested-by-model': async (page) => {
    await openSettings(page, 'Project');
    const row = await showSettingsRow(page, 'project.speakerFallback');
    const toggle = row.getByRole('switch', { name: /Ask a local model about unknown speakers/ });
    await expect(toggle).toBeEnabled();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await goToPage(page, 'Script');
    // The line the mock's rules leave unknown ("Have some wine") is at the tea-party; Jump to goes there at every width.
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Have some wine');
    await page
      .getByRole('option', { name: /Have some wine/ })
      .first()
      .click();
    await page.getByRole('combobox', { name: 'Jump menu' }).waitFor({ state: 'detached' });
    const unknown = await page.locator('button[data-chip][data-state="unknown"]').first().getAttribute('data-chip');
    await page.getByRole('button', { name: 'Find who speaks each line' }).click();
    await page
      .locator('[data-toast-stack]')
      .getByText(/The local model suggested 1 of them/)
      .waitFor();
    const chip = page.locator(`button[data-chip="${unknown}"][data-state="suggested"]`);
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
    await page.getByRole('option', { name: /Confirm .* Suggested by the local model/ }).waitFor();
  },
  'skip-to-side-panel': async (page) => {
    await goToPage(page, 'Script');
    const skip = page.getByRole('button', { name: 'Skip to the side panel' });
    await skip.focus();
    await page.waitForFunction(() => document.activeElement?.textContent === 'Skip to the side panel');
  },
  'bookmark-added': async (page) => {
    await goToPage(page, 'Script');
    await page.getByRole('region', { name: /^Script reader/ }).focus();
    await page.keyboard.press('b');
    await page.locator('[data-toast-stack]').getByText('Bookmark added.').waitFor();
    // The new bookmark's editor opens by itself; the picture is the toast and the ribbon, so close the editor.
    await page.keyboard.press('Escape');
    // Focus returns to the ribbon after the popover has closed, not with the Escape press, and its tooltip would be portalled outside the
    // landmarks. Blur only once focus has landed: a blur sent before it finds the body, does nothing, and the focus that follows opens the
    // tooltip for good (#2849).
    await page.waitForFunction(() => document.activeElement?.closest('[data-bm]') != null);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // Bounded, and not swallowed: a tooltip that stays fails here and says so, instead of using up the test's time.
    await page.locator('[role="tooltip"]').waitFor({ state: 'detached', timeout: 5_000 });
  },
  // The jump menu on the Script: the page's own groups first, under "On this page".
  'jump-menu': async (page) => {
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Jump menu' }).waitFor();
    await page.getByRole('option', { name: /^Chapters/ }).waitFor();
  },
  // Ctrl+F searches the page: the term is typed into the menu and the host's whole-book matches come back under "In the script",
  // replacing its "Searching…" row; a match row names its chapter and paragraph.
  'search-menu': async (page) => {
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Alice');
    await page.getByText('In the script', { exact: true }).waitFor();
    await page.getByRole('option', { name: /¶/ }).first().waitFor();
    await page.getByRole('option', { name: 'Searching…' }).waitFor({ state: 'detached' });
  },
  'search-shown': async (page) => {
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Alice');
    await page.getByText('In the script', { exact: true }).waitFor();
    // A Story Bible entry named Alice is listed first; a match in the text names its chapter and paragraph.
    await page.getByRole('option', { name: /¶/ }).first().click();
    await page.getByRole('combobox', { name: 'Jump menu' }).waitFor({ state: 'detached' });
    await page.locator('mark[data-kind="search"]').first().waitFor();
  },
  // The current match against the others, with no menu over the reader: the first match chosen, then F3 twice.
  'search-current': async (page) => {
    await goToPage(page, 'Script');
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('Alice');
    await page.getByRole('option', { name: /¶/ }).first().click();
    await page.getByRole('combobox', { name: 'Jump menu' }).waitFor({ state: 'detached' });
    const current = page.locator('.a-find-cur');
    await current.waitFor();
    const first = await current.evaluate((mark) => mark.closest('[data-pid]')?.getAttribute('data-pid'));
    await page.keyboard.press('F3');
    await page.keyboard.press('F3');
    // The third match of "Alice" is in the paragraph after the first one's (Chapter 1, ¶ 3).
    await expect.poll(() => current.evaluate((mark) => mark.closest('[data-pid]')?.getAttribute('data-pid'))).not.toBe(first);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  // Find has no bar of its own on the Script page: its steps and count are the jump menu's Search group while a search shows.
  'search-steps': async (page) => {
    await showFindSteps(page, 'Alice');
    await page
      .getByRole('option', { name: /^Next match/ })
      .getByText(/^1 of \d+ for “alice”$/)
      .waitFor();
  },
  'search-steps-capped': async (page) => {
    await showFindSteps(page, 'the');
    await page
      .getByRole('option', { name: /^Next match/ })
      .getByText(/^1 of the first 1000 of \d+ for “the”$/)
      .waitFor();
  },
  'selection-tools': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).waitFor();
  },
  'mark-composer': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem').first().click();
    await page.getByRole('dialog').waitFor();
  },
  'define-marks': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Define marks…' }).click();
    await page.getByRole('dialog', { name: 'Define how you mark up' }).waitFor();
  },
  // The Colour box of the first mark, opened: its swatches in a popover over the dialog.
  'define-marks-colour': async (page) => {
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'Rabbit');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Define marks…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Define how you mark up' });
    await dialog
      .getByRole('button', { name: /^Colour: / })
      .first()
      .click();
    await page.getByRole('radiogroup', { name: 'Colour' }).waitFor();
  },
  'text-settings': async (page) => {
    await goToPage(page, 'Script');
    await page.getByRole('button', { name: /^Text settings: / }).click();
    await page.getByLabel('Text settings', { exact: true }).getByRole('combobox', { name: 'Font' }).waitFor();
  },
  'credits-cards': async (page) => {
    await goToPage(page, 'Script');
    // The default mock project has no Title/Author/Narrator value set, so the shipped opening template's tokens render as unresolved
    // chips (C6): the credits' card counts them under its facts. The chapter list's row goes to the credits.
    await page
      .getByRole('list', { name: 'Chapters' })
      .getByRole('button', { name: /Opening credits$/ })
      .first()
      .click();
    await page
      .getByText(/unresolved token/)
      .first()
      .waitFor();
  },
  // The credits-setup banner and the credits card's own Fill in button: the mock's setup seam.
  'credits-setup-banner': async (page) => {
    await page.goto('/?mockCredits=setup');
    await settlePage(page);
    // Home's own dialog opens first (it is modal, so the nav below is unreachable until it closes): dismiss it for the session, leaving
    // the page's own banner.
    await clickVisible(page, 'button', 'Not now');
    await goToPage(page, 'Script');
    // The banner sits at the top of the book, above the Opening credits.
    await page.getByText(/The credits need 3 values/).waitFor();
    // The reader opens on Chapter 1, below the banner, and a scroll to its top alone does not stay: the chapter list's Opening credits row (in
    // the drawer below the wide layout) takes it to the credits first, as it takes a narrator.
    const drawerButton = page.getByRole('button', { name: 'Chapters', exact: true });
    if (await drawerButton.isVisible()) await drawerButton.click();
    await page
      .getByRole('list', { name: 'Chapters' })
      .and(page.locator(':visible'))
      .getByRole('button', { name: /Opening credits$/ })
      .first()
      .click();
    // The row puts the credits card at the top of the reader, which leaves the banner just above it: step back to it.
    await page.getByRole('region', { name: /^Script reader/ }).evaluate((reader) => (reader.scrollTop = 0));
    await expect(page.getByText(/The credits need 3 values/)).toBeInViewport();
    await page.getByRole('button', { name: 'Fill in' }).first().waitFor();
  },
  // The retail sample: ?mockCredits=extras picks lines 1-3 of Chapter 3, reached from the chapter list.
  'retail-sample': async (page) => {
    await page.goto('/?mockCredits=extras');
    await settlePage(page);
    await goToPage(page, 'Script');
    const drawerButton = page.getByRole('button', { name: 'Chapters', exact: true });
    if (await drawerButton.isVisible()) await drawerButton.click();
    await page
      .getByRole('list', { name: 'Chapters' })
      .and(page.locator(':visible'))
      .getByRole('button', { name: /Chapter 3/ })
      .click();
    await page.getByText(/Retail sample starts/).waitFor();
  },
  'reader-dark': async (page) => {
    await chooseTheme(page, 'Dark');
    await goToPage(page, 'Script');
  },
  'no-manuscript': async (page) => {
    await openWithoutManuscript(page, 'Script');
  },
};

/** The rail as the width shows it: the column from 1281 px, else the drawer the reader header's side-panel button opens. */
async function openRail(page: Page): Promise<Locator> {
  const rail = page
    .getByRole('region', { name: RAIL })
    .or(page.locator(`section[aria-label="${RAIL}"]`))
    .first();
  if (!(await rail.isVisible())) await page.getByRole('button', { name: RAIL }).click();
  await rail.waitFor();
  return rail;
}

async function openRailTab(page: Page, tab: string, load = true): Promise<void> {
  if (load) await goToPage(page, 'Script');
  const rail = await openRail(page);
  await rail.getByRole('tab', { name: tab, exact: true }).click();
  await rail.getByRole('tab', { name: tab, exact: true, selected: true }).waitFor();
}
