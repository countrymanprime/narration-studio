// How to reach each `booth` state in STATE_CATALOG (see app.drivers.ts): the Booth page, reached through the nav as a narrator would.
// It opens on Chapter 1 (the mock's last chapter read) unless a state picks otherwise. The Companion rows open `/companion`.
import { expect, type Page } from '@playwright/test';
import { settlePage } from '../helpers/settle';
import { boothChapterReady, readFromStart, showChapterTop } from '../helpers/viewTop';
import { type Driver, chooseMicrophone, openCheckingLink, chooseTheme, clickNav, goToPage, openBooth, selectReaderWord, openWithoutManuscript } from './shared';
import { statuses } from '../helpers/toastQuery';

// Where the page clock stops once Record is pressed, so the timer reads 00:00 at every viewport.
const REC_START = new Date('2026-09-28T10:00:00Z').getTime();
// The seams boot a session already 30 words into the first paragraph: word 35 of the chapter, after the heading's five words
// ("Chapter 1", "Down the Rabbit-Hole", read aloud as the sidecar's script opens). Wait for the highlight to land there so the shot
// is never taken mid-walk.
const LISTENING_WORD = '[data-word="35"] [data-highlight="Cursor"]';

// The project's voice samples saved (api/voiceSamplesMock.ts).
const SAMPLES = '?mockVoiceSamples=bible';
// The manuscript whose chapter headings vary: a title alone, a long subtitle (api/mockHost/manuscript.ts).
const HEADINGS = '?mockManuscript=mixed';

/** Makes one read of the mock host fail from the page's first call; one more call, one more read. */
const failRead = (page: Page, read: string, reason: string) =>
  page.addInitScript(
    ({ read, reason }) => {
      const host = window as unknown as { __NARRATION_MOCK_OVERRIDES__?: Record<string, unknown> };
      host.__NARRATION_MOCK_OVERRIDES__ = { ...host.__NARRATION_MOCK_OVERRIDES__, [read]: () => Promise.reject(new Error(reason)) };
    },
    { read, reason },
  );

const record = (page: Page) => page.getByRole('button', { name: /^Record$/ });
// The DAW refuses the start with a sentence, as the mock's REAPER does with a locked track: a press ends with its refusal.
const REFUSAL = 'REAPER refused to start recording because the armed track is locked, so nothing was recorded. Unlock it and try again.';
async function refusedStart(page: Page): Promise<void> {
  await page.addInitScript((sentence) => {
    (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
      // Both starts: a press at a chosen place the Booth cannot place takes from the end (#5045).
      readAloudRecordStart: () => Promise.resolve({ ok: false, outcome: 'refused', message: sentence, refused: sentence }),
      readAloudRecordStartAtEnd: () => Promise.resolve({ ok: false, outcome: 'refused', message: sentence, refused: sentence }),
    };
  }, REFUSAL);
  await readyToRecord(page);
  await showChapterTop(page);
  await page.locator('[data-booth-text] [data-word]').nth(40).click();
  await page.keyboard.press('Space'); // marking only marks (#3319): Record starts the take, from the mark
  const toast = page.locator('[data-toast-region] [data-tone="error"]');
  await toast.waitFor();
  await record(page).and(page.locator(':not([aria-busy="true"])')).waitFor();
}

// A chapter with no linked track.
const UNLINKED = '?mockReaperState=no_link';

async function readyToRecord(page: Page, query = ''): Promise<void> {
  // Always a fresh load: a spec that calls a driver on a blank page has no app to navigate in until one is loaded.
  await openBooth(page, query || '?');
  await boothChapterReady(page);
  await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
}

async function backToTop(page: Page, query: string, said: string): Promise<void> {
  await readyToRecord(page, query);
  await page.keyboard.press('Home');
  await page.locator('[data-toast-text]', { hasText: said }).waitFor();
}

