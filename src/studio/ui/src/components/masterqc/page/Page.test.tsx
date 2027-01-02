import { currentPageContext, type PageItem } from '../../../input/pageCommands';
// @vitest-environment jsdom
import { overlay } from '../../../overlay/overlayService';
import { resetOpenOnce } from '../../connection/useOpenOnce';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { USER_MESSAGE, WireError } from '../../../api/wire/WireError';
import { makeChapters } from '../../../fixtures/chapters';
import type { DeliveryProfile, MeasureFileResult, NarrationApi } from '../../../types';
import { failTwiceMore, fakeClock, findToast, toastTexts } from '../../../fixtures/toasts';
import { chapterStates } from '../../delivery/page/chapterStates';
import { MasterPage } from './MasterPage';
import { loadSharedChapter } from '../../../sharedChapter';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { ALL_PASS, CHAPTERS, CHAPTERS_WITH_CREDITS, PageHost, TWO_FAIL, acx, apiOf, failingTwo, jobOf, noRules, passing, withCredits } from './testPage';
import { chaptersOf } from '../../../api/chaptersOf';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const READ_AGAIN = 'Read again what could not be read';
/** The message of a read that keeps failing: said once the app has read again by itself, with no button (#5046). Call `fakeClock` before rendering. */
async function keptFailing(match: string | RegExp) {
  await screen.findByRole('button', { name: READ_AGAIN });
  await failTwiceMore();
  const toast = await findToast(match);
  expect(toast.action).toBeUndefined();
  return toast;
}

const PROPS = { hasManuscript: true, projectFolder: '/p', onImport: () => undefined };

const mount = (files: readonly MeasureFileResult[], profile: DeliveryProfile = acx, overrides: Partial<NarrationApi> = {}, onOpenDelivery = vi.fn()) => {
  const api = apiOf(jobOf(files, profile), profile, overrides);
  render(
    <PageHost api={api}>
      {/* The shell's focusable landmark, which a Retry that goes away hands focus to. */}
      <main tabIndex={-1}>
        <MasterPage {...PROPS} onOpenDelivery={onOpenDelivery} openSettings={vi.fn()} />
      </main>
    </PageHost>,
  );
  return { api, onOpenDelivery };
};
describe('the DAW connection toast (#2823, #4060)', () => {
  beforeEach(() => {
    resetOpenOnce();
    overlay.dismissTopic('daw-connection');
  });
  it('says the DAW is connecting in a toast, drawing no chip, when the DAW does not answer, and nothing while it does', async () => {
    mount(ALL_PASS, acx, { dawCapabilities: async () => DAW_SETUPS['reaper-off'], subscribeDawCapabilities: () => () => undefined });
    // The page has no host for the toasts here, so the toast is read from the service.
    await waitFor(() => expect(overlay.getSnapshot().toasts.some((toast) => toast.text === 'Connecting to REAPER…')).toBe(true));
    cleanup();
    mount(ALL_PASS);
    await screen.findByRole('complementary', { name: /Delivery package/ });
    expect(screen.queryByRole('button', { name: /not connected/ })).toBeNull();
  });
});
const package_ = () => screen.getByRole('complementary', { name: /Delivery package/ });
const chart = () => screen.getByRole('img', { name: /RMS by file/ });

/** The opening and closing credits, which the chapter list holds beside the chapters. */
const CREDITS_FILES = 2;

/** How many rows of the package card fail (each says so to a screen reader: "Fails: …"). */
const failingRows = (aside: ReturnType<typeof within>) =>
  aside.queryAllByRole('listitem').filter((item: HTMLElement) => item.textContent?.includes('Fails: ')).length;

