import type { Page } from '@playwright/test';
import type { NarrationApi } from '../../src/types';
import { goToPage, openAdvanced, openEditingCheck, openSettings, showSettingsRow } from './drivers/shared';

// The states error-shift.spec.ts measures: one page, drawn once with the host answering and once with the named host calls failing, and the
// elements outside the error's own slot must not move between the two (docs/design/design-system.md#errors, issue #4045).
//
// A registry beside tests/visual/catalog/, not a part of it: the catalog holds one picture per page state, and an entry here is a pair, the
// same page with the host answering and failing, compared box by box. A #4045 pull request that fixes a page adds its fixed states here, and
// adds the error's own picture to the catalog as any new state does. Every fix that keeps an error in a reserved slot (fix shape S in
// docs/research/2026-11-inline-error-audit.md) registers its pair here, with `slot` naming the slot: the guard in guards/inlineErrors.ts
// trusts a `min-h-` class, and only this spec sees whether the message fits in it.
//
// Builds new because: the existing query switches (`?mockSettings=save-fails`, `?mockProfileRead=fails`) and the catalog's failing-state
// drivers (catalog/settings.ts 'save-failed', catalog/master.ts 'profile-load-failed') fail a call from page load and draw one picture. This
// registry also fails a call only after the page has opened (a Pickups or Schedule read again), and compares two drawings. Where a state here
// is one the catalog already draws (a refused save, the profile read), it fails through the same switch (`failQuery`), on the same pane and
// row, and adds only the second drawing.
//
// What the spec does not measure: every `[role="status"]` and `[role="alert"]` subtree is left out, as the message itself may change, so a
// status role on a large container hides all the boxes in it. Give the role to the line that changes, not to the panel around it.
//
// A state that shifts today carries `expectShift`, the pull request of #4045 that fixes it and a neighbour that moves: the spec expects that
// neighbour to move, so the fix fails the spec until that pull request deletes the field.

/** One page's ok and failing pair. */
export interface ErrorState {
  /** `<page> / <state>`, as the catalog names a page (tests/visual/catalog/). */
  name: string;
  /** The mock api methods that reject while the host is failing, with the message they reject with. Not with `failQuery`. */
  failing?: Partial<Record<keyof NarrationApi, string>>;
  /**
   * An existing mock switch that fails the call from page load (`?mockSettings=save-fails`), which the failing drawing loads the page with
   * instead of `failing`: a state the catalog already draws fails the same way here.
   */
  failQuery?: string;
  /** `start`: they fail from the page's first call. `after-open`: they answer until `open` has run, then fail (only with `failing`). */
  failFrom: 'start' | 'after-open';
  /** Reaches the page in its ok state. */
  open: (page: Page) => Promise<void>;
  /** What makes the failing call happen after `open` (a save, a read again), run in both states; none when opening is enough. */
  provoke?: (page: Page) => Promise<void>;
  /**
   * Runs `provoke` in the failing drawing alone, so the page after a refused action is compared with the page before it: an action the host
   * takes changes the page (a value, a badge), which would be read as the error's doing.
   */
  provokeOnlyFailing?: boolean;
  /**
   * Waits for the state to be drawn: in the failing run, for the error to show; in the run that answers, for what the answer draws. For an
   * `after-open` state the spec has already waited for every failing method's call to settle.
   */
  ready: (page: Page, failing: boolean) => Promise<void>;
  /** The window widths to compare at, when not the spec's own. */
  widths?: number[];
  /** The error's own slot: it and what is in it may change. Elements with role status or alert, toasts and fixed layers are never measured. */
  slot?: string;
  /** While set, the spec expects `neighbour`, an element outside the error, to move by at least a pixel; `pr` is the #4045 pull request that stops it. */
  expectShift?: { pr: string; neighbour: string };
}

const WORKER_PLAN_FAILURE = 'The speech model could not be measured on this computer.';
const READ_FAILURE = 'The project did not answer.';

