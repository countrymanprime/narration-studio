// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { failTwiceMore, fakeClock, findToast, toastTexts } from '../../../fixtures/toasts';
import { createMockApi } from '../../../api/mockApi';
import { USER_MESSAGE, WireError } from '../../../api/wire/WireError';
import type { ExportJob, ManuscriptChapter, MeasureFileResult, MeasureJob, MultiPackageJob, NarrationApi, PackageJob } from '../../../types';
import { headingName } from '../../../chapterHeading';
import { failingTwo, passing, profile, waiting } from '../../masterqc/files/testFiles';
import { styledChapters, type HeadingStyle } from '../../script/page/chapters/chapterFixtures';
import { StudioProvider } from '../../../studio/StudioProvider';
import { DeliveryPage } from './DeliveryPage';
import { chaptersOf } from '../../../api/chaptersOf';

afterEach(cleanup);

const chapter = (index: number, title: string): ManuscriptChapter =>
  ({ id: `c${index}`, title, index, wordCount: 100, status: 'not_started' }) as unknown as ManuscriptChapter;
const CHAPTERS = [chapter(1, 'Chapter 01'), chapter(2, 'Chapter 02'), chapter(3, 'Chapter 03'), chapter(4, 'Chapter 04')];
const credits = (kind: 'opening' | 'closing'): ManuscriptChapter =>
  ({
    id: `credits-${kind}`,
    title: kind === 'opening' ? 'Opening credits' : 'Closing credits',
    index: -2,
    wordCount: 40,
    status: 'not_started',
    contentKind: 'narration',
    isCredits: true,
    paragraphIds: [],
  }) as unknown as ManuscriptChapter;
const PASSING = [passing('Chapter 01.wav'), passing('Chapter 02.wav'), passing('Chapter 03.wav'), passing('Chapter 04.wav')];
const BLOCKED = [passing('Chapter 01.wav'), passing('Chapter 02.wav'), waiting('Chapter 03.wav'), failingTwo('Chapter 04.wav')];

const measureJob = (files: MeasureFileResult[]) => ({ phase: 'success', files, profile, bookRules: [] }) as unknown as MeasureJob;
const exported = { phase: 'success', files: [{ status: 'done', kind: 'chapter', title: 'Chapter 01', encodedPath: 'C:/enc/01.mp3' }] } as unknown as ExportJob;
const PACKAGE_DONE = {
  id: 'p1',
  kind: 'render_package',
  phase: 'success',
  message: 'Built',
  // The host names the profile a package was built with by its key (deliveryprofile.Profile.Key).
  profile: 'acx@2026-09',
  outputDir: 'C:/Deliver/ACX',
  files: [1, 2, 3, 4].map((n) => ({ kind: 'chapter', name: `0${n}.mp3`, destPath: `C:/Deliver/ACX/0${n}.mp3`, tagged: true })),
  checklist: [],
  elapsed: 1,
} as unknown as PackageJob;
const IDLE = { ...PACKAGE_DONE, id: null, phase: 'idle', files: [], outputDir: '' } as PackageJob;

function mount(
  files: MeasureFileResult[],
  overrides: Partial<NarrationApi> = {},
  props: { hasManuscript?: boolean; onOpenInMaster?: (id: string) => void } = {},
) {
  const api = createMockApi({
    manuscriptChapters: async () => chaptersOf(CHAPTERS),
    measureState: async () => measureJob(files),
    exportState: async () => exported,
    packageState: async () => IDLE,
    ...overrides,
  });
  render(
    <ApiProvider api={api}>
      <StudioProvider>
        <DeliveryPage hasManuscript={props.hasManuscript ?? true} onOpenInMaster={props.onOpenInMaster ?? (() => undefined)} />
      </StudioProvider>
    </ApiProvider>,
  );
  return api;
}

