// The helpers the page drivers (drivers/<page>.ts) share: navigation, waits and the steps more than one state takes.
import { expect, type Locator, type Page } from '@playwright/test';
import { settlePage } from '../helpers/settle';
import { pinTheDay } from '../lib/pinnedDay';

export type Driver = (page: Page) => Promise<void>;

/**
 * Drives a state on the mock's day (lib/pinnedDay.ts): the app is loaded again with the page's `Date` reading MOCK_DAY, then `driver` runs.
 * For a state whose picture is compared with another's (a `sameAs`, a duplicate) and shows the real day, such as the Production home's
 * "done Nov 19 (est.)": the shards of a CI run last half an hour, so two captures of one picture can fall either side of a UTC midnight.
 * Not for a state that installs `page.clock` itself.
 */
export function onMockDay(driver: Driver): Driver {
  return async (page) => {
    await pinTheDay(page);
    await page.goto('/');
    await settlePage(page);
    await driver(page);
  };
}

// Stops every page timer (setTimeout, requestAnimationFrame) where it stands. Installed only for
// the states that need it: a fake clock left on for a whole run interferes with React 19's
// transition scheduling (the mobile nav drawer stops closing after navigation).
// The installed clock keeps running until it is paused, so on a busy page (a loaded CI runner)
// the 10 ms target can already be behind it when pauseAt runs ("Cannot fast-forward to the
// past"): read the clock again and retry rather than pause further ahead, which would fire timers.
export async function freezeClock(page: Page): Promise<void> {
  await page.clock.install();
  for (let attempt = 1; ; attempt += 1) {
    const now = await page.evaluate(() => Date.now());
    try {
      await page.clock.pauseAt(new Date(now + 10));
      return;
    } catch (error) {
      if (attempt >= 5 || !String(error).includes('Cannot fast-forward to the past')) throw error;
    }
  }
}

// Opens the Booth (after a reload with a mock seam, when one is given) on its default chapter, Chapter 1, once the text is
// on screen.
export async function openBooth(page: Page, query = ''): Promise<void> {
  if (query) {
    await page.goto(`/${query}`);
    await settlePage(page);
  }
  await goToPage(page, 'Booth');
}

export async function clickVisible(page: Page, role: Parameters<Page['getByRole']>[0], name: string | RegExp): Promise<void> {
  // The nav rail is visible at every captured viewport except the reflow one, where only Settings states are captured
  // and they navigate through clickNav, so the click's own auto-wait is enough.
  await page
    .getByRole(role, { name, exact: typeof name === 'string' })
    .and(page.locator(':visible'))
    .first()
    .click();
}

type AppPage = 'Production' | 'Schedule' | 'Script' | 'Story Bible' | 'Booth' | 'Editing' | 'Proof' | 'Pickups' | 'Master & QC' | 'Delivery' | 'Settings';

// Every page opens with the shared `Heading` primitive, an <h1>: it is what proves the page has arrived.
export const PAGE_HEADING: Record<AppPage, string> = {
  Production: 'Production',
  Schedule: 'Schedule',
  Script: 'Script',
  'Story Bible': 'Story Bible',
  // A visually hidden <h1>: the Booth's own status line names the chapter (benchmark mock 03).
  Booth: 'Booth',
  Editing: 'Editing',
  Proof: 'Proof',
  Pickups: 'Pickups',
  'Master & QC': 'Master & QC',
  Delivery: 'Delivery',
  Settings: 'Settings',
};

// The heading renders before the page's data does (chapters, the track list and the chapter estimate load after mount),
// so a page whose main content is the same in every state also gets a wait for that content. Pages left out (Story Bible,
// Settings) show different content per state, so their drivers wait for their own.
const PAGE_CONTENT: Partial<Record<AppPage, (page: Page) => Locator>> = {
  // The chapter pipeline is drawn once the production overview has answered.
  Production: (page) => page.getByRole('table', { name: 'Chapter pipeline' }),
  Script: (page) => page.locator('p[data-pid]'),
  // The footer's Record control, drawn once the chapter has loaded (credits states pick theirs afterwards).
  Booth: (page) => page.getByRole('button', { name: /^(Record|Stop)$/, includeHidden: true }),
};