// Record pressed with the mock DAW's link turned slow under a Booth that is up, the page clock paused and run `ms` on.
async function slowStart(page: Page, profile: string, ms: number): Promise<void> {
  await readyToRecord(page);
  await page.clock.install({ time: REC_START });
  await page.clock.pauseAt(REC_START + 1_000);
  await page.evaluate((text) => window.__NARRATION_MOCK_DAW_LATENCY__?.(text), profile);
  await record(page).click();
  await page.clock.runFor(ms);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

// The Booth on the mixed manuscript at the chapter named, chosen in the chapter picker (the Booth reopens on the chapter it was left
// on, so a step from the first is not the same chapter at every viewport), ready to record, the reading on the title's first word.
async function openHeadings(page: Page, chapter: string | RegExp): Promise<void> {
  await openBooth(page, HEADINGS);
  await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  await page.getByRole('button', { name: /^Chapter: / }).click();
  await page.getByRole('menuitemradio', { name: chapter }).click();
  await page.locator('[data-heading="title"]', { hasText: typeof chapter === 'string' ? chapter : undefined }).waitFor();
  await page.locator('[data-heading="title"] [data-current]').waitFor();
}

// A take running on a paused clock; focus leaves Stop, so the page's own keys (Escape, R) reach the page as they do once the
// narrator reads on.
async function startTake(page: Page, query = ''): Promise<void> {
  await readyToRecord(page, query);
  if (query.includes('mockEngine=builtin')) await chooseMicrophone(page);
  await page.clock.install({ time: REC_START });
  await page.clock.pauseAt(REC_START + 1_000);
  await record(page).click();
  await page.getByRole('button', { name: /^Stop$/ }).waitFor();
  await page.getByText('REC', { exact: true }).waitFor();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

// The Booth recording with the built-in recorder, the microphone `name` chosen in Record options and the menu left open on the built-in meter,
// its level the mock recorder's steady −14.2 dB peak.
async function openBuiltinLevels(page: Page, query: string, name: string): Promise<void> {
  await readyToRecord(page, query);
  await page.getByRole('button', { name: 'Record options' }).click();
  const menu = page.getByRole('dialog', { name: 'Record options' });
  await menu.getByRole('combobox', { name: 'Microphone' }).selectOption({ label: name });
  await menu.getByRole('meter', { name: 'Input level' }).and(page.locator('[aria-valuenow="-25"]')).waitFor();
}

// The Companion has no rail item: the jump menu's Open Companion opens it (commands.catalog.ts `companion.open`).
async function openCompanion(page: Page, query = ''): Promise<void> {
  await page.goto(`/${query}`);
  await settlePage(page);
  await page.getByRole('heading', { level: 1, name: 'Production' }).waitFor();
  await page.keyboard.press('Control+KeyK');
  await page.getByRole('combobox', { name: 'Jump menu' }).fill('Open Companion');
  await page
    .getByRole('option', { name: /^Open Companion/ })
    .first()
    .click();
  await page.getByRole('heading', { level: 1, name: 'Companion' }).waitFor();
}

// The Booth's chapters read with a seam, opened through the rail: the page's content never arrives (`loading`), so `goToPage` is not used.
async function openBoothReading(page: Page, seam: 'loading' | 'fails'): Promise<void> {
  await page.goto(`/?mockChapters=${seam}`);
  await settlePage(page);
  await clickNav(page, 'Booth');
}

/** The Booth on a chapter whose linked track is gone: the mock cannot seed it, so the page's own read is overridden before it loads (#3368). */
async function openBoothTrackMissing(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> };
    w.__NARRATION_MOCK_OVERRIDES__ = {
      readAloudReaperState: async () => ({
        status: 'no_link',
        reason: 'track_missing',
        message: 'The track linked to "Chapter 1" is no longer in the REAPER project.',
        playing: false,
        recording: false,
      }),
    };
  });
  await openBooth(page, UNLINKED);
}

/** Moves the Booth's Text settings › Column width slider to one end and closes the popover. */
async function setBoothColumnWidth(page: Page, key: 'Home' | 'End'): Promise<void> {
  await page.getByRole('button', { name: 'Text settings' }).click();
  const width = page.getByRole('slider', { name: 'Column width' });
  await width.focus();
  await width.press(key);
  await page.keyboard.press('Escape');
  await page.getByRole('slider', { name: 'Column width' }).waitFor({ state: 'hidden' });
}