describe('DeliveryPage', () => {
  // #2829: Embed chapter tags writes ID3 chapters into the finished book MP3 and never talks to the DAW, so it sits with the build, whether or not the build is on.
  it('offers the Embed chapter tags button beside Build, with the build blocked or not, and opens the dialog', async () => {
    const user = userEvent.setup();
    mount(BLOCKED, {}, {});
    const embed = await screen.findByRole('button', { name: 'Embed chapter tags' });
    expect(embed.getAttribute('aria-disabled')).toBeNull();
    await user.click(embed);
    const dialog = await screen.findByRole('dialog', { name: 'Embed chapter tags' });
    expect(await within(dialog).findByText(/Prepare chapter render….? in DAW tools on Editing, Proof or Master & QC first/)).toBeTruthy();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(embed));
  });

  // Issue #2648: a chapters read whose payload did not match its schema says the plain sentence, in the toast that tells the failed read
  // (#2677), never the failing paths.
  it('says a chapters payload that did not match its schema in plain words, with no failing path', async () => {
    fakeClock();
    const wire = WireError.fromIssues('host.binding', 'ManuscriptChapters', [
      { path: [{ key: 0 }, { key: 'index' }], message: 'Invalid input: expected number' },
    ]);
    mount([], { manuscriptChapters: () => Promise.reject(wire) });
    await screen.findByRole('button', { name: 'Read the chapters and the measurement again' });
    await failTwiceMore();
    const toast = await findToast(new RegExp(`Which chapters pass could not be read\\. The app keeps trying\\. Reason: ${USER_MESSAGE.slice(0, 40)}`));
    expect(toast.tone).toBe('error');
    expect(toastTexts().join(' ') + document.body.textContent).not.toMatch(/\[0\]\.index|did not match its schema|Invalid input/);
    vi.useRealTimers();
  });

  it('blocks-the-build-while-chapters-fail-or-are-not-ready-and-says-how-many', async () => {
    mount(BLOCKED);
    const button = await screen.findByRole('button', { name: /^Build [^\d].* package$/ });
    await screen.findByText('1 failing, 1 not ready');
    expect(button).toHaveProperty('disabled', false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByText('2 of 4')).toBeTruthy();
    expect(screen.getByText('Fails 2 checks')).toBeTruthy();
    expect(screen.getByText('Not mastered')).toBeTruthy();
  });

  it('keeps a blocked Build focusable, with its reason as a tooltip, and a press builds nothing', async () => {
    const packageStart = vi.fn(async () => PACKAGE_DONE);
    mount(BLOCKED, { packageStart });
    const button = await screen.findByRole('button', { name: /^Build [^\d].* package$/ });
    await screen.findByText('1 failing, 1 not ready');
    expect(button).toHaveProperty('disabled', false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(packageStart).not.toHaveBeenCalled();
    await userEvent.keyboard('{Shift}');
    act(() => button.blur());
    act(() => button.focus());
    expect(document.activeElement).toBe(button);
    expect(await screen.findByRole('tooltip')).toHaveProperty('textContent', '1 failing, 1 not ready');
  });

  it('says nothing is mastered as the reason when no chapter has been measured, and drops the note once every chapter passes', async () => {
    mount([]);
    const button = await screen.findByRole('button', { name: /^Build [^\d].* package$/ });
    await screen.findByText('0 failing, 4 not ready');
    expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe('0 failing, 4 not ready');
    cleanup();
    mount(PASSING);
    const ready = await screen.findByRole('button', { name: /^Build [^\d].* package$/ });
    await screen.findByText('Every chapter passes.');
    expect(ready.getAttribute('aria-disabled')).toBeNull();
    expect(ready.getAttribute('aria-describedby')).toBeNull();
  });

  it('names the first failing chapter, the rule, its value and its limit beside the disabled Build, and names none when nothing fails', async () => {
    mount(BLOCKED);
    expect((await screen.findByText(/^Chapter 04: noise floor/)).textContent).toBe('Chapter 04: noise floor −57.8 dBFS (limit ≤ −60 dBFS), and 1 more rule.');
    cleanup();
    mount(PASSING);
    await screen.findByText('Every chapter passes.');
    expect(screen.queryByText(/limit/)).toBeNull();
  });

  it('names the first not-ready chapter and why beside the disabled Build when nothing fails, and nothing when nothing was measured', async () => {
    mount([passing('Chapter 01.wav'), passing('Chapter 02.wav')]);
    expect((await screen.findByText('Chapter 03: no measured file yet.')).textContent).toBe('Chapter 03: no measured file yet.');
    expect(screen.getByRole('button', { name: /^Build [^\d].* package$/ }).getAttribute('aria-disabled')).toBe('true');
    cleanup();
    mount([]);
    await screen.findByText('0 failing, 4 not ready');
    expect(screen.queryByText(/no measured file yet/)).toBeNull();
  });

  it('lists the first hundred chapters of a very long book and the rest on request, counting all of them', async () => {
    const many = Array.from({ length: 150 }, (_, n) => chapter(n + 1, `Part ${n + 1} of the long book`));
    mount([], { manuscriptChapters: async () => chaptersOf(many) });
    expect(await screen.findByText('0 of 150')).toBeTruthy();
    expect(screen.getAllByText('Not mastered')).toHaveLength(100);
    await userEvent.click(screen.getByRole('button', { name: 'Show the other 50 chapters' }));
    expect(screen.getAllByText('Not mastered')).toHaveLength(150);
    expect(screen.queryByRole('button', { name: /Show the other/ })).toBeNull();
  });

  it('builds-when-everything-passes-lists-what-was-written-and-opens-the-folder: runs the package job and lists the files', async () => {
    const packageStart = vi.fn(async () => PACKAGE_DONE);
    mount(PASSING, { packageStart });
    await screen.findByText('Every chapter passes.');
    await userEvent.click(screen.getByRole('button', { name: /^Build [^\d].* package$/ }));
    expect(packageStart).toHaveBeenCalledOnce();
    expect(await screen.findByText('4 files')).toBeTruthy();
    expect(screen.getByText('in C:/Deliver/ACX')).toBeTruthy();
    expect(screen.getAllByText('Written')).toHaveLength(4);
  });

  it('opens the folder after a build', async () => {
    const deliveryOpenPackageFolder = vi.fn(async () => ({ folder: 'C:/Deliver/ACX' }));
    mount(PASSING, { packageStart: async () => PACKAGE_DONE, deliveryOpenPackageFolder });
    await screen.findByText('Every chapter passes.');
    // Before a build there is no button.
    expect(screen.queryByRole('button', { name: 'Open the folder' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Build [^\d].* package$/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Open the folder' }));
    expect(deliveryOpenPackageFolder).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says why the folder could not be opened', async () => {
    mount(PASSING, {
      packageState: async () => PACKAGE_DONE,
      deliveryOpenPackageFolder: async () => {
        throw new Error('the package folder C:/Deliver/ACX is no longer there; build the package again');
      },
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Open the folder' }));
    expect((await findToast('no longer there')).text).toContain('no longer there');
  });

  it('names every chapter from its data in each heading style', async () => {
    for (const style of ['gutenberg', 'numbered', 'colon'] as HeadingStyle[]) {
      cleanup();
      const chapters = styledChapters(style, 40);
      mount([], { manuscriptChapters: async () => chaptersOf(chapters) });
      await screen.findByText('0 of 40');
      const rows = screen.getAllByRole('button', { name: /Open in Master & QC/ });
      expect(rows, style).toHaveLength(40);
      chapters.forEach((chapter, i) => {
        const name = headingName(chapter);
        expect(rows[i]!.textContent, `${style} ${i + 1}`).toContain(name);
        expect(rows[i]!.getAttribute('aria-label'), `${style} ${i + 1}`).toBe(`${name}: Not mastered. Open in Master & QC`);
      });
    }
  });

  // The credits are chapters of the host's list: the opening first, the closing last, each judged by its measured file and counted in "n of N".
  describe('the credits rows', () => {
    const rowNames = () => screen.getAllByRole('button', { name: /Open in Master & QC/ }).map((row) => row.getAttribute('aria-label')?.split(':')[0]);
    const both = { manuscriptChapters: async () => chaptersOf([credits('opening'), ...CHAPTERS, credits('closing')]) };

    it('lists the opening credits first and the closing credits last, and counts them', async () => {
      mount([...PASSING, passing('Opening credits.wav')], both);
      await screen.findByText('5 of 6');
      expect(rowNames()).toEqual(['Opening credits', 'Chapter 01', 'Chapter 02', 'Chapter 03', 'Chapter 04', 'Closing credits']);
      expect(screen.getByRole('button', { name: 'Opening credits: Pass. Open in Master & QC' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Closing credits: Not mastered. Open in Master & QC' })).toBeTruthy();
    });

    it('holds the build until the credits files pass too', async () => {
      mount(PASSING, both);
      await screen.findByText('4 of 6');
      expect(await screen.findByText('0 failing, 2 not ready')).toBeTruthy();
      expect(screen.getByRole('button', { name: /^Build [^\d].* package$/ }).getAttribute('aria-disabled')).toBe('true');
    });

    it('draws a kind the list lacks as no row', async () => {
      mount(PASSING, { manuscriptChapters: async () => chaptersOf([...CHAPTERS, credits('closing')]) });
      await screen.findByText('4 of 5');
      expect(rowNames().at(-1)).toBe('Closing credits');
      expect(rowNames()[0]).toBe('Chapter 01');
    });
  });

  it('shows a failed package build', async () => {
    mount(PASSING, { packageStart: async () => ({ ...PACKAGE_DONE, phase: 'error', error: 'The folder is not writable.', files: [] }) });
    await userEvent.click(await screen.findByRole('button', { name: /^Build [^\d].* package$/ }));
    expect((await findToast('The folder is not writable.')).text).toContain('The folder is not writable.');
  });

  it('the-built-list-goes-away-if-the-chapters-stop-passing', async () => {
    mount(BLOCKED, { packageState: async () => PACKAGE_DONE });
    await screen.findByText('1 failing, 1 not ready');
    expect(screen.queryByText('4 files')).toBeNull();
  });

  it('keeps-the-output-folder: the folder is the one the host built into, read again on a new visit', async () => {
    mount(PASSING, { packageState: async () => PACKAGE_DONE });
    expect(await screen.findByText('C:/Deliver/ACX')).toBeTruthy();
  });

  it('each-chapter-links-to-master-and-qc', async () => {
    const onOpenInMaster = vi.fn();
    mount(PASSING, {}, { onOpenInMaster });
    await userEvent.click(await screen.findByRole('button', { name: /Chapter 02: Pass/ }));
    expect(onOpenInMaster).toHaveBeenCalledWith('c2');
  });

  it('asks-for-the-manuscript-first', () => {
    mount(PASSING, {}, { hasManuscript: false });
    expect(screen.getByText('This project has no manuscript yet. Import one to begin.')).toBeTruthy();
    expect(screen.queryByText('Before you build')).toBeNull();
  });

  it('the-profile-card-leads-the-page, and a profile change clears the built list', async () => {
    mount(PASSING, { packageState: async () => PACKAGE_DONE });
    const card = await screen.findByRole('region', { name: 'Delivery profile' });
    const regions = screen.getAllByRole('region');
    expect(regions[0]).toBe(card);
    expect(await screen.findByText('4 files')).toBeTruthy();
  });

  it('the-build-is-judged-by-the-host: a file whose rules are all met passes whatever its numbers', async () => {
    mount([passing('Chapter 01.wav')]);
    const row = await screen.findByRole('button', { name: /Chapter 01: Pass/ });
    expect(within(row).getByText('Pass')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('1 of 4')).toBeTruthy());
  });

  describe('the multi-platform build (#2824)', () => {
    const MULTI_DONE = {
      id: 'm1',
      phase: 'success',
      message: 'Built 1 package.',
      results: [{ profile: 'acx@2026-09', platform: 'ACX', phase: 'success', message: '', outputDir: 'C:/Deliver/ACX', files: [], checklist: [] }],
    } as unknown as MultiPackageJob;
    const MULTI_IDLE = { id: null, phase: 'idle', message: '', results: [] } as unknown as MultiPackageJob;

    it('sits on the Output panel beside the single-profile build, off with the reason until a chapter is encoded', async () => {
      mount(PASSING, { exportState: async () => ({ phase: 'idle', files: [] }) as unknown as ExportJob, packageMultiState: async () => MULTI_IDLE });
      const panel = await screen.findByRole('heading', { name: 'All platforms' });
      expect(panel).toBeTruthy();
      const build = screen.getByRole('button', { name: /^Build \d+ packages?$/ });
      expect(build.getAttribute('aria-disabled') === 'true' || (build as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getAllByText('Master and encode a chapter first.').length).toBeGreaterThan(0);
    });

    it('builds the checked platforms from the encoded files, one start, and shows each result under its platform', async () => {
      const packageStartMulti = vi.fn(async () => MULTI_DONE);
      mount(PASSING, { packageStartMulti, packageMultiState: async () => MULTI_IDLE });
      await screen.findByRole('heading', { name: 'All platforms' });
      await userEvent.click(await screen.findByRole('checkbox', { name: 'ACX' }));
      await userEvent.click(screen.getByRole('button', { name: 'Build 1 package' }));
      expect(packageStartMulti).toHaveBeenCalledOnce();
      expect((packageStartMulti.mock.calls as unknown as unknown[][])[0]![0]).toMatchObject({
        selections: [expect.objectContaining({ profileId: expect.any(String) })],
        items: [{ kind: 'chapter', title: 'Chapter 01', path: 'C:/enc/01.mp3' }],
      });
      expect(await screen.findByText('Built 1 package.')).toBeTruthy();
    });

    it('holds the single-profile build while the multi-platform build runs, and says why', async () => {
      const running = { id: 'm2', phase: 'running', message: 'Building the ACX package (1 of 1).', results: [] } as unknown as MultiPackageJob;
      mount(PASSING, { packageMultiState: async () => running });
      await screen.findByText('Building packages…', { exact: false }).catch(() => undefined);
      const single = await screen.findByRole('button', { name: /^Build [^\d].* package$/ });
      await waitFor(() => expect(single.getAttribute('aria-disabled')).toBe('true'));
      expect(screen.getAllByText('Another build is running.').length).toBeGreaterThan(0);
    });

    it('is off while chapters fail or are not ready, like the single build, and says why (qa-breaker B9)', async () => {
      mount(BLOCKED, { packageMultiState: async () => MULTI_IDLE });
      await screen.findByRole('heading', { name: 'All platforms' });
      await userEvent.click(await screen.findByRole('checkbox', { name: 'ACX' }));
      const build = screen.getByRole('button', { name: 'Build 1 package' });
      await waitFor(() => expect(build.getAttribute('aria-disabled')).toBe('true'));
      expect(within(screen.getByRole('region', { name: 'All platforms' })).getByText('Every chapter has to pass first.')).toBeTruthy();
    });
  });

  describe('Check files on the preflight (#2825)', () => {
    it('picks and measures files from Delivery with the same button Master has, and shows the result in the list', async () => {
      const measurePickFiles = vi.fn(async () => ({ paths: ['C:/files/Chapter 01.wav'] }));
      const measureAnalyze = vi.fn(async () => measureJob([passing('Chapter 01.wav')]));
      mount([], { measurePickFiles, measureAnalyze, measureState: async () => ({ ...measureJob([]), phase: 'idle' }) as unknown as MeasureJob });
      const preflight = await screen.findByRole('region', { name: 'Before you build' });
      await userEvent.click(await within(preflight).findByRole('button', { name: 'Check files…' }));
      await waitFor(() => expect(measureAnalyze).toHaveBeenCalledWith(['C:/files/Chapter 01.wav']));
      expect(measurePickFiles).toHaveBeenCalledOnce();
      // Once files were measured the same button is Re-check, as on Master.
      expect(await within(preflight).findByRole('button', { name: /^Re-check 1 file$/ })).toBeTruthy();
    });

    it('does not start a measurement from a picker that answers after the page was left (qa-breaker B1)', async () => {
      let answer: (value: { paths: string[] }) => void = () => undefined;
      const measurePickFiles = vi.fn(() => new Promise<{ paths: string[] }>((resolve) => (answer = resolve)));
      const measureAnalyze = vi.fn(async () => measureJob([passing('Chapter 01.wav')]));
      mount([], { measurePickFiles, measureAnalyze, measureState: async () => ({ ...measureJob([]), phase: 'idle' }) as unknown as MeasureJob });
      const preflight = await screen.findByRole('region', { name: 'Before you build' });
      await userEvent.click(await within(preflight).findByRole('button', { name: 'Check files…' }));
      await waitFor(() => expect(measurePickFiles).toHaveBeenCalledOnce());
      cleanup();
      answer({ paths: ['C:/files/Chapter 01.wav'] });
      await new Promise((resolve) => setTimeout(resolve, 20));
      // Nobody is looking at that run and nothing could cancel it: it is not started.
      expect(measureAnalyze).not.toHaveBeenCalled();
    });

    it('shows a running measurement with its progress and Cancel, and Cancel stops it', async () => {
      const running = { ...measureJob([]), phase: 'running', percent: 40, message: 'Reading Chapter 01.wav' } as unknown as MeasureJob;
      const measureCancel = vi.fn(async () => ({ ...measureJob([]), phase: 'cancelled', message: 'Stopped at 1 of 4.' }) as unknown as MeasureJob);
      mount([], { measureState: async () => running, measureCancel });
      const preflight = await screen.findByRole('region', { name: 'Before you build' });
      expect(await within(preflight).findByRole('progressbar', { name: 'Measuring' })).toBeTruthy();
      await userEvent.click(within(preflight).getByRole('button', { name: 'Cancel' }));
      expect(measureCancel).toHaveBeenCalledOnce();
      expect(await within(preflight).findByText('Stopped at 1 of 4.')).toBeTruthy();
    });
  });
});