// Clicks an item of the app's own navigation, and only that: the Settings category rail reuses the labels "Proof"
// and "Story Bible", so an unscoped query can land on the wrong control. The shell renders one of two navigation asides
// per width (the full sidebar from 1400 px, the icon rail below), the other is display:none, and both come before <main>
// in the DOM, so the first visible aside is the navigation.
/** Opens the Story Bible on the first entry and presses its Play, so the app asks to download the local preview voice. */
export async function askForThePreviewVoice(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await settlePage(page);
  await clickNav(page, 'Story Bible');
  await page.getByRole('table', { name: 'Story Bible entries' }).locator('[data-entry-id]').first().click();
  await page.getByRole('button', { name: 'Play preview' }).first().click();
}

// A nav item that carries a count badge is named "Proof, 14" (NavButton), so the item is found by its name and an optional count.
const navItemName = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(, \\d+)?$`);

export async function clickNav(page: Page, name: AppPage): Promise<void> {
  // Below `md` the navigation is behind an "Open navigation" button (the reflow viewport): open the drawer, pick
  // the item, and wait for the drawer to close so the page behind it is the one photographed. Only when the menu button
  // is what the layout shows, never on a timeout guess.
  const menuButton = page.getByRole('button', { name: 'Open navigation' });
  const railItem = page
    .locator('aside:visible')
    .first()
    .getByRole('button', { name: navItemName(name) });
  // `isVisible` answers at once, and straight after `load` the app may not have drawn its shell: asked then, a narrow window reads as a wide one and the
  // rail is waited for until the test times out (#4469, #3930). Wait for whichever of the two this layout draws.
  await menuButton.or(railItem).first().waitFor();
  if (await menuButton.isVisible()) {
    await menuButton.click();
    const drawer = page.getByRole('dialog', { name: 'Navigation' });
    await drawer.getByRole('button', { name: navItemName(name) }).click();
    await drawer.waitFor({ state: 'hidden' });
    return;
  }
  await railItem.click();
  // Below 1360 px the rail opens over the page while the pointer is on it: leave it, so it does not cover the page it just opened.
  const viewport = page.viewportSize();
  if (viewport) await page.mouse.move(viewport.width - 1, viewport.height - 1);
}

// Navigates through the nav and waits until the destination has arrived (its heading, and its content where that is the
// same in every state), so a driver can never photograph the page it just left or one still loading: a click returns as
// soon as it is dispatched, not when the next page has rendered.
// The address of each page, for reaching one without its rail item.
const PAGE_PATH: Record<AppPage, string> = {
  Production: '/',
  Schedule: '/schedule',
  Script: '/script',
  'Story Bible': '/story-bible',
  Booth: '/booth',
  Editing: '/editing',
  Proof: '/proof',
  Pickups: '/pickups',
  'Master & QC': '/master',
  Delivery: '/delivery',
  Settings: '/settings',
};

// A project with no manuscript (`?mockNoManuscript=1`), opened by its address: its rail item is off, so a press on it opens a
// note instead. The page draws its own "import a manuscript" state, the one every page that needs the manuscript draws, and nothing
// redirects.
export async function openWithoutManuscript(page: Page, name: AppPage): Promise<void> {
  await page.goto('/?mockNoManuscript=1');
  await settlePage(page);
  await page.evaluate((path) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, PAGE_PATH[name]);
  await page.getByText('This project has no manuscript yet. Import one to begin.').waitFor();
}

export async function goToPage(page: Page, name: AppPage, options: { keepTips?: boolean } = {}): Promise<void> {
  await clickNav(page, name);
  // includeHidden: a dialog that opens by itself on arrival (the Booth's connect dialog, Editing's link dialog) hides the page from the accessibility tree.
  await page.getByRole('heading', { level: 1, name: PAGE_HEADING[name], exact: true, includeHidden: true }).waitFor();
  await PAGE_CONTENT[name]?.(page).first().waitFor();
  // The nav's item left the page with the click, so a key within `SAME_GESTURE_MS` (echoGuard.ts) of it is taken for that click's own and ignored (#4268, #4898).
  // A test reaches its first key within 80 ms of that click, which a narrator does not; 150 ms of real time is past it on a page clock at 70% too.
  if (name === 'Booth') await page.waitForTimeout(150);
  // A first-use tip floats over the page the first time it is opened; every state but the tip's own is a picture of the page without it.
  if (name === 'Script' && !options.keepTips) await dismissTip(page);
}

/** Presses Got it on the first-use tip once it has loaded, and waits for it to go. A page whose tip was already dismissed has none. */
async function dismissTip(page: Page): Promise<void> {
  const tip = page.getByRole('complementary', { name: 'Tip' });
  try {
    await tip.waitFor({ timeout: 2000 });
  } catch {
    return;
  }
  await tip.getByRole('button', { name: 'Got it' }).click();
  await tip.waitFor({ state: 'detached' });
}

// Opens Proof's chapter view (`/proof/:chapterId`) with no track linked. Nothing on Proof links to it (the engine panel's
// Chapter links table does, for a linked chapter), so the address is opened in place, the way the Back and Forward history does. The mock's chapter ids are `chapter-<n>` for "Chapter <n>".
export async function openProofChapter(page: Page, chapterTitle = 'Chapter 1'): Promise<void> {
  const number = /^Chapter (\d+)$/.exec(chapterTitle)?.[1];
  if (!number) throw new Error(`no chapter number in ${chapterTitle}`);
  await goToPage(page, 'Proof');
  await page.evaluate((path) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, `/proof/chapter-${number}`);
  await page.getByRole('heading', { level: 1, name: new RegExp(`^Proof · ${chapterTitle}(: | — |$)`) }).waitFor();
}

// The chapter view's compare run (the retired Proofing page's setup, run and results), scrolled into view for the picture.
export function compareRun(page: Page): Locator {
  return page.getByRole('region', { name: 'Compare the recording with the script' });
}

// Opens Master & QC (after a reload with mock seams, when given) and waits for the delivery profile and the mastering chain to
// have been read, so the page shows what it judges against and masters with.
export async function openMaster(page: Page, query = ''): Promise<void> {
  if (query) {
    await page.goto(`/${query}`);
    await settlePage(page);
  }
  await goToPage(page, 'Master & QC');
  await page.getByTitle('Open Delivery').waitFor();
  // The chain card's help appears once the rows are read, whichever row it is (a DAW row has no steps of the app's to list).
  await page.getByRole('button', { name: 'About the mastering chain' }).waitFor();
}

// Opens the Production home, with a `?mockProduction=` seed when given, once its board is drawn (the app's page at `/`).
export async function openProduction(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await settlePage(page);
  await page.getByRole('heading', { level: 1, name: PAGE_HEADING.Production, exact: true }).waitFor();
  await page.getByRole('table', { name: 'Chapter pipeline' }).waitFor();
}

// Opens Master & QC and checks the mock picker's three files (two WAVs, one of them silent, and an MP3). The mock reads a quarter
// of a file per poll, so a measurement that is not held runs to its end in a few seconds.
export async function measureOnMaster(page: Page, query = ''): Promise<void> {
  await openMaster(page, query);
  await page.getByRole('button', { name: 'Check files…' }).click();
  await masterFileRows(page).first().waitFor();
}

// The table's rows that have a file behind them. The table draws a waiting row per chapter before anything is measured, so the grid
// alone no longer says that files have arrived: a row the table does not mark `data-no-file` does.
export function masterFileRows(page: Page): Locator {
  return page.getByRole('grid', { name: 'Per-file checks' }).locator('tbody tr:not([data-no-file])');
}

// Opens Master & QC's Diagnostics section, after a reload with mock seams when given, once its
// thresholds are read, and scrolls it to the top of the window: it sits below the checks and the mastering chain.
export async function openDiagnostics(page: Page, query = ''): Promise<void> {
  await openMaster(page, query);
  await page.getByRole('region', { name: 'Thresholds' }).getByText('Room-tone change').waitFor();
  await scrollToTop(page, page.getByRole('region', { name: 'Diagnostics' }));
}

// A panel by its heading: the rebuilt pages' panels are regions named by no label of their own.
export function panelTitled(page: Page, title: string | RegExp): Locator {
  return page.getByRole('region').filter({ has: page.getByRole('heading', { name: title, exact: typeof title === 'string' }) });
}

// Scrolls a region to the top of the page's scroller, so a capture of the window shows it (a section below the fold).
export async function scrollToTop(page: Page, region: Locator): Promise<void> {
  await region.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
}

// scrollToTop for a panel the page lays out while it is being scrolled to (the rest of the measured page - the consistency card,
// the package aside - draws after the rule list does): a scroll taken before that has settled is clamped and can leave the page where
// `measured` left it, a capture identical to `measured`'s (CI, #3930). Scrolls again until the page has moved and the panel is at
// the top of its scroller; it fails with what it saw, not with an identical capture.
export async function scrollToTopHeld(page: Page, panel: Locator): Promise<void> {
  const where = () =>
    panel.evaluate((element) => {
      let scroller: HTMLElement | null = element.parentElement;
      while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight))
        scroller = scroller.parentElement;
      if (!scroller) return { moved: false, atTop: false, canMove: false };
      const gap = element.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      return { moved: scroller.scrollTop > 0, atTop: gap <= 4, canMove: true };
    });
  await expect
    .poll(
      async () => {
        await scrollToTop(page, panel);
        const seen = await where();
        return seen.canMove && seen.moved && seen.atTop;
      },
      { message: 'the rule list scrolled to the top of the page, and the page moved off where `measured` leaves it', timeout: 10_000 },
    )
    .toBe(true);
}

// Picks the mock's five files (opening/closing credits, two chapters, a retail sample) with the Master to spec card's own
// "Choose files to master…" (#2931; the -many and -long approval drivers use the header's icon), and assigns the three
// non-chapter roles the mock picker cannot infer on its own.
export async function pickFilesToMaster(page: Page): Promise<void> {
  await page.getByRole('region', { name: 'Master to spec' }).getByRole('button', { name: 'Choose files to master…' }).click();
  await page.getByRole('table', { name: 'Files to export' }).waitFor();
  await page.getByLabel('Role for 00 Opening credits.wav').selectOption('credits_opening');
  await page.getByLabel('Role for 00 Closing credits.wav').selectOption('credits_closing');
  await page.getByLabel('Role for Retail sample.wav').selectOption('retail_sample');
}

// Opens the Diagnostics tab and checks the mock picker's three files (the unheld mock reads a quarter of a file per poll).
export async function checkOnDiagnostics(page: Page, query = ''): Promise<void> {
  await openDiagnostics(page, query);
  await page.getByRole('button', { name: 'Choose files to check…' }).click();
  await page.getByRole('table', { name: 'Checked files' }).waitFor();
}

// Takes away every toast on the page (an end raises its own, and an error is a toast of its own that stays), one press at a time.
async function dismissToasts(page: Page): Promise<void> {
  const dismissToast = page.getByRole('button', { name: 'Dismiss message' });
  for (let press = 0; press < 6; press += 1) {
    if ((await dismissToast.count()) === 0) return;
    await dismissToast
      .first()
      .click({ timeout: 1_000 })
      .catch(() => undefined);
  }
  await dismissToast
    .first()
    .waitFor({ state: 'detached', timeout: 1_000 })
    .catch(() => undefined);
}

// Waits for the diagnostics check to end with `message`, then dismisses the toast its end raises (as measurementEnded does).
export async function diagnosticsEnded(page: Page, message: string | RegExp): Promise<void> {
  await page.getByRole('region', { name: 'Diagnostics' }).getByText(message).waitFor({ timeout: 15_000 });
  await dismissToasts(page);
}

// Waits for the measurement to end with `message` on the page (the unheld mock reads three files in twelve polls, about six
// seconds), then dismisses the toast the same end raises (job:ended), which would otherwise race the screenshot.
export async function measurementEnded(page: Page, message: string | RegExp): Promise<void> {
  await page.getByText(message).first().waitFor({ timeout: 15_000 });
  await dismissToasts(page);
}

// The Production home's board exists only once its overview has been read, so it is the proof that the whole page (not just its
// heading) is there before a state that adds nothing of its own is photographed.
export async function productionLoaded(page: Page): Promise<void> {
  await PAGE_CONTENT.Production?.(page).first().waitFor();
  // A fresh page has its pointer at 0,0, on the rail, which opens over the board's first column below 1360 px and then
  // intercepts the click on a row's Chapter cell. Park the pointer mid-page.
  const viewport = page.viewportSize();
  if (viewport) await page.mouse.move(viewport.width / 2, viewport.height / 2);
}

// A chapter's row in the Production pipeline. A prefix match on the Chapter cell ("Chapter 1" and "Chapter 1 — Down the Rabbit-Hole"),
// with a word boundary so "Chapter 1" never matches "Chapter 10".
// A string names an English chapter ("Chapter 4", ended by a `\b` word boundary); a RegExp is used as given, for a title that has no ASCII word boundary (an Arabic one).
export function boardRow(page: Page, chapter: string | RegExp): Locator {
  return page
    .getByRole('table', { name: 'Chapter pipeline' })
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: typeof chapter === 'string' ? new RegExp(`^${chapter}\\b`) : chapter }) });
}

// Opens a pipeline row's menu (the mock's row menu, useChapterTools) and picks one of its items: a right click on the row's Chapter cell.
export async function rowMenu(page: Page, chapter: string | RegExp, item: string): Promise<void> {
  await boardRow(page, chapter).getByRole('cell').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: item }).click();
}

// ConfirmDialog is an alertdialog (Base UI AlertDialog) and every other dialog is a role="dialog". Wait for
// either, so a state driver does not care which family its dialog is in.
export function confirmDialog(page: Page, name: string | RegExp) {
  return page.getByRole('dialog', { name }).or(page.getByRole('alertdialog', { name }));
}

// Replace manuscript has one place, the Settings page's Project category (SNM-2): the Production page no longer carries it.
export async function clickReplaceManuscript(page: Page): Promise<void> {
  await openSettings(page, 'Project');
  await clickVisible(page, 'button', 'Replace manuscript…');
  // Step 1 of the import (the mock's "Choose your manuscript"): the host's file chooser, and so the preview, follows this button.
  await clickVisible(page, 'button', 'Choose a file…');
}

// Opens the import review dialog with the mock's own preview (`?mockImportPreview=`, main.tsx): "Replace manuscript" begins the same
// select, preview and confirm flow as "Import manuscript". Returns the dialog, so a driver can work inside it.
export async function openImportReview(page: Page, preview?: 'markdown' | 'repaired' | 'text') {
  if (preview) {
    await page.goto(`/?mockImportPreview=${preview}`);
    await settlePage(page);
  }
  await clickReplaceManuscript(page);
  const extension = preview === 'markdown' ? 'md' : preview === 'text' ? 'txt' : 'docx';
  const dialog = confirmDialog(page, `Import Alice.${extension}`);
  await dialog.waitFor();
  return dialog;
}

// Opens a chapter's recording check from its row menu on the Production board (docs/utilities/recording-coverage.md), optionally booted with a
// mock seed (main.tsx). Returns the Check recordings dialog.
export async function openRecordingCheck(page: Page, chapter: string, seed?: string) {
  if (seed) {
    await page.goto(`/?${seed}`);
    await settlePage(page);
  }
  await productionLoaded(page);
  await rowMenu(page, chapter, 'Check recordings');
  // Check recordings, the one recording check, with the row's chapter ticked once its chapters and options have loaded.
  const dialog = page.getByRole('dialog', { name: 'Check recordings' });
  await dialog.getByRole('button', { name: 'Check 1 chapter' }).waitFor();
  return dialog;
}

// Opens Check recordings from a chapter's row menu and shows that chapter's stored result (its row's Show result). Returns the dialog.
export async function showResult(page: Page, chapter: string, seed?: string) {
  const dialog = await openRecordingCheck(page, chapter, seed);
  await dialog.getByRole('button', { name: new RegExp(`^Show result: ${chapter}\\b`) }).click();
  await dialog.getByRole('button', { name: 'Back to chapters' }).waitFor();
  await dialog.getByText('Reading the last check…').waitFor({ state: 'detached' });
  return dialog;
}

// Opens a chapter's track slide-over from its Recorded cell, booted with a mock seed
// (main.tsx's `?mockChapterLink=`), and waits for its saved-project facts to have loaded. Returns the dialog.
export async function openTrackPanel(page: Page, chapter: string, seed: string) {
  await page.goto(`/?${seed}`);
  await settlePage(page);
  await productionLoaded(page);
  // A Voice folders project words the item and the slide-over's title with folder (#3363).
  const noun = seed.includes('mockVoiceFolders') ? 'Folder' : 'Track';
  await rowMenu(page, chapter, `Chapter ${noun.toLowerCase()}…`);
  // The slide-over's name carries the chapter's subtitle after " — " or ": ".
  const dialog = page.getByRole('dialog', { name: new RegExp(`^${noun}: ${chapter}(: | — |$)`) });
  await dialog.getByText('Reading the saved project…').waitFor({ state: 'detached' });
  return dialog;
}

// The Production home booted with a stage suggestions seed (`?mockStages=`, main.tsx), once the first read has answered: the chips
// above the board (`mixed`) or its error chip (`error`) are on screen.
async function openStageSuggestions(page: Page, seed: 'mixed' | 'error') {
  await page.goto(`/?mockStages=${seed}`);
  await settlePage(page);
  await productionLoaded(page);
}

// A chapter's stage slide-over on the `mixed` seed. Returns the slide-over.
export async function openStageEvidence(page: Page, chapter: string | RegExp) {
  await openStageSuggestions(page, 'mixed');
  // The readiness chip on the chapter's current-stage cell opens the readiness slide-over (SN-P8; the old stage slide-over is gone).
  await boardRow(page, chapter)
    .getByRole('button', { name: /^Stage readiness: / })
    .click();
  const view = page.getByRole('dialog', { name: 'Stage readiness' });
  await view.locator('[data-verdict-pill]').waitFor();
  return view;
}

// Opens Chapter 7's editing check panel from its stage slide-over's "Editing check",
// booted with a mock seed (`?mockEditingSignal=`/`?mockEditing=`/`?mockEditingCandidates=1`, main.tsx). Unlike openStageEvidence
// this never uses the `mixed` seed: Chapter 7 is `mixed`'s own "evidence changed" demo - a query-string seed instead gives
// Chapter 7 (already in Editing status in the fixture) a plain, uncontested editing signal. Returns the panel.
export async function openEditingCheck(page: Page, query: string) {
  await page.goto(`/?${query}`);
  await settlePage(page);
  await productionLoaded(page);
  await rowMenu(page, 'Chapter 7', 'Editing check…');
  const panel = page.getByRole('dialog', { name: /^Editing check: Chapter 7\b/ });
  await panel.getByRole('button', { name: /^Check editing|Check again$/ }).waitFor();
  return panel;
}

/** Opens the engine panel from the header's engine chip, whatever state
 * the chip is in, and waits for the panel to have read its REAPER project. Returns the panel. */
export async function openEnginePanel(page: Page, daw: 'REAPER' | 'Audacity' = 'REAPER'): Promise<Locator> {
  await page
    .locator('header')
    .getByRole('button', { name: new RegExp(`^${daw}: `) })
    .click();
  const panel = page.getByRole('dialog', { name: 'Audio engine' });
  // An Audacity project's card takes the place of the REAPER project section.
  await panel.getByRole('region', { name: `${daw} project` }).waitFor();
  if (daw === 'REAPER') await panel.getByRole('status').filter({ hasText: 'Looking for the REAPER project file…' }).waitFor({ state: 'detached' });
  return panel;
}

// Opens Chapter 1's editing check panel from the engine panel's Chapter links list (the editing check's second entry point), booted with a mock seed. Returns the panel.
export async function openEditingCheckFromEngine(page: Page, query: string) {
  await page.goto(`/?${query}`);
  await settlePage(page);
  const engine = await openEnginePanel(page);
  // Editing check is in each Chapter links row's More actions menu.
  await engine.getByRole('button', { name: 'More actions for Chapter 1', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Editing check…' }).click();
  const panel = page.getByRole('dialog', { name: /^Editing check: Chapter 1\b/ });
  await panel.getByRole('button', { name: /^Check editing|Check again$/ }).waitFor();
  return panel;
}

// The Settings page: a category list (the navigation named "Settings categories") beside one category's pane. Its labels repeat the
// primary navigation's ("Project"), so every query for a category is scoped to that navigation. Narrower than the page's container
// query (760 px) the list folds behind one "Category" button, which is opened to pick and closes itself on a pick.
function settingsCategories(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Settings categories' });
}

/** Opens a row of the category list by its label, opening the folded list first when that is how the width shows it. */
export async function openSettingsCategory(page: Page, label: string): Promise<void> {
  const nav = settingsCategories(page);
  const choice = nav.getByRole('button', { name: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) });
  if (!(await choice.isVisible())) await nav.getByRole('button', { name: /^Category/ }).click();
  await choice.click();
  await page.getByRole('heading', { level: 2, name: label, exact: true }).waitFor();
}

/** Opens the Settings page (after a reload with a mock seam when `query` is given), on a category when one is named. */
export async function openSettings(page: Page, category?: string, query = ''): Promise<void> {
  if (query) {
    await page.goto(`/${query}`);
    await settlePage(page);
  }
  await goToPage(page, 'Settings');
  if (category) await openSettingsCategory(page, category);
}

/** One row of the open category, found by its registry id (`data-row`), scrolled to the top of the page area. */
export async function showSettingsRow(page: Page, id: string): Promise<Locator> {
  const row = page.locator(`[data-row="${id}"]`);
  await row.waitFor();
  await row.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  return row;
}

/** Opens a category's Advanced group (closed until opened) and scrolls it to the top of the page area, so what it holds is what the shot shows. */
export async function openAdvanced(page: Page): Promise<void> {
  const advanced = page.getByRole('button', { name: /^Advanced \(\d+\)$/ });
  await advanced.click();
  await advanced.and(page.locator('[aria-expanded="true"]')).waitFor();
  await advanced.evaluate((button) => button.scrollIntoView({ block: 'start' }));
}

// Chooses the theme the way a narrator does, with Settings' Appearance & keys category.
export async function chooseTheme(page: Page, theme: 'Light' | 'Dark'): Promise<void> {
  await openSettings(page, 'Appearance & keys');
  await page.getByRole('radiogroup', { name: 'Theme' }).getByRole('radio', { name: theme, exact: true }).check();
}

// Settings > Voice & pronunciation with the narrator's own Merriam-Webster key saved in the mock: the key row (under Advanced) then says Key saved.
export async function saveMerriamWebsterKey(page: Page): Promise<void> {
  await openSettings(page, 'Voice & pronunciation');
  await openAdvanced(page);
  await page.getByLabel('Merriam-Webster key', { exact: true }).fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
  await clickVisible(page, 'button', 'Save key');
  await page.getByText('Key saved', { exact: true }).waitFor();
}

/** Selects the first whole occurrence of `word` in the reader text, as a narrator's drag does (a Range, then a mouseup the reader hears). */
export async function selectReaderWord(page: Page, word: string): Promise<void> {
  await page.waitForFunction(() => [...document.querySelectorAll('p[data-pid]')].some((node) => (node.textContent?.length ?? 0) >= 20));
  const selected = await page.evaluate((target) => {
    const whole = new RegExp(`\\b${target}\\b`);
    for (const paragraph of document.querySelectorAll('p[data-pid]')) {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const candidate = walker.currentNode as Text;
        const match = whole.exec(candidate.textContent ?? '');
        if (!match) continue;
        const range = document.createRange();
        range.setStart(candidate, match.index);
        range.setEnd(candidate, match.index + target.length);
        // A real selection is always on screen already (a narrator can only drag-select what they can see); this programmatic one is
        // not, so it scrolls the words into view first, or the selection toolbar (`fixed`, placed from the selection's own rect)
        // would draw off-screen.
        // The reader holds the position of its first draw until the narrator scrolls (a wheel, a key or a press), and puts it back after any
        // programmatic scroll, so the wheel event says the narrator scrolled; then the words themselves are centred, not the paragraph (a
        // narrow reader column makes a paragraph taller than the window, and its middle is not where the words are).
        let scroller: HTMLElement | null = paragraph.parentElement;
        while (scroller && !(/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller.scrollHeight > scroller.clientHeight))
          scroller = scroller.parentElement;
        scroller?.dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
        paragraph.scrollIntoView({ block: 'center', behavior: 'instant' });
        const at = range.getBoundingClientRect();
        if (scroller)
          scroller.scrollTo({
            top: scroller.scrollTop + at.top + at.height / 2 - (scroller.getBoundingClientRect().top + scroller.clientHeight / 2),
            behavior: 'instant',
          });
        // The reader names the chapter whose heading is at or above 70 px under its top, and the rail follows it. Centring can leave the
        // word's own chapter heading lower than that (a wide column puts a paragraph close under its heading), and the rail would then
        // list the chapter before it. Bring the heading to the top, as a jump to the chapter does, when the word stays on screen under it.
        const bound = scroller && paragraph.closest<HTMLElement>('[data-para]')?.dataset.ch;
        const heading = bound ? scroller?.querySelector<HTMLElement>(`[data-bound][data-ch="${bound}"]`) : null;
        if (scroller && heading && heading.offsetTop - scroller.scrollTop > 70) {
          const target = Math.max(0, heading.offsetTop - 8);
          const wordTop = range.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (target - scroller.scrollTop);
          if (wordTop >= 64) scroller.scrollTo({ top: target, behavior: 'instant' });
        }
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        paragraph.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        return true;
      }
    }
    return false;
  }, word);
  if (!selected) throw new Error(`no "${word}" in the reader text - did the demo manuscript change?`);
}

/** Links a chapter to its first available track from the engine panel's Chapter links table (the same real-UI path
 * 'chapter-link-confirmed' above uses), then follows its "Open in Proof" menu item to `/proof/:chapterId` and waits for the chapter
 * view to render: only Chapter 1 starts linked by default in the mock. */
export async function openLinkedProofChapter(page: Page, chapterTitle: string): Promise<void> {
  await openEnginePanel(page);
  const table = page.getByRole('table', { name: 'Chapter links' });
  await table.scrollIntoViewIfNeeded();
  // An anchored-name cell match, not `hasText` (a substring): "Chapter 1" is also a substring of "Chapter 10"-"Chapter 12".
  // The cell's full name may carry the chapter's subtitle after " — " or ": ", so
  // the match allows that suffix rather than requiring an exact "Chapter 1".
  const row = table.locator('tbody tr').filter({ has: page.getByRole('cell', { name: new RegExp(`^${chapterTitle}(: | — |$)`) }) });
  // Chapter 1 boots linked (an unset ?mockChapterLink is `confirmed`), so it has no track to choose; any other chapter is linked here.
  await row
    .getByRole('combobox')
    .or(row.getByRole('button', { name: 'Change' }))
    .first()
    .waitFor();
  if (await row.getByRole('combobox').count()) {
    // Option 0 is the "Choose a track" placeholder; option 1 is the first track.
    await row.getByRole('combobox').selectOption({ index: 1 });
    await row.getByRole('button', { name: /^Use this (track|folder) for/ }).click();
    await row.getByRole('button', { name: 'Change' }).waitFor();
  }
  // Open in Proof is in the row's More actions menu.
  await row.getByRole('button', { name: /^More actions for / }).click();
  await page.getByRole('menuitem', { name: 'Open in Proof' }).click();
  await page.getByRole('heading', { level: 1, name: new RegExp(`^Proof · ${chapterTitle}(: | — |$)`) }).waitFor();
}

// Some states have no known/safe driver yet (e.g. forcing
// the manuscript-not-found banner without a mock-data override seam). Those
// are left out here on purpose - the catalog entry is simply skipped.

/**
 * Opens `path` (a link to a chapter the list lacks) on an app whose chapter list answers once and then never (?mockChapters=reread-hangs), so
 * the address gate stays on "Checking this link…". The address is opened in place, as the Proof chapter's loading driver does, because
 * `goToPage` waits for content that never arrives.
 */
export async function openCheckingLink(page: Page, path: string): Promise<void> {
  await page.goto('/?mockChapters=reread-hangs');
  await settlePage(page);
  await page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
  await page.getByRole('group', { name: 'Checking this link' }).waitFor();
}

// The built-in recorder listens before it records (the Booth starts listening first and a take never begins without it), so a take needs a microphone
// chosen in Record options, as a narrator does it: the first one the mock lists. In REAPER the DAW chooses it, so this is for the built-in recorder only.
export async function chooseMicrophone(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Record options' }).click();
  const menu = page.getByRole('dialog', { name: 'Record options' });
  await menu.getByRole('combobox', { name: 'Microphone' }).selectOption({ index: 1 });
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
}

/**
 * A page with the DAW not connected, after its not-connected dialog opened by itself (once the connect grace has passed) and was closed with its X:
 * what stays is the quiet mark in the page's header (#2823). `ready` waits for the page's own content, which the dialog hides from the accessibility tree.
 */
export async function closeDawDialogOnArrival(page: Page, name: AppPage): Promise<void> {
  await page.goto('/?mockDaw=Audacity');
  await settlePage(page);
  await clickNav(page, name);
  const dialog = page.getByRole('dialog', { name: /is not connected/ });
  await dialog.waitFor({ timeout: 20_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await dialog.waitFor({ state: 'detached' });
  await page.getByRole('heading', { level: 1, name: PAGE_HEADING[name], exact: true }).waitFor();
  await page
    .locator('[data-toast-region]')
    .getByText(/not connected/)
    .first()
    .waitFor();
}