/** Record options opened and the pre-roll's "i" pressed from the keyboard. Nothing is scrolled here, so a spec sees what the app itself shows. */
export async function openPrerollNote(page: Page): Promise<void> {
  await readyToRecord(page, `?mockDawMeters=unarmed`);
  await page.getByRole('button', { name: 'Record options' }).click();
  const menu = page.getByRole('dialog', { name: 'Record options' });
  await menu.getByText('Pre-roll off · 2 measures (4.0 s)').waitFor();
  const info = menu.getByRole('button', { name: 'About REAPER’s pre-roll' });
  // Reached with the keyboard and pressed with Shift+Enter, as a narrator without a mouse would (plain Enter is the take key in the Booth, owner rule #4175).
  for (let i = 0; i < 40 && !(await info.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Enter');
  await menu.getByText(/Pre-roll: Toggle pre-roll on record/).waitFor();
}

export const boothDrivers: Record<string, Driver> = {
  'address-checking': async (page) => {
    await openCheckingLink(page, '/booth?chapter=gone');
  },
  loading: async (page) => {
    await openBoothReading(page, 'loading');
    await page.getByRole('group', { name: 'Loading the Booth' }).waitFor();
  },
  'companion-loading': async (page) => {
    await openCompanion(page, '?mockChapters=loading');
    await page.getByRole('group', { name: 'Loading the Companion' }).waitFor();
  },
  'load-failed': async (page) => {
    await openBoothReading(page, 'fails');
    await page.locator('p[role="alert"]', { hasText: 'The manuscript could not be read from this project.' }).waitFor();
    await page.getByRole('button', { name: 'Retry' }).waitFor();
    await page.getByRole('button', { name: 'Leave the Booth' }).waitFor();
    // A toast from another failed read (the page the app opened on) removes itself on a real timer and would race the screenshot: dismiss any.
    for (const dismiss of await page.getByRole('button', { name: 'Dismiss message' }).all()) await dismiss.click();
  },
  setup: (page) => readyToRecord(page),
  // Home takes the reading to the chapter's first word and chooses it; the notice says what Record does next (#5039).
  'back-to-top': (page) => backToTop(page, '', 'At the top. Record starts here, over the earlier audio.'),
  // The floating button, once the chapter's first paragraph has left the screen (#5048). The Booth opens where the recording ends, where the button
  // already shows (that is `setup`), so this goes to the top first, where it does not, and reads on until it comes.
  'back-to-top-button': async (page) => {
    await readyToRecord(page);
    const button = page.getByRole('button', { name: 'Back to top', exact: true });
    await page.keyboard.press('Home');
    await expect(button).toBeHidden();
    await expect(async () => {
      await page.keyboard.press('ArrowDown');
      await expect(button).toBeVisible({ timeout: 250 });
    }).toPass();
  },
  'back-to-top-builtin': (page) => backToTop(page, '?mockEngine=builtin', 'At the top. Record makes a new take; the old takes are kept.'),
  'refused-start': (page) => refusedStart(page),
  voices: async (page) => {
    await readyToRecord(page, '?mockVoiceFolders=1');
    await page.getByRole('button', { name: /^Voice:.*Narrator/ }).waitFor();
  },
  'voices-list': async (page) => {
    await readyToRecord(page, '?mockVoiceFolders=1');
    await page.getByRole('button', { name: /^Voice:.*Narrator/ }).click();
    await page
      .getByRole('listbox', { name: 'Voices of this chapter' })
      .getByRole('option', { name: /Extras/ })
      .waitFor();
  },
  'voices-who-is-in': async (page) => {
    await readyToRecord(page, '?mockVoiceFolders=1');
    await page.getByRole('button', { name: /^Voice:.*Narrator/ }).waitFor();
    await page.keyboard.press('Numpad7');
    await page.getByRole('dialog', { name: 'Who is in Num 7?' }).getByRole('textbox', { name: 'Track name' }).waitFor();
  },
  'voices-who-records': async (page) => {
    await readyToRecord(page, '?mockVoiceFolders=1');
    await page.getByRole('button', { name: /^Voice:.*Narrator/ }).click();
    const list = page.getByRole('listbox', { name: 'Voices of this chapter' });
    await list.getByRole('option', { name: /Alice/ }).click();
    await page
      .getByRole('dialog', { name: /^Who records / })
      .getByRole('textbox', { name: 'Track name' })
      .waitFor();
  },
  'voices-none-yet': async (page) => {
    await readyToRecord(page, '?mockVoiceFolders=empty');
    await page.getByRole('button', { name: /No voice tracks/ }).click();
    await page.getByRole('button', { name: /^Create tracks$/ }).waitFor();
  },
  // The mixed manuscript's second chapter has a title and no subtitle, its third a subtitle long enough to wrap (applyMixedManuscriptMock).
  'heading-title-only': async (page) => {
    await openHeadings(page, 'A Message from the Author');
  },
  'heading-long-subtitle': async (page) => {
    await openHeadings(page, /Or, How the Understudy/);
    await page.locator('[data-heading="subtitle"]', { hasText: 'Or, How the Understudy' }).waitFor();
  },
  'daw-not-linked': async (page) => {
    await openBooth(page, '?mockDawChoice=found');
    // Record has no switch now, so the setup dialog opens by itself on a REAPER that is not connected: close it to reach the chip.
    await page.getByRole('dialog', { name: 'REAPER is not connected' }).getByRole('button', { name: 'Close' }).click();
    const chip = page.getByRole('button', { name: 'Recording setup: REAPER, not linked' });
    await chip.hover();
    await page
      .getByRole('tooltip')
      .getByText(/REAPER not linked/)
      .waitFor();
  },
  'daw-not-running': async (page) => {
    await openBooth(page, '?mockDawChoice=not-running');
    const chip = page.getByRole('button', { name: 'Recording setup: REAPER, not running' });
    await chip.hover();
    await page
      .getByRole('tooltip')
      .getByText(/not running/)
      .waitFor();
  },
  // A chapter with no track: the link dialog opens by itself, with the project's tracks to choose from and the offer to create one.
  'record-unlinked': async (page) => {
    await openBooth(page, UNLINKED);
    const dialog = page.getByRole('dialog', { name: /is not linked to a track$/ });
    await dialog.getByRole('combobox', { name: /^Track for / }).waitFor();
    await dialog.getByRole('button', { name: 'Create a new track' }).waitFor();
  },
  // A Voice folders project: the dialog says folder and lists what the new folder is made with, the Narrator as a fact and Extras ticked (#3748).
  'record-unlinked-folders': async (page) => {
    // The mock project assigns no voice but Extras, so the host's answer is set to the cast a real project has: three voices, one left out last time.
    await page.addInitScript(() => {
      (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
        chapterCreateOptions: async () => ({
          folders: true,
          narrator: 'Narrator',
          voices: [
            { name: 'White Rabbit', checked: true },
            { name: 'Alice', checked: true },
            { name: 'Cheshire Cat', checked: false },
          ],
          extras: { name: 'Extras', checked: true },
        }),
      };
    });
    await openBooth(page, `${UNLINKED}&mockVoiceFolders=1`);
    const dialog = page.getByRole('dialog', { name: /is not linked to a folder$/ });
    await dialog.getByRole('button', { name: 'Create a new folder' }).waitFor();
    await dialog.getByRole('group', { name: 'Tracks in the new folder' }).waitFor();
  },
  // Closed with its X: the chip on the top bar and the footer's sentence say what Record waits for; a press of Record reopens the dialog.
  'record-unlinked-closed': async (page) => {
    await openBooth(page, UNLINKED);
    const dialog = page.getByRole('dialog', { name: /is not linked to a track$/ });
    await dialog.getByRole('button', { name: 'Create a new track' }).waitFor();
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('#brec-link').getByRole('button', { name: 'Not linked to a track. Show details' }).waitFor();
    await page
      .locator('#brec-why')
      .getByText(/has no track to record on/)
      .waitFor();
  },
  // The DAW cannot add a track from the app: Create is off and its reason is on its tooltip, not a line in the dialog (#3365).
  'record-unlinked-create-off': async (page) => {
    await openBooth(page, `${UNLINKED}&mockDawCreate=off`);
    const dialog = page.getByRole('dialog', { name: /is not linked to a track$/ });
    const create = dialog.getByRole('button', { name: 'Create a new track' });
    await create.waitFor();
    await create.hover();
    await page
      .getByRole('tooltip')
      .getByText(/cannot add a track from this app/)
      .waitFor();
  },
  // The host refuses the link: an error toast over the open dialog, which stays for a retry (#3365).
  'record-unlinked-link-refused': async (page) => {
    await page.addInitScript(() => {
      (window as unknown as { __NARRATION_MOCK_OVERRIDES__: Record<string, unknown> }).__NARRATION_MOCK_OVERRIDES__ = {
        chapterTrackSet: () => Promise.reject(new Error('That chapter is not in the manuscript.')),
      };
    });
    await openBooth(page, UNLINKED);
    const dialog = page.getByRole('dialog', { name: /is not linked to a track$/ });
    await dialog.getByRole('combobox', { name: /^Track for / }).waitFor();
    await dialog.getByRole('button', { name: 'Link track' }).click();
    await page.locator('[data-toast-stack]').getByText('The link could not be made: That chapter is not in the manuscript.').waitFor();
  },
  // The chapter's linked track was deleted in the DAW: the host answers track_missing and the dialog says the track is not in the project.
  'record-track-missing': async (page) => {
    await openBoothTrackMissing(page);
    const dialog = page.getByRole('dialog', { name: /track is not in the project$/ });
    await dialog.getByRole('button', { name: 'Create a new track' }).waitFor();
  },
  'record-track-missing-closed': async (page) => {
    await openBoothTrackMissing(page);
    const dialog = page.getByRole('dialog', { name: /track is not in the project$/ });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('#brec-link').getByRole('button', { name: 'Track missing. Show details' }).waitFor();
  },
  // Create a new track: REAPER adds one named after the chapter and it is linked; the message says so and Record is ready.
  'record-unlinked-created': async (page) => {
    await openBooth(page, UNLINKED);
    const dialog = page.getByRole('dialog', { name: /is not linked to a track$/ });
    await dialog.getByRole('button', { name: 'Create a new track' }).click();
    await dialog.waitFor({ state: 'detached' });
    await statuses(page)
      .getByText(/created in REAPER and linked/)
      .first()
      .waitFor();
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  'record-connect': async (page) => {
    await openBooth(page, '?mockDawConnected=0');
    // The bridge is down and the project is not linked: the dialog opens by itself, with the launcher steps and Open in REAPER (off until a file is linked).
    await page.getByRole('dialog', { name: /is not connected/ }).waitFor();
    await page.getByRole('button', { name: 'Open in REAPER and connect' }).waitFor();
  },
  // The linked project while the host starts REAPER (#3668): a toast says so and the dialog does not open, however long after the app opened.
  'record-starting': async (page) => {
    await openBooth(page, '?mockDawConnected=0&mockDawChoice=starting');
    await page
      .locator('[data-toast-region]')
      .getByText(/Starting REAPER/)
      .first()
      .waitFor();
    await page.waitForTimeout(600);
    if ((await page.getByRole('dialog', { name: /is not connected/ }).count()) > 0)
      throw new Error('the not-connected dialog opened while the host is starting REAPER');
  },
  // The same with the dialog closed by its X: the toast says it again, with Show details, which reopens it; nothing is drawn above the footer.
  'record-connect-closed': async (page) => {
    await openBooth(page, '?mockDawConnected=0');
    const dialog = page.getByRole('dialog', { name: /is not connected/ });
    await dialog.getByRole('button', { name: 'Close' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.locator('[data-toast-region]').getByRole('button', { name: 'Show details' }).waitFor();
  },
  'record-turned-away': async (page) => {
    await openBooth(page, '?mockDaw=busy');
    const connect = page.getByRole('dialog', { name: /is not connected/ });
    // The dialog links the project file itself (#2823); once linked, the same dialog offers the start.
    await connect.getByRole('button', { name: 'Link project file…' }).click();
    await connect.getByRole('button', { name: 'Open in REAPER and connect' }).click();
    await connect.getByRole('alert').waitFor();
    // The app waits ten seconds for the bridge with the button busy (dimmed); the state is the settled dialog, with the button offered again.
    await connect.locator('button:not([aria-busy])', { hasText: 'Open in REAPER and connect' }).waitFor({ timeout: 20_000 });
  },
  'record-other-project': async (page) => {
    await openBooth(page, '?mockDaw=different');
    const connect = page.getByRole('dialog', { name: /is not connected/ });
    // The dialog links the project file itself (#2823); the mock's link takes the project REAPER has open, so REAPER opens the other one after it.
    await connect.getByRole('button', { name: 'Link project file…' }).click();
    await connect.getByRole('button', { name: 'Open in REAPER and connect' }).click();
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.openProject('other'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    // It opens by itself: a take would land in the wrong project.
    const other = page.getByRole('dialog', { name: 'REAPER has a different project open' });
    await other.waitFor({ timeout: 15_000 });
    await other.getByText(/Last checked \d+ s ago/).waitFor();
  },
  // The app's own recorder: the chip names it, Record needs no track, and what stops a take is said in its own words.
  'builtin-setup': async (page) => {
    await openBooth(page, '?mockEngine=builtin');
    await page
      .getByRole('button', { name: /^Recording setup: / })
      .filter({ hasText: /Built-in/ })
      .waitFor();
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  'builtin-recording': (page) => startTake(page, '?mockEngine=builtin'),
  'builtin-take-ended': async (page) => {
    await startTake(page, '?mockEngine=builtin&mockRecorder=failed');
    // The Booth hears the take on the mock DAW's next heartbeat; a stop heard before that is not the take's end.
    await page.clock.runFor(1_000);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.stopInDaw());
    // The mock DAW pushes the stopped transport on its next heartbeat, which the paused page clock holds back.
    await page.clock.runFor(1_000);
    await page
      .getByText(/kept in the project's Recordings folder/)
      .first()
      .waitFor();
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  recording: (page) => startTake(page),
  // A take started in REAPER itself with this chapter's track the one armed: the Booth follows it, and Stop says where to stop it.
  'recording-in-daw': async (page) => {
    await readyToRecord(page);
    await page.clock.install({ time: REC_START });
    await page.clock.pauseAt(REC_START + 1_000);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW__?.startInDaw());
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await page.getByText('REC · REAPER', { exact: true }).waitFor();
    await page.getByRole('button', { name: /^Stop$/ }).click();
    await page.locator('[data-toast-stack]').getByText('REAPER started this take, so stop it in REAPER.').waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  // Stopped through Stop once the start guard has passed: the take is in the history, and the message offers its Undo.
  'take-saved': async (page) => {
    await startTake(page);
    await page.clock.runFor(1_500);
    await page.getByRole('button', { name: /^Stop$/ }).click();
    await record(page).waitFor();
    await page.getByText('Take saved', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Undo' }).waitFor();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  'start-waiting': async (page) => {
    await slowStart(page, '10s', 4_000);
    await page.getByText('Waiting for REAPER to start the take.').first().waitFor();
  },
  'start-called-off': async (page) => {
    await slowStart(page, '10s', 4_000);
    await page.keyboard.press('Space');
    await page
      .getByText(/^Take called off\./)
      .first()
      .waitFor();
  },
  'start-unconfirmed': async (page) => {
    // The arm goes through on a 5 s link; the start command meets a link slower than the host waits.
    await slowStart(page, '5s', 3_000);
    await page.evaluate(() => window.__NARRATION_MOCK_DAW_LATENCY__?.('30s'));
    await page.clock.runFor(27_000);
    await page
      .getByText(/cannot tell whether REAPER started the take/)
      .first()
      .waitFor();
  },
  'leave-dialog': async (page) => {
    await startTake(page);
    await page.keyboard.press('Escape');
    const question = page.getByRole('alertdialog', { name: 'Stop recording?' });
    await question.waitFor();
    // The way to stay is named as the mock names it, not "Cancel".
    await question.getByRole('button', { name: 'Keep recording' }).waitFor();
  },
  'roll-confirm': async (page) => {
    await startTake(page, '?mockRollReplaces=1');
    await page.keyboard.press('r');
    await page.getByRole('alertdialog', { name: /^Roll again from ¶ \d+\?$/ }).waitFor();
  },
  // The replay moves the reading position (a narrator's pace, 150 words a minute); the clock is run on thirty seconds and held so every viewport shows the same place.
  following: async (page) => {
    await readyToRecord(page);
    await page.clock.install({ time: REC_START });
    await page.clock.pauseAt(REC_START + 1_000);
    await record(page).click();
    await page.getByRole('button', { name: /^Stop$/ }).waitFor();
    await page.clock.runFor(30_000);
    await page.getByText(/^¶ (1[4-9]|2[0-4]) of 24/).waitFor();
    if (await page.locator('#blisten-why').count()) throw new Error('the footer says the text cannot follow during a take that follows');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  // A cold read follows the replayed reading with the ghost while the real cursor and the progress line stay on ¶ 1; nothing records.
  'cold-read': async (page) => {
    await readyToRecord(page);
    await page.clock.install({ time: REC_START });
    await page.clock.pauseAt(REC_START + 1_000);
    // Option B: the side menu picks what the main button does, then the main button starts the cold read.
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.getByRole('radio', { name: 'Cold read' }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cold read' }).click();
    await page.getByText('Mic on · cold read', { exact: true }).waitFor();
    await page.clock.runFor(30_000);
    await page.locator('[data-paragraph]:not(:first-child) [data-ghost]').waitFor();
    await page.getByText(/^¶ 14 of 24/).waitFor();
    if (await page.getByText('REC', { exact: true }).count()) throw new Error('a cold read shows REC: it records nothing');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  'voice-samples-picker': async (page) => {
    await readyToRecord(page, SAMPLES);
    await showChapterTop(page);
    await page.locator('[data-speaker-chip]').first().click();
    await page.getByRole('combobox', { name: 'Search speakers' }).waitFor();
    await page
      .getByRole('listbox', { name: 'Speakers' })
      .getByText(/\d samples?$/)
      .first()
      .waitFor();
  },
  'voice-samples-panel': async (page) => {
    await readyToRecord(page, SAMPLES);
    await openSidePanel(page);
    const panel = page.getByRole('complementary', { name: 'Side panel' });
    await panel
      .getByRole('button', { name: /\d samples?$/ })
      .first()
      .click();
    await panel.getByRole('list', { name: /^Voice samples of / }).waitFor();
  },
  'voice-samples-recording': async (page) => {
    await startTake(page, SAMPLES);
    await openSidePanel(page);
    const panel = page.getByRole('complementary', { name: 'Side panel' });
    const control = panel.getByRole('button', { name: /^Play primary voice sample for / }).first();
    await control.waitFor();
    if ((await control.getAttribute('aria-disabled')) !== 'true') throw new Error('a voice sample can be played while a take records');
  },
  'listening-no-mic': async (page) => {
    await openBooth(page, `?mockNoDevices=1`);
    await page.locator('#blisten-why', { hasText: 'The text cannot follow your voice: No microphone found.' }).waitFor();
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  'model-required': async (page) => {
    // No resume line here: finding where the recording ends needs the same missing model.
    await openBooth(page, `?mockAssets=missing`);
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
    await page.clock.install({ time: REC_START });
    await page.clock.pauseAt(REC_START + 1_000);
    await record(page).click();
    // The mock host answers after its own short delays: run them, then hold the clock so the timer behind the question stays put.
    await page.clock.runFor(2_000);
    await page.getByRole('alertdialog', { name: /^Download the (live|transcription) model\?$/ }).waitFor();
  },
  'recorded-partly': async (page) => {
    // A reload for the next width reopens the chapter left at the last one (the kept place).
    await openBooth(page, '?');
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
    const picker = page.getByRole('button', { name: /Change chapter/ });
    if (!(await picker.getAttribute('aria-label'))?.includes('Chapter 4')) {
      await picker.click();
      await page.getByRole('menuitemradio').filter({ hasText: '65%' }).first().click();
    }
    await page.getByRole('group', { name: /^Recorded through “.*” \(65%\)$/ }).waitFor();
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  'levels-menu': async (page) => {
    await readyToRecord(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByText('Same as REAPER').waitFor();
    // The microphone the DAW records from is named (the mock's first listed microphone), not left blank, with REAPER's device and channel.
    await menu.getByText('Microphone Array (Realtek(R) Audio)', { exact: true }).waitFor();
    await menu.getByText('REAPER records from Microphone Array (Realtek(R) Audio) · Input 1.').waitFor();
    // REAPER's meters, and the monitor slider, show whenever REAPER is linked and answering (#2251).
    await menu.getByText('Heard on “Chapter 1 Narration” in REAPER.').waitFor();
  },
  // The built-in recorder's own level (#2732) as the menu's one Input meter: started on the chosen microphone when Levels opens, moving with the
  // mock's steady level.
  'levels-menu-builtin': (page) => openBuiltinLevels(page, '?mockEngine=builtin', 'Analogue 1 + 2 (Focusrite USB Audio)'),
  'levels-menu-builtin-refused': async (page) => {
    await readyToRecord(page, '?mockEngine=builtin&mockRecorder=start-fails');
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByRole('combobox', { name: 'Microphone' }).selectOption({ label: 'Analogue 1 + 2 (Focusrite USB Audio)' });
    await menu.getByText('The meter did not start.').waitFor();
    await menu.getByRole('button', { name: 'Check again' }).waitFor();
    // The recorder's own words come as an error toast beside the menu.
    await page
      .getByText(/could not open/)
      .first()
      .waitFor();
  },
  'levels-menu-builtin-opening': async (page) => {
    await readyToRecord(page, '?mockEngine=builtin&mockRecorder=meter-hangs');
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByRole('combobox', { name: 'Microphone' }).selectOption({ label: 'Analogue 1 + 2 (Focusrite USB Audio)' });
    await menu.getByText('Opening the microphone…').waitFor();
  },
  'levels-menu-builtin-paused': async (page) => {
    await openBuiltinLevels(page, '?mockEngine=builtin', 'Analogue 1 + 2 (Focusrite USB Audio)');
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.getByRole('dialog', { name: 'Record options' }).getByText('Paused while the app is in the background.').waitFor();
  },
  'levels-menu-builtin-no-mic': async (page) => {
    await readyToRecord(page, '?mockEngine=builtin&mockRecorder=mic-gone');
    await page.getByRole('button', { name: 'Record options' }).click();
    await page.getByRole('dialog', { name: 'Record options' }).getByText('No microphone chosen.').waitFor();
  },
  'levels-menu-builtin-long-name': (page) => openBuiltinLevels(page, '?mockEngine=builtin&mockMics=long', `Long ${'microphone name '.repeat(19)}end`),
  'levels-menu-builtin-rtl-name': (page) => openBuiltinLevels(page, '?mockEngine=builtin&mockMics=weird', 'ميكروفون 🎤 (USB)'),
  // REAPER's input fits two microphones (#2251): Levels says so with one button each, and listens on the first meanwhile.
  'levels-menu-mic-uncertain': async (page) => {
    await readyToRecord(page, '?mockReaperInput=uncertain');
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByRole('group', { name: 'Which microphone REAPER records from' }).waitFor();
  },
  // The narrator chose a different microphone than REAPER's (#2251): the picker, the sentence that says so, and the way back.
  'levels-menu-mic-chosen': async (page) => {
    await readyToRecord(page);
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByRole('button', { name: 'Choose a different one' }).click();
    await menu.getByRole('combobox', { name: 'Microphone' }).selectOption({ index: 1 });
    await menu.getByRole('button', { name: "Use REAPER's input" }).waitFor();
  },
  // The Punch part is REAPER's own pre-roll, read from REAPER and shown in measures with no switch (#2251 item 11).
  // With no track armed in REAPER, so the meters say so (#2251 item 11) and this state differs from levels-menu.
  'levels-menu-preroll': async (page) => {
    await readyToRecord(page, `?mockDawMeters=unarmed`);
    await page.getByRole('button', { name: 'Record options' }).click();
    const menu = page.getByRole('dialog', { name: 'Record options' });
    await menu.getByText('Pre-roll off · 2 measures (4.0 s)').waitFor();
    await menu.getByText('No track is armed in REAPER: its input level shows once one is.').waitFor();
  },
  // The pre-roll's "i" opened from the keyboard: the note, inside the menu, says what the pre-roll does and where to change it in REAPER.
  'levels-menu-preroll-about': async (page) => {
    await openPrerollNote(page);
    // A short window's menu scrolls, and the note opens under its last row: without the scroll the capture is the closed state's (#4846).
    await page
      .getByRole('dialog', { name: 'Record options' })
      .getByText(/Pre-roll: Toggle pre-roll on record/)
      .scrollIntoViewIfNeeded();
  },
  'room-tone-kept': async (page) => {
    await readyToRecord(page, `?mockRoomTone=-58.6`);
    await page.getByText('Room −58.6 dB').waitFor();
  },
  'text-popover': async (page) => {
    await readyToRecord(page);
    await page.getByRole('button', { name: 'Text settings' }).click();
    await page.getByRole('slider', { name: 'Size' }).waitFor();
  },
  // The Column width slider moved to one end, then the popover closed so the text column shows whole.
  'text-width-narrow': async (page) => {
    await readyToRecord(page);
    await setBoothColumnWidth(page, 'Home');
  },
  'text-width-full': async (page) => {
    await readyToRecord(page);
    await setBoothColumnWidth(page, 'End');
  },
  // A word marked on the Script with a note, then clicked in the Booth: the note under its paragraph and the side panel's Reference.
  'marked-note': async (page) => {
    await page.goto(`/`);
    await settlePage(page);
    await goToPage(page, 'Script');
    await selectReaderWord(page, 'tired');
    await page.getByRole('toolbar', { name: 'Selection tools' }).getByRole('button', { name: 'Mark', exact: true }).click();
    await page.getByRole('menuitem').first().click();
    const composer = page.getByRole('dialog');
    await composer.getByRole('textbox').fill('Lean on it: she is bored, not sleepy.');
    await composer.getByRole('button', { name: 'Save' }).click();
    await composer.waitFor({ state: 'detached' });
    // The Script's "Marked …" toast would otherwise sit over the Booth's footer.
    await page.getByRole('button', { name: 'Dismiss message' }).click();
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await showChapterTop(page);
    await page.locator('[data-booth-text] [data-word][title]', { hasText: 'tired' }).click();
    await page.locator('#booth-reference').getByText('Lean on it: she is bored, not sleepy.').waitFor();
  },
  // B on the word being read: the ribbon in the margin beside its line (the toast is dismissed so the shot shows the margin).
  'bookmarks-ribbon': async (page) => {
    await readyToRecord(page);
    // On the reading paragraph's first word (Chapter 1 opens at ¶ 14): the chapter title above is no manuscript paragraph a bookmark can name.
    await page.locator('[data-booth-text] [data-paragraph]:has([data-current]):not([data-heading]) [data-word="0"]').first().click();
    await page.keyboard.press('b');
    await page.locator('[data-bmk-margin] [data-bm]').first().waitFor();
    await page.locator('[data-toast-stack]').getByText('Bookmark added.').waitFor();
  },
  // The first page break: Down steps the reading a phrase at a time until the "Page 2" marker is well inside the view, then its right-click
  // menu's Read to here marks the stopping place there (a chequered-flag ribbon beside the line).
  'page-break-stop': async (page) => {
    await readyToRecord(page);
    // Chapter 1 opens at ¶ 14, past the Page 2 break: the reading goes back to the chapter's start to step down to it.
    await readFromStart(page);
    const label = page.locator('[data-page-breaks] [data-page-break="2"]');
    const height = page.viewportSize()?.height ?? 800;
    for (let step = 0; step < 80; step++) {
      const box = await label.boundingBox();
      if (box && box.y > height * 0.25 && box.y < height * 0.6) break;
      await page.keyboard.press('ArrowDown');
    }
    await label.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Read to here' }).click();
    await page.locator('[data-bmk-margin] [data-bm-kind="stop"]').waitFor();
    await page.locator('[data-toast-stack]').getByText('Stopping place marked.').waitFor();
    // The closed menu hands focus to the top bar's first button, whose hint would cover the text; the shot is of the margin.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  },
  // Ctrl+F opens the jump menu; a match under "In this chapter" moves the reading to it and tints every match in the text.
  'search-shown': async (page) => {
    await readyToRecord(page);
    await page.keyboard.press('Control+f');
    await page.getByRole('combobox', { name: 'Jump menu' }).fill('the');
    await page.getByRole('listbox', { name: 'Jump menu results' }).getByText('In this chapter', { exact: true }).waitFor();
    await page.getByRole('option', { name: /¶/ }).nth(2).click();
    await page.getByRole('combobox', { name: 'Jump menu' }).waitFor({ state: 'detached' });
    await page.locator('[data-booth-text] [data-find="current"]').first().waitFor();
  },
  // Pickups' "Open in Booth at this line": the Booth in a pickup session, the line listed in the side panel and marked in the text.
  'pickup-session': async (page) => {
    await page.goto(`/`);
    await settlePage(page);
    await goToPage(page, 'Pickups');
    await page.getByRole('region', { name: 'Pickups' }).getByRole('button', { name: 'Open in Booth at this line' }).first().click();
    await page.getByRole('button', { name: /^Record$/ }).waitFor();
    await page
      .getByText(/^Pickups · (\d+ of \d+ left|all \d+ done|1 left|1 done)$/)
      .first()
      .waitFor();
    await page.locator('[data-booth-text] [data-pickup]').first().waitFor();
  },
  'credits-unresolved': async (page) => {
    await page.goto(`/booth?credits=closing`);
    await settlePage(page);
    await page.getByRole('button', { name: /Fill them in Settings$/ }).waitFor();
  },
  'credits-missing': async (page) => {
    await page.goto(`/booth?credits=closing&mockCreditsMissing=1`);
    await settlePage(page);
    await page.getByRole('heading', { name: 'The closing credits are not set up' }).waitFor();
  },
  'credits-unread': async (page) => {
    await failRead(page, 'creditsTemplates', 'The credits file is in use by another program.');
    await page.goto(`/booth?credits=opening`);
    await settlePage(page);
    await page.getByRole('heading', { name: 'The credits could not be read' }).waitFor();
  },
  'names-unread': async (page) => {
    await failRead(page, 'guideEntities', 'The Story Bible file is in use by another program.');
    await page.goto(`/booth`);
    await settlePage(page);
    await boothChapterReady(page);
    await page.getByRole('button', { name: 'Read again what could not be read' }).waitFor();
    await page.locator('[data-toast-text]', { hasText: 'The Story Bible could not be read' }).waitFor();
  },
  'pickups-unread': async (page) => {
    await failRead(page, 'pickupsList', 'The pickups file is in use by another program.');
    await failRead(page, 'boothVoiceGet', 'REAPER did not answer.');
    await page.goto(`/booth?mockVoiceFolders=1&pickups=k1`);
    await settlePage(page);
    await boothChapterReady(page);
    await page.getByRole('button', { name: 'Read again what could not be read' }).waitFor();
    await page.getByRole('button', { name: /^Voice:\s*Voice not read$/ }).waitFor();
    await page.locator('[data-toast-text]', { hasText: 'The pickups could not be read' }).waitFor();
  },
  // The Booth in the Dark theme, chosen the way a narrator chooses it (Settings' Appearance panel). If the Booth ever forced one
  // palette again, this would render the same as 'setup' and the suite's identical-states check would fail the run.
  dark: async (page) => {
    await page.goto(`/`);
    await settlePage(page);
    await chooseTheme(page, 'Dark');
    await goToPage(page, 'Booth');
    await boothChapterReady(page);
    await record(page).and(page.locator(':enabled:not([aria-disabled="true"])')).waitFor();
  },
  'companion-default': async (page) => {
    await openCompanion(page);
  },
  'companion-listening': async (page) => {
    await openCompanion(page, '?mockTeleprompter=listening&mockDawPlayhead=134.6');
    await page.getByText('Playhead 2:14.6').waitFor();
    await page.locator(LISTENING_WORD).waitFor();
  },
  // Stop reading pressed in a running session: the badge goes back to REAPER's own state, Stop reading is off and the resume prompt is back (#2649).
  'companion-stopped': async (page) => {
    await openCompanion(page, '?mockTeleprompter=listening');
    await page.locator(LISTENING_WORD).waitFor();
    await page.getByRole('button', { name: 'Stop reading' }).click();
    await page.getByRole('region', { name: 'Where you stopped' }).waitFor();
    await page.getByText('Playhead stopped').waitFor();
  },
  // A session the host kept running, whose suspected flags the confirmation pass judged: one confirmed, one cleared (api/teleprompterMock.ts `checked`).
  'suspected-second-listen': async (page) => {
    await openBooth(page, '?mockTeleprompter=checked');
    await boothChapterReady(page);
    await openSidePanel(page);
    await page.getByText('Not confirmed', { exact: true }).waitFor();
    await page.getByText('Confirmed', { exact: true }).waitFor();
  },
  'no-manuscript': async (page) => {
    await openWithoutManuscript(page, 'Booth');
  },
};

/** The side panel is a column from 1280 px up and a drawer below it that starts closed: press its toggle when it is hidden. */
async function openSidePanel(page: Page): Promise<void> {
  if (await page.locator('#booth-side').isHidden()) await page.getByRole('button', { name: /side panel/i }).click();
  await page.locator('#booth-side').waitFor({ state: 'visible' });
}