describe('Master & QC page body', () => {
  const withChapters = (files: readonly MeasureFileResult[], props: Partial<React.ComponentProps<typeof MasterPage>> = {}) => {
    const api = apiOf(jobOf(files, acx), acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS) });
    render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} {...props} />
      </PageHost>,
    );
  };
  const bar = () => screen.getByRole('button', { name: /^Chapter: / });

  it('Alt+Down and Alt+Up step from a chapter arrow, and from a table row the keyboard follows, one chapter a press (#4703)', async () => {
    withChapters(ALL_PASS);
    const user = userEvent.setup();
    const rowNow = () => document.querySelector<HTMLElement>('tr[data-row][aria-selected="true"]')!;
    const next = await screen.findByRole('button', { name: 'Next chapter' });
    await user.click(next);
    const label = () => bar().getAttribute('aria-label');
    const start = label();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    const second = label();
    expect(second).not.toBe(start);
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(label()).toBe(start);
    expect(document.activeElement).toBe(next);
    rowNow().focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    expect(label()).toBe(second);
    expect(document.activeElement).toBe(rowNow());
  });

  it('leaves Alt+Down to a form field (#4703)', async () => {
    withChapters(ALL_PASS);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Next chapter' }));
    const label = () => bar().getAttribute('aria-label');
    const start = label();
    const field = document.body.appendChild(document.createElement('input'));
    field.focus();
    // Not prevented: a select opens on this chord.
    expect(fireEvent.keyDown(field, { key: 'ArrowDown', code: 'ArrowDown', altKey: true })).toBe(true);
    expect(label()).toBe(start);
    field.remove();
  });

  it('says the chapter for a key from a chapter arrow, not for one from a table row, and leaves Alt+Home to the page', async () => {
    const said = vi.spyOn(overlay, 'announce');
    withChapters(ALL_PASS);
    const user = userEvent.setup();
    const rowNow = () => document.querySelector<HTMLElement>('tr[data-row][aria-selected="true"]')!;
    await user.click(await screen.findByRole('button', { name: 'Next chapter' }));
    await waitFor(() => expect(said).toHaveBeenCalledTimes(1));
    rowNow().focus();
    await user.keyboard('{Alt>}{ArrowDown}{/Alt}');
    const after = bar().getAttribute('aria-label');
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(said).toHaveBeenCalledTimes(1);
    await user.keyboard('{Alt>}{Home}{/Alt}');
    expect(bar().getAttribute('aria-label')).toBe(after);
    said.mockRestore();
  });

  // #2820: the next step after Proof is to render the chapters in REAPER, so the structure tools sit beside Check files until there are files.
  it('offers the DAW tools beside Check files while no file has been measured, and not once there are files', async () => {
    mount([]);
    expect(await screen.findByRole('button', { name: 'Check files…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'DAW tools' })).toBeTruthy();
    cleanup();
    mount(ALL_PASS);
    expect(await screen.findByRole('button', { name: /Re-check/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'DAW tools' })).toBeNull();
  });

  it('opens on the project’s last chapter when no file is asked for, and on the first failing file when none is kept or the kept one is gone (#4099)', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('narration.proof.lastChapter./p', 'chapter-2');
    withChapters(TWO_FAIL);
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 2: The Pool of Tears'));
    // What it opened on is what was kept: the opening pick of the table did not overwrite it with the first failing file's chapter.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(loadSharedChapter('/p')).toBe('chapter-2');
    cleanup();
    window.localStorage.setItem('narration.proof.lastChapter./p', 'chapter-that-was-deleted');
    withChapters(TWO_FAIL);
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 4: The Rabbit Sends in a Little Bill'));
    expect(loadSharedChapter('/p')).toBe('chapter-that-was-deleted');
  });

  it('a failed first read of the chapters does not use up the restore: the Retry that succeeds opens on the kept chapter, never over a pick made meanwhile', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('narration.proof.lastChapter./p', 'chapter-2');
    const manuscriptChapters = vi
      .fn()
      .mockRejectedValueOnce(new Error('the chapters are locked'))
      .mockImplementation(async () => chaptersOf(CHAPTERS_WITH_CREDITS));
    mount(TWO_FAIL, acx, { manuscriptChapters } as Partial<NarrationApi>);
    await userEvent.click(await screen.findByRole('button', { name: READ_AGAIN }));
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 2: The Pool of Tears'));
    expect(loadSharedChapter('/p')).toBe('chapter-2');
  });

  it('opens with nothing kept on the first failing file and keeps nothing; a link that names a chapter wins over the kept one and writes nothing itself', async () => {
    window.localStorage.clear();
    withChapters(TWO_FAIL);
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 4'));
    expect(loadSharedChapter('/p')).toBe('');
    cleanup();
    window.localStorage.setItem('narration.proof.lastChapter./p', 'chapter-3');
    withChapters(TWO_FAIL, { focusFile: 'chapter-2' });
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 2: The Pool of Tears'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(loadSharedChapter('/p')).toBe('chapter-3'); // the app writes at the click that opens a link, never where Master & QC reads its address
  });

  it('selecting a file moves the shared chapter and the chapter bar follows', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    withChapters(TWO_FAIL);
    // Opens on the first failing file, and the bar says so.
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 4: The Rabbit Sends in a Little Bill'));
    // The table's own opening pick is not the narrator's: it keeps nothing.
    expect(loadSharedChapter('/p')).toBe('');
    await user.click(screen.getByRole('row', { name: /Chapter 2: The Pool of Tears/ }));
    expect(bar().getAttribute('aria-label')).toContain('Chapter 2: The Pool of Tears');
    expect(loadSharedChapter('/p')).toBe('chapter-2');
    // The arrow keys move between files, and the bar goes with them.
    screen.getByRole('row', { name: /Chapter 2: The Pool of Tears/ }).focus();
    await user.keyboard('{ArrowDown}');
    expect(bar().getAttribute('aria-label')).toContain('Chapter 3');
    // The bar moves the file the other way; a chapter with no file reads Not mastered yet.
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    expect(screen.getByRole('row', { name: /Chapter 2: The Pool of Tears/ }).getAttribute('aria-selected')).toBe('true');
  });

  // #4273: "Go to Chapter N" from here selects that chapter here; the shell's own entry would have left for the Script.
  it('takes the jump menu’s chapters for itself and shows the one chosen', async () => {
    window.localStorage.clear();
    withChapters(ALL_PASS);
    await waitFor(() => expect(bar()).toBeTruthy());
    const context = currentPageContext()!;
    expect(context.supersedes).toContain('Chapters');
    const third = context.items.find((item: PageItem) => /Chapter 3/.test(item.label))!;
    act(() => void third.run());
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 3'));
    expect(currentPageContext()!.items.find((item: PageItem) => item.id === third.id)!.disabledReason).toBe('Already showing this chapter.');
  });

  it('lists the opening credits first and the closing credits last in the table, and steps to them with the chapter bar', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    withChapters([passing('Chapter 01.wav'), failingTwo('Chapter 04.wav')]);
    const grid = await screen.findByRole('grid', { name: 'Per-file checks' });
    const names = await waitFor(() => {
      const rows = [...grid.querySelectorAll('tbody tr')];
      expect(rows.length).toBe(CHAPTERS.length + 3);
      return rows.map((row) => row.textContent ?? '');
    });
    expect(names[0]).toContain('Opening credits');
    expect(names.at(-2)).toContain('Closing credits');
    // The bar holds both: Previous from chapter 1 reaches the opening credits, Next from chapter 4 the closing credits.
    await user.click(screen.getByRole('row', { name: /Chapter 1: / }));
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    expect(bar().getAttribute('aria-label')).toContain('Opening credits');
    await user.click(screen.getByRole('row', { name: /Chapter 4: / }));
    await user.click(screen.getByRole('button', { name: 'Next chapter' }));
    expect(bar().getAttribute('aria-label')).toContain('Closing credits');
    expect(loadSharedChapter('/p')).toBe('credits-closing');
  });

  it('a chapter with no file yet says no file was measured for it', async () => {
    const user = userEvent.setup();
    withChapters([passing('Chapter 01.wav'), failingTwo('Chapter 04.wav')]);
    await waitFor(() => expect(bar().getAttribute('aria-label')).toContain('Chapter 4'));
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    await user.click(screen.getByRole('button', { name: 'Previous chapter' }));
    expect(await screen.findByRole('heading', { name: 'Chapter 2: The Pool of Tears · Not mastered' })).toBeTruthy();
    expect(screen.getByText('No file measured yet.')).toBeTruthy();
  });

  it('has a row for every chapter, the credits and the retail sample before anything is measured, each Waiting', async () => {
    withChapters([]);
    const grid = await screen.findByRole('grid', { name: 'Per-file checks' });
    const rows = await waitFor(() => {
      const found = grid.querySelectorAll('tbody tr');
      expect(found.length).toBe(CHAPTERS.length + CREDITS_FILES + 1);
      return [...found];
    });
    expect(rows.every((tr) => within(tr as HTMLElement).getByText('Waiting'))).toBe(true);
    expect(within(rows.at(-1) as HTMLElement).getByText('Retail sample')).toBeTruthy();
    // R4MS1-6: the fact every row shares is said once, in the card, and no row repeats it.
    expect(within(rows[0] as HTMLElement).queryByText(/No file measured yet/)).toBeNull();
    const card = screen.getByRole('region', { name: 'Per-file checks' });
    expect(within(card).getAllByText(/^Nothing measured yet\.$/)).toHaveLength(1);
  });

  it('a chapter with open pickups says how many it waits on, from the Pickups page list, and counts only the open ones', async () => {
    const pickup = {
      id: 'p',
      chapterId: 'chapter-2',
      paragraphId: null,
      paragraph: null,
      time: 1,
      at: 1,
      type: 'misread',
      script: '',
      context: '',
      source: 'speech',
      confidence: null,
      confReason: '',
      included: true,
      done: false,
      waiting: false,
    } as const;
    const list = [pickup, { ...pickup, id: 'q' }, { ...pickup, id: 'r' }, { ...pickup, id: 's', done: true }, { ...pickup, id: 't', chapterId: 'chapter-1' }];
    const api = apiOf(jobOf([]), acx, {
      manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS),
      pickupsList: async () => ({ pickups: list, leftOut: [] }),
    });
    render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
      </PageHost>,
    );
    const two = await screen.findByRole('row', { name: /Chapter 2: The Pool of Tears/ });
    expect(within(two).getByText('Waiting on 3 pickups · not mastered')).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /^Chapter 1: / })).getByText('Waiting on 1 pickup · not mastered')).toBeTruthy();
  });

  it('draws the title, the chapter bar, the profile as a pill and one check-again icon in the table panel', async () => {
    const onOpenDelivery = vi.fn();
    withChapters(TWO_FAIL, { onOpenDelivery });
    const panel = (await screen.findByRole('grid', { name: 'Per-file checks' })).closest('section')!;
    expect(within(panel).getByRole('heading', { level: 1, name: 'Master & QC' })).toBeTruthy();
    await userEvent.click(within(panel).getByRole('button', { name: 'ACX' }));
    expect(onOpenDelivery).toHaveBeenCalled();
    expect(screen.getAllByRole('button', { name: 'Check the files again' })).toHaveLength(1);
    expect(within(panel).getByRole('button', { name: 'Check the files again' })).toBeTruthy();
  });

  it('opens on the chapter a link names by its id when the chapter has a file', async () => {
    withChapters(TWO_FAIL, { focusFile: 'chapter-2' });
    expect(await screen.findByRole('heading', { name: 'Chapter 2: The Pool of Tears · Checks' })).toBeTruthy();
  });

  it('asks for the manuscript first', () => {
    render(
      <PageHost api={apiOf(jobOf(TWO_FAIL))}>
        <MasterPage {...PROPS} hasManuscript={false} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
      </PageHost>,
    );
    expect(screen.getByText('Import manuscript')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('opens on the file a #file= link names (masterLink.ts), not on the first failing file', async () => {
    const api = apiOf(jobOf(TWO_FAIL, acx), acx);
    render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} focusFile="C:/Renders/Chapter 02.wav" />
      </PageHost>,
    );
    expect(await screen.findByRole('heading', { name: 'Chapter 02.wav · Checks' })).toBeTruthy();
  });

  it('says so when a #file= link names a file this check does not include, and offers the way out', async () => {
    const user = userEvent.setup();
    withChapters(TWO_FAIL, { focusFile: 'C:/Renders/Gone.wav' });
    const note = await screen.findByRole('status', { name: 'Link not found' });
    expect(note.textContent).toContain('C:/Renders/Gone.wav');
    expect(screen.queryByRole('heading', { name: /Not mastered/ })).toBeNull();
    await user.click(within(note).getByRole('button', { name: 'Show the first file instead' }));
    expect(screen.queryByRole('status', { name: 'Link not found' })).toBeNull();
  });

  it('says what a #file= link needs when nothing is measured yet', async () => {
    withChapters([], { focusFile: 'C:/Renders/Chapter 02.wav' });
    const note = await screen.findByRole('status', { name: 'Link not found' });
    expect(note.textContent).toContain('C:/Renders/Chapter 02.wav');
    expect(note.textContent).toContain('no files are measured yet');
  });

  it('follows a #file= link that arrives while the page is open', async () => {
    const api = apiOf(jobOf(TWO_FAIL, acx), acx);
    const view = render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} focusFile="C:/Renders/Chapter 04.wav" />
      </PageHost>,
    );
    expect(await screen.findByRole('heading', { name: 'Chapter 04.wav · Why it fails' })).toBeTruthy();
    view.rerender(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} focusFile="C:/Renders/Chapter 02.wav" />
      </PageHost>,
    );
    expect(await screen.findByRole('heading', { name: 'Chapter 02.wav · Checks' })).toBeTruthy();
  });

  it('does not call a link stale when it names a measured file or a chapter', async () => {
    withChapters(TWO_FAIL, { focusFile: 'C:/Renders/Chapter 02.wav' });
    expect(await screen.findByRole('heading', { name: /· (Checks|Why it fails)$/ })).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Link not found' })).toBeNull();
  });

  it('shows-book-consistency-and-the-package-checks-drawn-from-the-profile', async () => {
    mount(ALL_PASS);
    expect(await screen.findByText(/Spread \d+\.\d dB across 2 files/)).toBeTruthy();
    expect(chart().querySelectorAll('line')).toHaveLength(2);
    expect(chart().querySelector('rect')).toBeTruthy();
    const list = within(package_());
    expect(list.getByText('Chapters are one file each')).toBeTruthy();
    expect(list.getByText('Every file under 120 min')).toBeTruthy();
    // Behaviour change: the MP3 format is not judged on a WAV render, so this line waits instead of ticking.
    expect(list.getByText('mono or stereo · 44.1 kHz · 192 kbps+ CBR (the MP3 format is checked on the MP3 you upload)')).toBeTruthy();
  });

  it('does not tick the MP3 format the host did not judge on a WAV render', async () => {
    mount(ALL_PASS);
    const list = within(await screen.findByRole('complementary', { name: /Delivery package/ }));
    const item = list.getByText(/the MP3 format is checked on the MP3 you upload/).closest('li')!;
    expect(item.textContent).not.toMatch(/^Pass/);
  });

  it('counts-failing-and-not-ready-from-the-files', async () => {
    mount(TWO_FAIL, acx, { manuscriptChapters: async () => chaptersOf(withCredits([])) });
    const aside = within(await screen.findByRole('complementary', { name: /Delivery package/ }));
    // The opening and closing credits are chapters of the list, so each is one more not ready, as on Delivery.
    // Behaviour change (R4MS2-4): the caption "1 failing and 3 not ready." under Open Delivery repeated these rows and is gone; the rows count.
    expect(failingRows(aside)).toBe(1);
    expect(aside.getByText('Chapter 04.wav fails 2 checks')).toBeTruthy();
    expect(aside.getByText(`${1 + CREDITS_FILES} chapters not ready`)).toBeTruthy();
    expect(aside.queryByText(/failing and \d+ not ready/)).toBeNull();
    cleanup();
    mount(ALL_PASS, acx, { manuscriptChapters: async () => chaptersOf(withCredits([])) });
    const passing = within(await screen.findByRole('complementary', { name: /Delivery package/ }));
    expect(await passing.findByText(`${CREDITS_FILES} chapters not ready`)).toBeTruthy();
    expect(failingRows(passing)).toBe(0);
  });

  it('says-nothing-passes-when-nothing-is-measured: no tick, and the same not-ready count Delivery shows', async () => {
    const api = apiOf(jobOf([]), acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS) });
    render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
      </PageHost>,
    );
    const notReady = chapterStates(CHAPTERS_WITH_CREDITS, []).filter((state) => state.kind === 'wait').length;
    expect(notReady).toBe(CHAPTERS.length + CREDITS_FILES);
    const aside = within(await screen.findByRole('complementary', { name: /Delivery package/ }));
    expect(await aside.findByText(`${notReady} chapters not ready`)).toBeTruthy();
    expect(failingRows(aside)).toBe(0);
    expect(aside.queryByText('✓')).toBeNull();
    expect(aside.queryByText(/^Passes: /)).toBeNull();
  });

  it('counts-failing-and-not-ready-from-the-chapters Delivery judges: one readiness source', async () => {
    const files = [...TWO_FAIL];
    // Six chapters, four files: two chapters have no file at all, which the files alone never count.
    const chapters = withCredits(makeChapters({ shape: 'titleAndSubtitle', count: 6 }));
    const api = apiOf(jobOf(files), acx, { manuscriptChapters: async () => chaptersOf(chapters) });
    render(
      <PageHost api={api}>
        <MasterPage {...PROPS} onOpenDelivery={vi.fn()} openSettings={vi.fn()} />
      </PageHost>,
    );
    const states = chapterStates(chapters, files);
    const bad = states.filter((state) => state.kind === 'bad').length;
    const wait = states.filter((state) => state.kind === 'wait').length;
    expect(bad).toBeGreaterThan(0);
    const aside = within(await screen.findByRole('complementary', { name: /Delivery package/ }));
    expect(await aside.findByText(`${wait} chapters not ready`)).toBeTruthy();
    expect(failingRows(aside)).toBe(bad);
  });

  it('the-active-profile-decides: a tighter limit flips a pass to a fail in the chart and the package list together', async () => {
    const tight: DeliveryProfile = {
      ...acx,
      rules: acx.rules.map((r) => (r.id === 'acx.file_length' ? { ...r, max: 60 } : r)),
    };
    const long = { ...passing('Chapter 01.wav'), report: { ...passing().report!, duration_seconds: 90 * 60 } };
    mount([long], tight);
    expect(await screen.findByText('Every file under 1 min')).toBeTruthy();
    expect(within(package_()).getByText('✕')).toBeTruthy();
    cleanup();
    mount([long], acx);
    expect(await screen.findByText('Every file under 120 min')).toBeTruthy();
    expect(within(package_()).queryByText('✕')).toBeNull();
    // The chart marks a file the profile's RMS rule missed in the danger colour.
    cleanup();
    mount([failingRms()]);
    await screen.findByRole('img', { name: /RMS by file/ });
    expect(chart().querySelector('line')!.getAttribute('stroke')).toBe('var(--danger-text)');
  });

  it('the-profile-pill-and-open-delivery-go-to-delivery', async () => {
    const { onOpenDelivery } = mount(ALL_PASS);
    await userEvent.click(await screen.findByRole('button', { name: 'ACX' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open Delivery' }));
    expect(onOpenDelivery).toHaveBeenCalledTimes(2);
  });

  it('the-kept-panels-mount-unchanged-below', async () => {
    mount(ALL_PASS);
    for (const title of ['Mastering chain', 'Diagnostics']) {
      expect(await screen.findByRole('heading', { name: new RegExp(title) })).toBeTruthy();
    }
    // The package card says how many chapters are encoded, the count Delivery builds from (#2824).
    expect(screen.getByText(/^\d+ of \d+ encoded$/)).toBeTruthy();
    // The multi-platform build moved to Delivery's Output panel (#2824): Master keeps measure, master and encode, and the package counts card.
    expect(screen.queryByRole('heading', { name: 'All platforms' })).toBeNull();
    expect(screen.getByRole('button', { name: /report/i })).toBeTruthy();
  });

  it('the-run-controls-are-kept-above-the-table: Check files picks, measures and shows progress with Cancel', async () => {
    const running = { ...jobOf([]), phase: 'running' as const, percent: 40, message: 'Reading Chapter 01.wav' };
    const analyze = vi.fn().mockResolvedValue(running);
    const { api } = mount([], acx, {
      measurePickFiles: async () => ({ paths: ['C:/a.wav'] }),
      measureAnalyze: analyze,
      measureState: vi.fn().mockResolvedValue(jobOf([])),
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Check files…' }));
    await waitFor(() => expect(analyze).toHaveBeenCalledWith(['C:/a.wav']));
    expect(await screen.findByText('Reading Chapter 01.wav')).toBeTruthy();
    // Check files… is disabled for the run, which would leave the keyboard on the page: it goes to Cancel instead.
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' })));
    const cancel = vi.spyOn(api, 'measureCancel');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(cancel).toHaveBeenCalled();
  });

  it('the-toolbar-is-icon-buttons: Master all to spec, Check files and Re-check draw an icon and carry their words as the name and the tooltip (rule 1)', async () => {
    mount([]);
    for (const name of ['Master all to spec…', 'Check files…']) {
      const button = await screen.findByRole('button', { name });
      expect(button.textContent, name).toBe('');
      expect(button.querySelector('svg'), name).not.toBeNull();
    }
    await userEvent.hover(screen.getByRole('button', { name: 'Check files…' }));
    expect(await screen.findByRole('tooltip')).toBeTruthy();
  });

  // ux walkthrough on #2988 (F2): the header's two icons carry their names as tooltips on hover and on keyboard focus alike.
  it.each(['Master all to spec…', 'Check files…'])('%s shows its name as a tooltip on hover and on focus', async (name) => {
    mount([]);
    const button = await screen.findByRole('button', { name });
    await userEvent.hover(button);
    expect((await screen.findByRole('tooltip')).textContent).toContain(name.replace('…', ''));
    await userEvent.unhover(button);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    act(() => button.focus());
    expect((await screen.findByRole('tooltip')).textContent).toContain(name.replace('…', ''));
  });

  // qa on #2988: a picker answer with no paths at all is a cancel, not a crash.
  // qa on #2988, break 1: after an export finished, the header icon picked files that the card then never showed. It must either start
  // a new pick the narrator can see (the files listed and editable again, or a word that they already are) or be off with a reason.
  it('the Master all to spec icon never silently does nothing: after a finished export it either starts a new pick or is disabled with a reason', async () => {
    const { api } = mount([]);
    const pick = vi.spyOn(api, 'exportPickFiles');
    await userEvent.click(await screen.findByRole('button', { name: 'Choose files to master…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Master & encode' }));
    await screen.findByText(/^Prepared 5 files\./, undefined, { timeout: 10_000 });
    const icon = screen.getByRole('button', { name: 'Master all to spec…' });
    if (icon.getAttribute('aria-disabled') === 'true') {
      expect(icon.closest('[aria-label]')?.getAttribute('aria-label') ?? '').not.toBe('');
      return;
    }
    await userEvent.click(icon);
    await waitFor(() => expect(pick).toHaveBeenCalledTimes(2));
    // The pick is visible: the card lists the files as editable again, and says the picked ones are already there.
    const card = screen.getByRole('region', { name: 'Master to spec' });
    await waitFor(() => expect(within(card).getAllByRole('button', { name: 'Remove' }).length).toBeGreaterThan(0));
    await findToast('already in the list');
  }, 20_000);

  it('a picker answer with no paths is a cancel: no error, no rows', async () => {
    mount([], acx, { exportPickFiles: async () => ({}) as never });
    await userEvent.click(await screen.findByRole('button', { name: 'Choose files to master…' }));
    await act(async () => undefined);
    expect(toastTexts()).toEqual([]);
    expect(screen.queryByRole('table', { name: 'Files to export' })).toBeNull();
  });

  // Ported from #2935's review: the card now stays when its last file goes (#2931), so the keyboard lands on its own button.
  it("removing the last file to master puts the keyboard on the card's Choose files to master…, not the page (#2935 review)", async () => {
    mount([]);
    const entry = await screen.findByRole('button', { name: 'Master all to spec…' });
    await userEvent.click(entry);
    const table = await screen.findByRole('table', { name: 'Files to export' });
    for (const remove of within(table).getAllByRole('button', { name: 'Remove' })) await userEvent.click(remove);
    expect(screen.queryByRole('table', { name: 'Files to export' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Choose files to master…' }));
  });

  it('a-measured-book-offers-Re-check-and-Choose-other-files-as-icon-buttons', async () => {
    mount(ALL_PASS);
    for (const name of [/^Re-check \d+ files?$/, 'Choose other files…']) {
      const button = await screen.findByRole('button', { name });
      expect(button.textContent).toBe('');
      expect(button.querySelector('svg')).not.toBeNull();
    }
  });

  it('a-profile-that-lacks-a-rule-shows-no-row-for-it', async () => {
    mount(ALL_PASS, noRules);
    await screen.findByRole('complementary', { name: /Delivery package · Other/ });
    const list = within(package_());
    expect(list.queryByText(/Every file under/)).toBeNull();
    expect(list.queryByText(/kbps/)).toBeNull();
    expect(list.queryByText('Chapters are one file each')).toBeNull();
    expect(chart().querySelector('rect')).toBeNull();
  });

  it('daw-wording-from-capabilities: no component under masterqc names a DAW', () => {
    const walk = (dir: string): string[] =>
      readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
    const sources = walk(join(__dirname, '..')).filter((f) => /\.tsx?$/.test(f) && !/\.(test|stories)\.tsx?$/.test(f));
    expect(sources.length).toBeGreaterThan(5);
    expect(sources.filter((f) => readFileSync(f, 'utf8').includes('REAPER'))).toEqual([]);
  });
});

function failingRms(): MeasureFileResult {
  const file = failingTwo('Chapter 09.wav');
  return {
    ...file,
    rules: file.rules.map((r) => (r.ruleId === 'acx.rms' ? { ...r, status: 'not_met' as const, value: -30 } : r)),
    report: { ...file.report!, rms_dbfs: -30 },
  };
}

// The loading state of the Delivery package panel (state matrix): no count is drawn until the profile and the chapters have been read, because
// "0 chapters not ready" would read as a pass; a failed read ends it, never an endless skeleton.
describe('Master & QC package panel loading state', () => {
  const never = () => new Promise<never>(() => undefined);
  const region = () => screen.queryByRole('group', { name: 'Loading the delivery package checks' });

  it('shows a busy region and no counts while the chapters are read, however long that takes', async () => {
    mount(ALL_PASS, acx, { manuscriptChapters: never });
    await screen.findByRole('complementary', { name: /Delivery package/ });
    expect(region()?.getAttribute('aria-busy')).toBe('true');
    expect(within(region()!).getByRole('status').textContent).toBe('Reading the profile and the chapters…');
    expect(screen.queryByText(/not ready/)).toBeNull();
    // It waits with the rest: lit, it would invite a move nothing on the card has judged yet (R4MS2-9).
    expect((screen.getByRole('button', { name: 'Open Delivery' }) as HTMLButtonElement).disabled).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(region()).toBeTruthy();
  });

  it('shows the counts, and no region, once both have been read', async () => {
    mount(TWO_FAIL, acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS) });
    expect(await screen.findByText(/\d+ chapters? not ready/)).toBeTruthy();
    expect(region()).toBeNull();
  });

  // Issue #2648: a chapters payload that did not match its schema is told in plain words; the failing paths stay in the host log.
  it('tells a chapters payload that did not match its schema in plain words, with no failing path', async () => {
    fakeClock();
    const wire = WireError.fromIssues('host.binding', 'ManuscriptChapters', [
      { path: [{ key: 0 }, { key: 'index' }], message: 'Invalid input: expected number' },
    ]);
    mount(ALL_PASS, acx, { manuscriptChapters: () => Promise.reject(wire) });
    await keptFailing(new RegExp(`The chapters could not be read\\. The app keeps trying\\. Reason: ${USER_MESSAGE.slice(0, 40)}`));
    expect(toastTexts().join(' ') + document.body.textContent).not.toMatch(/\[0\]\.index|did not match its schema|Invalid input/);
  });

  it('ends the region when the chapters cannot be read, and says so', async () => {
    fakeClock();
    mount(ALL_PASS, acx, { manuscriptChapters: () => Promise.reject(new Error('unreadable')) });
    await keptFailing(/The chapters could not be read/);
    expect(screen.queryByText(/The chapters could not be read/)).toBeNull();
    await waitFor(() => expect(region()).toBeNull());
  });
});

// A failed read of the chapters or of the profile leaves the page working: the app reads it again, and says it in a toast with no button if it
// keeps failing (rules 7 and #5046), never a line in the card. The page's Retry reads now.
describe.each([
  // The page keeps what is on screen while the chapters or the profile are read again: no skeleton (#3850).
  {
    what: 'the chapters',
    seam: 'manuscriptChapters',
    line: (reason: string) => new RegExp(`The chapters could not be read\\. The app keeps trying\\. Reason: ${reason}`),
  },
  {
    what: 'the delivery profile',
    seam: 'deliveryProfiles',
    line: (reason: string) => new RegExp(`The delivery profile could not be read\\. The app keeps trying\\. Reason: ${reason}`),
  },
] as const)('Master & QC: a failed read of $what offers Retry', ({ seam, line }) => {
  const button = 'Read again what could not be read';
  const region = () => screen.queryByRole('group', { name: 'Loading the delivery package checks' });
  const press = async () => userEvent.click(await screen.findByRole('button', { name: button }));
  const fail = (reason: string) => () => Promise.reject(new Error(reason));
  const never = () => new Promise<never>(() => undefined);
  // Each call takes the next step; the last step repeats.
  const steps = (list: Array<() => Promise<unknown>>) => vi.fn(() => (list.length > 1 ? (list.shift() as () => Promise<unknown>)() : list[0]()));
  const real = () =>
    (
      apiOf(jobOf(ALL_PASS, acx), acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS) }) as unknown as Record<
        string,
        () => Promise<unknown>
      >
    )[seam]();
  const mountWith = (read: unknown) =>
    mount(ALL_PASS, acx, { manuscriptChapters: async () => chaptersOf(CHAPTERS_WITH_CREDITS), [seam]: read } as Partial<NarrationApi>);

  it('tells it as an error toast with no button, draws nothing in the page, and shows no skeleton', async () => {
    fakeClock();
    mountWith(fail('first'));
    const toast = await keptFailing(line('first'));
    expect(toast.tone).toBe('error');
    expect(screen.queryByText(line('first'))).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(region()).toBeNull());
  });

  it('keeps the page as it is, with no skeleton, while it reads again, then the loaded page with no toast', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    mountWith(steps([fail('first'), () => held.then(real)]));
    await press();
    expect(region()).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(screen.queryByRole('button', { name: button })).toBeNull());
    expect(region()).toBeNull();
    expect(toastTexts()).toEqual([]);
  });

  it('says a press that fails again at once, with the new reason, and keeps the button until a read works (#3850)', async () => {
    mountWith(steps([fail('first'), fail('second'), real]));
    await press();
    expect((await findToast(line('second'))).action).toBeUndefined();
    await press();
    await waitFor(() => expect(toastTexts()).toEqual([]));
    await waitFor(() => expect(screen.queryByRole('button', { name: button })).toBeNull());
  });

  it('reads again once for a double press, as for a single press', async () => {
    const reads = async (presses: number) => {
      const read = steps([fail('first'), never]);
      mountWith(read);
      const control = await screen.findByRole('button', { name: button });
      const before = read.mock.calls.length;
      await act(async () => {
        for (let press = 0; press < presses; press++) fireEvent.click(control);
      });
      const extra = read.mock.calls.length - before;
      cleanup();
      return extra;
    };
    const single = await reads(1);
    expect(single).toBeGreaterThan(0);
    expect(await reads(2)).toBe(single);
  });

  it('sets nothing when the page is left mid-retry', async () => {
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mountWith(steps([fail('first'), () => held.then(real)]));
    await press();
    cleanup();
    await act(async () => release());
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

it('Master & QC: one button reads again every read that failed, and is busy while they are all out (#3850)', async () => {
  fakeClock();
  const failed = () => Promise.reject(new Error('unreadable'));
  const chapters = vi.fn(failed);
  const profiles = vi.fn(failed);
  const measurement = vi.fn(failed);
  mount(ALL_PASS, acx, { manuscriptChapters: chapters, deliveryProfiles: profiles, measureState: measurement } as Partial<NarrationApi>);
  await keptFailing('Parts of this page could not be read. The app keeps trying.');
  // One message for them all, not one each.
  await waitFor(() => expect(toastTexts()).toHaveLength(1));
  const button = screen.getByRole('button', { name: 'Read again what could not be read' });
  // One picture, one meaning: checking the files again is not drawn as reading again.
  const drawing = (name: string) => screen.getByRole('button', { name }).querySelector('svg')!.innerHTML;
  expect(drawing('Check the files again')).not.toBe(drawing('Read again what could not be read'));
  const refusals: ((reason: Error) => void)[] = [];
  const reads = [chapters, profiles, measurement];
  for (const read of reads) read.mockImplementation(() => new Promise((_, reject) => refusals.push(reject)));
  const before = reads.map((read) => read.mock.calls.length);
  button.focus();
  await userEvent.keyboard('{Enter}');
  expect(reads.map((read) => read.mock.calls.length)).toEqual(before.map((calls) => calls + 1));
  expect(button.getAttribute('aria-busy')).toBe('true');
  expect(document.activeElement).toBe(button);
  await act(async () => refusals.forEach((refuse) => refuse(new Error('unreadable'))));
  await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
  expect(document.activeElement).toBe(button);
});