export const ERROR_STATES: ErrorState[] = [
  {
    // WorkerPlanNote keeps a slot four lines tall (frontend-primitives rule 7's fixed slot): the plan the mock answers takes four at 1440 and 1100.
    name: 'settings / worker plan cannot be worked out',
    failing: { coverageWorkerPlan: WORKER_PLAN_FAILURE },
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'Speech to text');
      await openAdvanced(page);
      await showSettingsRow(page, 'stt.workers');
    },
    ready: async (page, failing) => {
      const note = page.locator('[data-row="stt.workers"] [data-live="workerPlan"]');
      await (failing ? note.filter({ hasText: WORKER_PLAN_FAILURE }) : note.filter({ hasNotText: 'Working out' })).waitFor();
    },
    slot: '[data-live="workerPlan"]',
  },
  {
    // A delivery profile that cannot be read is a toast with Retry; the page keeps its frame and judges against the neutral profile.
    // The catalog's master 'profile-load-failed' (drivers/master.ts) fails it with the same switch.
    name: 'master / the delivery profile cannot be read',
    failQuery: '?mockProfileRead=fails',
    failFrom: 'start',
    open: async (page) => {
      await goToPage(page, 'Master & QC');
    },
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/delivery profiles? could not be read/)
          .waitFor();
    },
    // The button that stays once the message has gone (#3850): it comes first in its row, so no other button moves.
    slot: 'span:has(> button[aria-label="Read again what could not be read"])',
  },
  {
    // Story Bible names that cannot be read are a toast with Retry; the text is read without them, so it and the side panel's lists are the slot, with the
    // tools group whose box grows to its left for the Retry that stays (#4879). That its buttons keep their places, and what 960 px does, is in toasts-follow-narrator.spec.ts.
    name: 'booth / the names cannot be read',
    failing: { guideEntities: READ_FAILURE },
    failFrom: 'start',
    open: async (page) => {
      await goToPage(page, 'Booth');
    },
    ready: async (page, failing) => {
      await page.locator('[data-booth-text] [data-word]').first().waitFor();
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The Story Bible could not be read/)
          .waitFor();
      else await page.locator('[data-speaker-chip]').first().waitFor({ state: 'attached' });
    },
    slot: '[data-booth-text] > *, #booth-side > *, [data-booth-tools]',
  },
  {
    // The board draws without the chapters' track links: a toast says so, and the Retry that stays is in the card's title (#3850).
    name: 'production / the chapters’ track links cannot be read',
    failing: { chapterTrackMapList: READ_FAILURE },
    failFrom: 'start',
    open: async (page) => {
      await page.getByRole('table', { name: 'Chapter pipeline' }).waitFor();
    },
    ready: async (page, failing) => {
      if (failing) await page.getByRole('button', { name: 'Read again what could not be read' }).waitFor();
    },
    // The card's title row: its title's box gives way to the button. A row that grew would move the table under it, which is measured.
    slot: 'section:has([data-pipeline]) > div:first-child',
  },
  {
    // The entries draw without the names of the suggestions' sources: a toast says so, and one Retry stays before Filter and Sort (#3850).
    name: 'story bible / the suggestions’ sources cannot be read',
    failing: { extractionSources: READ_FAILURE },
    failFrom: 'start',
    open: async (page) => {
      await page.goto('/story-bible');
      await page.getByRole('table', { name: 'Story Bible entries' }).waitFor();
    },
    ready: async (page, failing) => {
      if (failing) await page.getByRole('button', { name: 'Read again what could not be read' }).waitFor();
    },
    // The search row: the search box gives way to the button, and Filter and Sort stay (toasts-follow-narrator.spec.ts).
    slot: 'section[aria-label="Entries"] div:has(> span > button[aria-label="Filter"])',
  },
  {
    // A refused save is a toast: the row draws no line and the page no card, so the page is as it was before the press. The same switch, pane and row
    // as the catalog's settings 'save-failed' (drivers/settings.ts).
    name: 'settings / a save is refused',
    failQuery: '?mockSettings=save-fails',
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'App & updates');
      await showSettingsRow(page, 'app.notify');
    },
    provoke: async (page) => {
      await page.getByRole('switch', { name: /Tell me when a long task finishes/ }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The settings file is read-only\./)
          .waitFor();
      else await page.locator('[data-row="app.notify"]').waitFor();
    },
  },
  {
    // A key the host does not save is a toast: no line under the box or the row.
    name: 'settings / the dictionary key is not saved',
    failing: { pronunciationOnlineKeySet: 'The key could not be written.' },
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'Voice & pronunciation');
      await openAdvanced(page);
      await showSettingsRow(page, 'voice.mwKey');
      await page.getByLabel('Merriam-Webster key', { exact: true }).fill('0b5c1a3e-7d2f-4e6a-9c8b-2f1e0d9c8b7a');
    },
    provoke: async (page) => {
      await page.getByRole('button', { name: 'Save key' }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The key was not saved/)
          .waitFor();
    },
  },
  {
    // A retail sample the host does not save is a toast: the buttons stay where they were.
    name: 'settings / the retail sample is not saved',
    failing: { saveCreditsRetailSample: 'The sample could not be written.' },
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'Project');
      await showSettingsRow(page, 'project.credits');
      await page.getByRole('button', { name: 'Edit credits…' }).click();
      await page.getByRole('combobox', { name: 'Sample starts in' }).waitFor();
      await page.getByRole('button', { name: 'Save sample' }).scrollIntoViewIfNeeded();
    },
    provoke: async (page) => {
      await page.getByRole('button', { name: 'Save sample' }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The sample could not be written/)
          .waitFor();
    },
  },
  {
    // A refused "Record with" is a toast: the radios and the connection card stay where they were.
    name: 'settings / the recording choice is refused',
    failing: { dawChoose: 'The project file is read-only.' },
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'Recording & DAW');
      await page.getByRole('radio', { name: /^Audacity/ }).waitFor();
    },
    provoke: async (page) => {
      await page.getByRole('radio', { name: /^Audacity/ }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The project file is read-only/)
          .waitFor();
    },
  },
  {
    // What a connection test finds is a toast: the card and its buttons stay under the pointer, so a second press is the same press.
    name: 'settings / a connection test answers',
    widths: [1100, 360],
    failing: {},
    failFrom: 'start',
    open: async (page) => {
      await openSettings(page, 'Recording & DAW');
      await page.getByRole('button', { name: 'Test connection' }).scrollIntoViewIfNeeded();
    },
    provoke: async (page) => {
      await page.getByRole('button', { name: 'Test connection' }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/^Connected\. Answered in/)
          .waitFor();
    },
  },
  {
    // A read again that fails keeps the list and puts a strip above it (audit: PickupsTable:352).
    name: 'pickups / the list cannot be read again',
    failing: { pickupsList: READ_FAILURE },
    failFrom: 'after-open',
    open: async (page) => {
      await goToPage(page, 'Pickups');
      await page.getByRole('table').first().waitFor();
    },
    provoke: async (page) => {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    },
    ready: async (page, failing) => {
      if (failing) await page.getByText('Can’t tell if this list is current.').waitFor();
    },
    expectShift: { pr: 'PR 7', neighbour: 'table' },
  },
  {
    // The minute's read again that fails puts a strip above the heading (audit: SchedulePage:234).
    name: 'schedule / the schedule cannot be read again',
    failing: { productionPlan: READ_FAILURE },
    failFrom: 'after-open',
    open: async (page) => {
      await goToPage(page, 'Schedule');
    },
    provoke: async (page) => {
      await page.clock.fastForward(61_000);
    },
    ready: async (page, failing) => {
      if (failing) await page.getByText(/Couldn't read the schedule again/).waitFor();
    },
    expectShift: { pr: 'PR 8', neighbour: 'h1' },
  },
  {
    // The DAW input listening failing to start is a toast and the Record options dot: the footer draws no sentence, so the text stays put.
    name: 'booth / no microphone to follow the voice',
    failQuery: '?mockNoDevices=1',
    failFrom: 'start',
    widths: [1440, 960, 360],
    open: async (page) => {
      await goToPage(page, 'Booth');
    },
    ready: async (page, failing) => {
      if (failing) await page.locator('#blisten-why').filter({ hasText: 'No microphone found' }).waitFor({ state: 'attached' });
    },
    // The dot is the lasting mark, over the side button; the level bar with no microphone to draw is the meter's own state.
    slot: '#blevels > span, div:has(> [role="group"][aria-label="Input"])',
  },
  {
    // The DAW going quiet is a message with Check again, and from 1024 px a sentence in the controls' own row: no row is added at any width.
    name: 'booth / the DAW has gone quiet',
    failing: { dawCapabilities: 'The audio engine did not answer.' },
    failFrom: 'after-open',
    widths: [1440, 960, 360],
    open: async (page) => {
      await goToPage(page, 'Booth');
      await page.getByRole('button', { name: 'Record', exact: true }).waitFor();
    },
    provoke: async (page) => {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    },
    ready: async (page, failing) => {
      if (failing) await page.locator('#brec-why').filter({ hasText: 'is ready' }).waitFor({ state: 'attached' });
    },
    slot: '[data-record-why]',
  },
  {
    // A retry choice the host does not store is a toast: nothing is drawn beside the toggle.
    name: 'editing / a retry choice is refused',
    failing: { editingRetryModeSet: 'The record is read-only.' },
    failFrom: 'start',
    widths: [1440, 960, 380],
    open: async (page) => {
      await openCleanUp(page, 'Clean up');
    },
    provoke: async (page) => {
      await page.locator('[data-retry-bar] button[aria-pressed="false"]').first().click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The record is read-only\./)
          .waitFor();
      else await page.locator('[data-retry-bar]').first().waitFor();
    },
  },
  {
    // The DAW not listing its FX is a toast; the line in place of the table and Check again stay where they are.
    name: 'editing / a favourite is not saved',
    failing: { saveSettings: 'The settings file is read-only.' },
    failFrom: 'start',
    widths: [1440, 960, 380],
    open: async (page) => {
      await openCleanUp(page, 'Effects');
      await page
        .getByRole('button', { name: /^Favourite .*RfxChain$/ })
        .first()
        .scrollIntoViewIfNeeded();
    },
    provoke: async (page) => {
      await page
        .getByRole('button', { name: /^Favourite .*RfxChain$/ })
        .first()
        .click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/The settings file is read-only\./)
          .waitFor();
      else
        await page
          .getByRole('button', { name: /^Favourite .*RfxChain$/ })
          .first()
          .waitFor();
    },
  },
  {
    // The judgement and the Retry that takes its place share one slot (ux-reviewer on #4948).
    name: 'editing / the effect cap cannot be read',
    // The favourites are read by the same call, so both lines answer.
    slot: '[data-cap-slot], [data-fav-line], [data-unread-line]',
    failing: { settingsForScope: READ_FAILURE },
    failFrom: 'start',
    widths: [1440, 960, 380],
    open: async (page) => {
      await openCleanUp(page, 'Effects');
    },
    ready: async (page, failing) => {
      if (failing) await page.getByRole('button', { name: 'Read the cap again' }).waitFor();
      else await page.getByText('Within the cap').waitFor();
    },
  },
  {
    // An unread backups table takes the empty list's box, and its tab keeps its count's room, so the tabs and the settings below stay put.
    name: 'editing / the backups cannot be read',
    slot: '[data-backups-slot], [data-count-room]',
    failing: { dawBackups: READ_FAILURE },
    failFrom: 'start',
    widths: [1440, 960, 380],
    open: async (page) => {
      await page.goto('/?mockAudacityLink=answering');
      await openCleanUp(page, 'Backups');
    },
    ready: async (page, failing) => {
      await page.getByText(failing ? 'The backups could not be read.' : 'No backups yet.', { exact: true }).waitFor();
    },
  },
  {
    // A source choice the host does not save is a toast: the panel's results stay where they were.
    name: 'editing / the check’s source choice is refused',
    failing: { editingSetSourceChoice: 'The settings file is read-only.' },
    failFrom: 'start',
    widths: [1440, 960, 380],
    open: async (page) => {
      await openEditingCheck(page, '');
    },
    provoke: async (page) => {
      await page.getByRole('button', { name: 'Rendered file' }).click();
    },
    provokeOnlyFailing: true,
    ready: async (page, failing) => {
      if (failing)
        await page
          .locator('[data-toast-stack]')
          .getByText(/could not be saved/)
          .waitFor();
      else await page.getByRole('button', { name: 'Rendered file' }).waitFor();
    },
  },
];

/** Editing on a linked chapter with the drawer open on `tab`. */
async function openCleanUp(page: Page, tab: 'Clean up' | 'Effects' | 'Backups'): Promise<void> {
  const drawer = page.locator('#drawer');
  if (!(await drawer.isVisible())) {
    await goToPage(page, 'Editing');
    await page.locator('[data-tchip]').first().waitFor();
    await page.getByRole('button', { name: 'Clean up and effects' }).click();
    await drawer.waitFor();
  }
  await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
}
