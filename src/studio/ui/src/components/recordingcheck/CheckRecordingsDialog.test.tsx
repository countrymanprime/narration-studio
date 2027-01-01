// @vitest-environment jsdom
import { act, renderHook, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';

import type { CoverageEngines, CoverageResult, CoverageStartOptions, CoverageStartResult, CoverageState } from '../../api/contracts/coverage';
import type { DawCapabilities } from '../../api/contracts/daw';
import type { ManuscriptChapter } from '../../api/contracts/manuscript';
import { createMockApi } from '../../api/mockApi';
import { DAW_SETUPS } from '../../fixtures/daw';
import { createOverlayService } from '../../overlay/overlayService';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import type { NarrationApi } from '../../types';
import { COVERAGE_REASON_TEXT } from '../production/recordingCheckText';
import { useChapterOnScreen } from './onScreenChapter';
import { openCheckRecordings } from './openCheckRecordings';
import { chaptersOf } from '../../api/chaptersOf';
import { useSaveInDaw } from '../editing/page/useSaveInDaw';

afterEach(cleanup);

const chapter = (id: string, extra: Partial<ManuscriptChapter> = {}): ManuscriptChapter => ({
  id,
  title: `Chapter ${id}`,
  index: 1,
  wordCount: 100,
  status: 'recording',
  recordedSeconds: 600,
  ...extra,
});
const engines: CoverageEngines = {
  default: 'small',
  defaults: { recheck: false, recheckModel: 'large', recheckBelow: 0.5, workers: 0, chunkSeconds: 300, overlapSeconds: 6, chapters: 1 },
  engines: [
    { id: 'tiny', label: 'Whisper tiny', family: 'whisper', installState: 'installed' },
    { id: 'small', label: 'Whisper small', family: 'whisper', installState: 'installed' },
    { id: 'large', label: 'Whisper large', family: 'whisper', installState: 'not_installed' },
  ],
};
const stored = (state: CoverageResult['state'], gaps = 0, unfinished = { start: 0, end: 0 }): CoverageResult =>
  ({
    chapterId: 'x',
    state,
    reasons: [],
    result: {
      model: 'small',
      paragraphs: Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, tokens: 1, present: 1, longestMissingRun: 0 })),
      gaps: Array.from({ length: gaps }, (_, i) => ({ id: `g${i}` })),
      unfinished,
    },
  }) as unknown as CoverageResult;
const never = (chapterId: string): CoverageResult => ({ chapterId, state: 'never', reasons: [] });

/** A host whose runs the test ends by hand: `emit` plays the coverage:state event, `starts` records every start. */
function host(overrides: Partial<NarrationApi> = {}) {
  let listener: (state: CoverageState) => void = () => undefined;
  const starts: Array<{ id: string; model?: string }> = [];
  const sent: Array<CoverageStartOptions | undefined> = [];
  const results: Record<string, CoverageResult> = {};
  let runs = 0;
  const api = createMockApi({
    manuscriptChapters: async () =>
      chaptersOf([chapter('a'), chapter('b'), chapter('c', { recordedSeconds: undefined, recordedFraction: 0.5 }), chapter('none', { recordedSeconds: 0 })]),
    coverageEngines: async () => engines,
    coverageResult: async (id) => results[id] ?? never(id),
    subscribeCoverage: (onUpdate) => {
      listener = onUpdate;
      return () => undefined;
    },
    coverageStart: async (id, options) => {
      starts.push({ id, model: options?.model });
      sent.push(options);
      const runId = `run-${++runs}`;
      return { status: 'started', state: { runId, chapterId: id, phase: 'running', percent: 0, message: '' } };
    },
    coverageCancel: async () => undefined,
    ...overrides,
  });
  const emit = (state: Partial<CoverageState> & { runId: string; phase: CoverageState['phase'] }) => act(() => listener({ percent: 0, message: '', ...state }));
  return { api, starts, sent, results, emit };
}

function open(api: NarrationApi, preselected: string[] = [], opener = true, options: Parameters<typeof openCheckRecordings>[1] = {}) {
  const service = createOverlayService();
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        {/* As in the app: the state is mounted beside the overlay host, not above it, so the dialog reaches it through the registry. */}
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <button type="button">Check icon</button>
        </ChapterTrackStateProvider>
        <OverlayProvider service={service} />
      </ApiProvider>
    </MemoryRouter>,
  );
  if (opener) screen.getByText('Check icon').focus();
  const close = act(() => openCheckRecordings(preselected, options, service));
  return { service, close };
}

const toasts = (service: ReturnType<typeof createOverlayService>) => service.getSnapshot().toasts.map((t) => t.text);

describe('CheckRecordingsDialog', () => {
  it('offers-the-credits-chapter-ticked-and-checks-it', async () => {
    // The credits are chapters of the manuscript's list: no recording measured, still offered when asked for, checked by their own id.
    const credits = chapter('credits-opening', { title: 'Opening credits', recordedSeconds: undefined, wordCount: 0, isCredits: true, index: -2 });
    const { api, starts } = host({ manuscriptChapters: async () => chaptersOf([credits, chapter('a')]) });
    open(api, ['credits-opening']);
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    expect(
      within(dialog)
        .getByRole('checkbox', { name: /Opening credits/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Check 1 chapter' }));
    await waitFor(() => expect(starts).toEqual([{ id: 'credits-opening', model: 'small' }]));
  });

  // #3416 item 28: the run button leaves the page as the run starts; focus stays in the dialog instead of falling to <body>.
  it('keeps keyboard focus in the dialog when the run button goes away as the check starts', async () => {
    const { api } = host();
    open(api, ['a']);
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    const run = within(dialog).getByRole('button', { name: 'Check 1 chapter' });
    run.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Check 1 chapter' })).toBeNull());
    expect(document.body.contains(document.activeElement) && document.activeElement !== document.body).toBe(true);
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('keeps how a recording is cut up behind Advanced, closed on opening, and sends its values while it is closed (#4090 item 10)', async () => {
    const { api, sent } = host();
    open(api, ['a']);
    const toggle = await screen.findByRole('button', { name: 'Advanced' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    for (const name of ['Piece length', 'Chapters at once']) expect(screen.queryByRole('combobox', { name })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Transcriptions at once' })).toBeNull();
    // What it is set to is said outside it.
    expect(screen.getByText(/in 5 min pieces, as many at once as this computer can run\./)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ chunkSeconds: 300, overlapSeconds: 6, workers: 0, chapters: 1 });
  });

  it.each([
    ['the chapter Editing already shows', 'a', false],
    ['another chapter', 'b', true],
  ])('offers Open in Editing on a result only for another chapter: %s (#4090 item 11)', async (_name, onScreen, offered) => {
    const { api, results, emit } = host();
    renderHook(() => useChapterOnScreen(onScreen));
    open(api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
    results.a = {
      chapterId: 'a',
      state: 'current',
      reasons: [],
      record: { completedAt: '2026-10-20T10:00:00Z' },
      result: {
        model: 'small',
        alignment: { maxMisreadRun: 8, minAnchorRun: 3 },
        bodyTokens: 100,
        presentTokens: 84,
        missingTokens: 16,
        extraTokens: 0,
        longestMissingRun: 16,
        playedSeconds: 60,
        items: [],
        paragraphs: [
          { id: 'p-a', tokens: 50, present: 50, longestMissingRun: 0 },
          { id: 'p-b', tokens: 50, present: 34, longestMissingRun: 16 },
        ],
        regions: [],
      },
    } as unknown as CoverageResult;
    emit({ runId: 'run-1', phase: 'complete' });
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    expect(await within(dialog).findByText('Text present')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Open in Editing' }) !== null).toBe(offered);
    expect(within(dialog).getByRole('button', { name: 'Check again' })).toBeTruthy();
  });

  it('shows-the-full-report-after-a-single-chapter-run-with-go-to-paragraph-and-check-again', async () => {
    const { api, results, emit } = host();
    open(api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
    results.a = {
      chapterId: 'a',
      state: 'current',
      reasons: [],
      record: { completedAt: '2026-10-20T10:00:00Z' },
      result: {
        model: 'small',
        alignment: { maxMisreadRun: 8, minAnchorRun: 3 },
        bodyTokens: 100,
        presentTokens: 84,
        missingTokens: 16,
        extraTokens: 0,
        longestMissingRun: 16,
        playedSeconds: 60,
        items: [],
        paragraphs: [
          { id: 'p-a', tokens: 50, present: 50, longestMissingRun: 0 },
          { id: 'p-b', tokens: 50, present: 34, longestMissingRun: 16 },
        ],
        regions: [],
      },
    } as unknown as CoverageResult;
    emit({ runId: 'run-1', phase: 'complete' });
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    expect(await within(dialog).findByText('Text present')).toBeTruthy();
    expect(within(dialog).getByText(/Checked .* with the small model/)).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Open in Editing' })).toBeTruthy();
    // #3416 item 28: Check again leaves the page as the run starts; keyboard focus stays in the dialog.
    const again = within(dialog).getByRole('button', { name: 'Check again' });
    again.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Check again' })).toBeNull());
    expect(dialog.contains(document.activeElement)).toBe(true);
    emit({ runId: 'run-2', phase: 'complete' });
    expect(await within(dialog).findByRole('button', { name: 'Check again' })).toBeTruthy();
    // The qa-breaker on #3460: Back to chapters and Show result leave the page as the view changes; focus stays in the dialog.
    const back = within(dialog).getByRole('button', { name: 'Back to chapters' });
    back.focus();
    await userEvent.keyboard('{Enter}');
    const show = await within(dialog).findByRole('button', { name: 'Show result: Chapter a' });
    expect(dialog.contains(document.activeElement)).toBe(true);
    show.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Show result: Chapter a' })).toBeNull());
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('asks-before-downloading-a-missing-model-and-checks-once-it-is-installed', async () => {
    let installed = false;
    const installs: string[] = [];
    const { api, starts } = host({
      coverageStart: async (id, options) => {
        starts.push({ id, model: options?.model });
        if (!installed)
          return {
            status: 'asset_required',
            model: { id: 'small', displayName: 'Whisper small', version: '1', publisher: 'OpenAI', license: 'MIT' },
            installState: 'not_installed',
            downloadSize: 1,
            diskSize: 1,
            installPath: '/models',
          } as unknown as CoverageStartResult;
        return { status: 'started', state: { runId: 'r-1', chapterId: id, phase: 'running', percent: 0, message: '' } };
      },
      whisperInstall: async (modelId) => {
        installs.push(modelId);
        installed = true;
        return { id: 'job-1', modelId, phase: 'success', message: 'Installed', percent: 100 } as never;
      },
      whisperInstallState: async () => ({ id: 'job-1', modelId: 'small', phase: 'success', message: 'Installed', percent: 100 }) as never,
    });
    open(api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Download the transcription model?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Download model' }));
    await waitFor(() => expect(installs).toEqual(['small']));
    await waitFor(() => expect(starts).toHaveLength(2));
    expect(await screen.findByRole('button', { name: 'Stop checking' })).toBeTruthy();
  });

  it('offers-the-first-pass-alone-when-the-larger-model-is-missing', async () => {
    const { api, sent } = host({
      coverageStart: async (id, options) => {
        sent.push(options);
        if (options?.recheck)
          return {
            status: 'recheck_asset_required',
            model: { id: 'large', displayName: 'Whisper large', version: '1', publisher: 'OpenAI', license: 'MIT' },
            installState: 'not_installed',
            downloadSize: 1,
            diskSize: 1,
            installPath: '/models',
          } as unknown as CoverageStartResult;
        return { status: 'started', state: { runId: 'r-1', chapterId: id, phase: 'running', percent: 0, message: '' } };
      },
    });
    open(api, ['a']);
    await userEvent.click(await screen.findByRole('checkbox', { name: /Look again with a larger model/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Download the larger model?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Check with Whisper small only' }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ model: 'small', recheck: false });
  });

  it('opened-with-no-chapter-ticks-the-chapters-whose-check-is-not-up-to-date', async () => {
    const { api, results } = host();
    results.a = stored('current');
    open(api, []);
    expect(await screen.findByRole('button', { name: 'Check 2 chapters' })).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Chapter a/ }).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('checkbox', { name: /Chapter b/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('tells-the-opener-once-however-it-closes', async () => {
    const { api } = host();
    const onClosed = vi.fn();
    const { service } = open(api, ['a'], true, { onClosed });
    await screen.findByRole('button', { name: 'Check 1 chapter' });
    expect(onClosed).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it('lists-the-hosts-engines-only', async () => {
    const { api } = host();
    open(api);
    const select = (await screen.findByRole('combobox', { name: 'Transcription model' })) as HTMLSelectElement;
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Whisper tiny', 'Whisper small', 'Whisper large (not installed)']);
    expect(select.value).toBe('small');
    expect(screen.queryByText(/moonshine/i)).toBeNull();
    await userEvent.selectOptions(select, 'large');
    expect(screen.getByText('Whisper large is not installed yet: Check asks before downloading it.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    // A model that is not installed does not stop Check: the start asks to download it.
    expect((screen.getByRole('button', { name: /^Check \d/ }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('lists-recorded-chapters-with-their-state', async () => {
    const { api, results } = host();
    results.a = stored('current', 2, { start: 0, end: 2 });
    results.b = stored('stale');
    open(api, ['b', 'none']);
    await screen.findByRole('checkbox', { name: /Chapter a/ });
    expect(screen.queryByText('Chapter none')).toBeNull();
    expect(screen.getByText('Checked, as of last save')).toBeTruthy();
    expect(screen.getByText('small · 2 lines to redo · read 4 of 6 paragraphs')).toBeTruthy();
    expect(screen.getByText('Out of date')).toBeTruthy();
    expect(screen.getByText('Not checked yet')).toBeTruthy();
    expect(screen.getByRole('checkbox', { name: /Chapter b/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('checkbox', { name: /Chapter a/ }).getAttribute('aria-checked')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(screen.getByRole('button', { name: 'Check 3 chapters' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'None' }));
    expect((screen.getByRole('button', { name: 'Check 0 chapters' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('audio-to-check-is-measured', async () => {
    const { api } = host();
    open(api, ['a', 'b', 'c']);
    await screen.findByText('Audio to check');
    expect(screen.getByText('20 min')).toBeTruthy();
    expect(screen.getByText('1 ticked chapter has no measured length, so the total leaves it out')).toBeTruthy();
    expect(screen.queryByText('Estimated time')).toBeNull();
  });

  it('audio-to-check-says-not-measured-rather-than-0-min', async () => {
    const { api } = host({
      manuscriptChapters: async () =>
        chaptersOf([chapter('c', { recordedSeconds: undefined, recordedFraction: 0.5 }), chapter('d', { recordedSeconds: undefined, recordedFraction: 1 })]),
    });
    open(api, ['c', 'd']);
    await screen.findByText('Audio to check');
    expect(screen.getByText('Not measured')).toBeTruthy();
    expect(screen.queryByText('0 min')).toBeNull();
    expect(screen.getByText('2 ticked chapters have no measured length, so the total leaves them out')).toBeTruthy();
  });

  it('run-checks-chapters-one-at-a-time', async () => {
    const { api, starts, emit } = host();
    open(api, ['a', 'b']);
    await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Transcription model' }), 'tiny');
    await userEvent.click(screen.getByRole('button', { name: 'Check 2 chapters' }));
    await waitFor(() => expect(starts).toEqual([{ id: 'a', model: 'tiny' }]));
    emit({ runId: 'run-1', phase: 'running', percent: 42 });
    expect((await screen.findByRole('progressbar', { name: /Checking Chapter a/ })).getAttribute('aria-valuenow')).toBe('42');
    expect(starts).toHaveLength(1);
    emit({ runId: 'run-1', phase: 'complete', percent: 100 });
    await waitFor(() =>
      expect(starts).toEqual([
        { id: 'a', model: 'tiny' },
        { id: 'b', model: 'tiny' },
      ]),
    );
  });

  it('stop-keeps-what-finished', async () => {
    const cancel = vi.fn(async () => undefined);
    const { api, starts, emit, results } = host({ coverageCancel: cancel });
    const { service } = open(api, ['a', 'b']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 2 chapters' }));
    await waitFor(() => expect(starts).toHaveLength(1));
    results.a = stored('current');
    emit({ runId: 'run-1', phase: 'complete', percent: 100 });
    await waitFor(() => expect(starts).toHaveLength(2));
    await userEvent.click(await screen.findByRole('button', { name: 'Stop checking' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
    expect(toasts(service)).toEqual(['Stopped. 1 chapter finished and kept; the one in progress stored nothing.']);
  });

  it('finished-says-what-it-found', async () => {
    const { api, starts, emit, results } = host();
    const { service } = open(api, ['a', 'b']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 2 chapters' }));
    await waitFor(() => expect(starts).toHaveLength(1));
    results.a = stored('current', 2, { start: 0, end: 3 });
    emit({ runId: 'run-1', phase: 'complete' });
    await waitFor(() => expect(starts).toHaveLength(2));
    results.b = stored('current', 1);
    emit({ runId: 'run-2', phase: 'complete' });
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
    expect(toasts(service)).toEqual(['Checked 2 chapters · 3 lines to redo · 1 not recorded to the end']);
  });

  it('refusals-are-shown-in-plain-words-with-the-host-words-and-the-page-that-fixes-them', async () => {
    const starts: string[] = [];
    const { api, emit } = host({
      coverageStart: async (id) => {
        starts.push(id);
        if (id === 'a') return { status: 'refused', reason: 'unmapped', message: 'Link a REAPER track to this chapter first.' };
        return { status: 'started', state: { runId: 'r-b', chapterId: id, phase: 'running', percent: 0, message: '' } };
      },
    });
    const { service } = open(api, ['a', 'b']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 2 chapters' }));
    await waitFor(() => expect(starts).toEqual(['a', 'b']));
    emit({ runId: 'r-b', phase: 'complete' });
    const dialog = await screen.findByRole('dialog');
    const alert = await within(dialog).findByRole('alert');
    expect(within(alert).getByText('The recording could not be checked')).toBeTruthy();
    expect(within(alert).getByText(COVERAGE_REASON_TEXT.unmapped)).toBeTruthy();
    // The track link is made right in the row, as the chapter's own panel did.
    expect(await within(alert).findByRole('combobox', { name: /^Track for Chapter a/ })).toBeTruthy();
    expect(service.getSnapshot().dialogs).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Check 2 chapters' })).toBeTruthy();
  });

  it('moves a track another chapter holds from the in-row link, and says which chapter lost it (#3053, #3365)', async () => {
    const { api, emit } = host({
      coverageStart: async (id) =>
        id === 'a'
          ? { status: 'refused', reason: 'unmapped', message: 'Link a REAPER track to this chapter first.' }
          : { status: 'started', state: { runId: 'r-b', chapterId: id, phase: 'running', percent: 0, message: '' } },
    });
    const { service } = open(api, ['a', 'b']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 2 chapters' }));
    emit({ runId: 'r-b', phase: 'complete' });
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert');
    const select = await within(alert).findByRole('combobox', { name: /^Track for Chapter a/ });
    const option = within(select).getAllByRole('option')[1] as HTMLOptionElement;
    const set = vi.spyOn(api, 'chapterTrackSet').mockResolvedValue({
      documentId: 'doc',
      link: { trackGuid: option.value, chapterId: 'a', chapterTitle: 'Chapter a', confirmedAt: '2026-01-01T00:00:00Z' },
      displaced: { trackGuid: option.value, chapterId: 'other', chapterTitle: 'Chapter 9', confirmedAt: '2026-01-01T00:00:00Z' },
      mappings: [],
    });
    await userEvent.selectOptions(select, option);
    await userEvent.click(within(alert).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(toasts(service)).toContain('Track linked. Chapter 9 was linked to that track and is now not linked.'));
    expect(set).toHaveBeenCalledWith('a', option.value);
  });

  it('a failed in-row link toasts the host error and keeps the picker', async () => {
    const { api, emit } = host({
      coverageStart: async (id) =>
        id === 'a'
          ? { status: 'refused', reason: 'unmapped', message: 'Link a REAPER track to this chapter first.' }
          : { status: 'started', state: { runId: 'r-b', chapterId: id, phase: 'running', percent: 0, message: '' } },
    });
    vi.spyOn(api, 'chapterTrackSet').mockRejectedValue(new Error('REAPER did not answer'));
    const { service } = open(api, ['a', 'b']);
    await userEvent.click(await screen.findByRole('button', { name: 'Check 2 chapters' }));
    emit({ runId: 'r-b', phase: 'complete' });
    const alert = await within(await screen.findByRole('dialog')).findByRole('alert');
    const select = await within(alert).findByRole('combobox', { name: /^Track for Chapter a/ });
    await userEvent.selectOptions(select, within(select).getAllByRole('option')[1] as HTMLOptionElement);
    await userEvent.click(within(alert).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(toasts(service).some((text) => text.includes('REAPER did not answer'))).toBe(true));
    expect(within(alert).getByRole('combobox', { name: /^Track for Chapter a/ })).toBeTruthy();
  });

  it('disabled-without-the-daw', async () => {
    const message = 'REAPER is not answering. Start it and open the project.';
    const caps: DawCapabilities = {
      daw: 'REAPER',
      reachable: false,
      capabilities: { review: { level: 'supported', available: false, reason: 'not_running', message } },
    };
    const { api } = host({ dawCapabilities: async () => caps, subscribeDawCapabilities: () => () => undefined });
    open(api, ['a']);
    expect(await screen.findByText(message)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Check 1 chapter' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('checkbox', { name: /Chapter a/ })).toBeTruthy();
  });

  it('dialog-behaviour: titled, Escape closes it, running or not, and the check goes on, focus returns', async () => {
    const { api, starts } = host();
    const cancel = vi.spyOn(api, 'coverageCancel');
    const { service } = open(api, ['a']);
    const dialog = await screen.findByRole('dialog', { name: 'Check recordings' });
    expect(dialog).toBeTruthy();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText('Check icon')));

    act(() => openCheckRecordings(['a'], {}, service));
    await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
    await waitFor(() => expect(starts).toHaveLength(1));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(cancel).not.toHaveBeenCalled();
  });

  describe('how a run is made', () => {
    beforeEach(() => vi.stubGlobal('navigator', { ...navigator, hardwareConcurrency: 8 }));
    afterEach(() => vi.unstubAllGlobals());
    const option = (name: string) => screen.findByRole('combobox', { name });
    /** How a recording is cut up and shared out is behind Advanced, closed on every opening (#4090 item 10). */
    const advanced = async () => userEvent.click(await screen.findByRole('button', { name: 'Advanced' }));

    it('begins at what the host would do and says it in words', async () => {
      const { api } = host();
      open(api, ['a']);
      await advanced();
      // The host's 300 s is one of the choices Settings offers, so the select draws it as it is.
      expect(((await option('Piece length')) as HTMLSelectElement).value).toBe('300');
      expect((screen.getByRole('slider', { name: 'Overlap between pieces' }) as HTMLInputElement).value).toBe('6');
      expect(screen.getByText('Automatic')).toBeTruthy();
      expect((screen.getByRole('checkbox', { name: /Look again with a larger model/ }) as HTMLInputElement).getAttribute('aria-checked')).toBe('false');
      expect(screen.getByText('Whisper small, in 5 min pieces, as many at once as this computer can run.')).toBeTruthy();
      expect(screen.queryByRole('combobox', { name: 'Larger model' })).toBeNull();
      expect(screen.queryByText(/Checking recordings runs speech recognition/)).toBeNull();
    });

    it('the chunk length offers the choices Settings does, up to 900 s', async () => {
      const { api } = host();
      open(api, ['a']);
      await advanced();
      const chunk = (await option('Piece length')) as HTMLSelectElement;
      expect(Array.from(chunk.options).map((choice) => choice.value)).toEqual(['60', '120', '300', '600', '900']);
      expect(chunk.options[4].textContent).toBe('900 s');
    });

    it('the sliders cover the mock ranges', async () => {
      const { api } = host();
      open(api, ['a']);
      await advanced();
      await option('Piece length');
      const overlap = screen.getByRole('slider', { name: 'Overlap between pieces' }) as HTMLInputElement;
      expect([overlap.min, overlap.max, overlap.step]).toEqual(['0', '10', '1']);
      const workers = screen.getByRole('slider', { name: 'Transcriptions at once' }) as HTMLInputElement;
      expect([workers.min, workers.max, workers.step]).toEqual(['1', '8', '1']);
    });

    it('sends every choice, so the host runs what the dialog showed', async () => {
      const { api, sent } = host();
      open(api, ['a']);
      await advanced();
      await userEvent.click(await screen.findByRole('checkbox', { name: /Automatic: as many as this computer can run/ }));
      const workers = screen.getByRole('slider', { name: 'Transcriptions at once' });
      workers.focus();
      await userEvent.keyboard('{Home}{ArrowRight}{ArrowRight}');
      await userEvent.selectOptions(await option('Piece length'), '120');
      const overlap = screen.getByRole('slider', { name: 'Overlap between pieces' });
      overlap.focus();
      await userEvent.keyboard('{End}');
      await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toEqual({ model: 'small', recheck: false, workers: 3, chunkSeconds: 120, overlapSeconds: 10, chapters: 1 });
    });

    it('a second look names the larger model and the score under which a passage is looked at again', async () => {
      const { api, sent } = host();
      open(api, ['a']);
      await userEvent.click(await screen.findByRole('checkbox', { name: /Look again with a larger model/ }));
      const larger = (await option('Larger model')) as HTMLSelectElement;
      expect(larger.value).toBe('large');
      expect(screen.getByText('Whisper large is not installed yet: Check asks before downloading it.')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Check 1 chapter' }) as HTMLButtonElement).disabled).toBe(false);
      await userEvent.selectOptions(larger, 'tiny');
      await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Also look again at words less certain than' }), '0.4');
      expect(screen.getByText(/Then Whisper tiny looks again at what is missing and words less certain than 40%\./)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ model: 'small', recheck: true, recheckModel: 'tiny', recheckBelow: 0.4 });
    });

    it('a second look by the same model is refused in words', async () => {
      const { api } = host();
      open(api, ['a']);
      await userEvent.click(await screen.findByRole('checkbox', { name: /Look again with a larger model/ }));
      await userEvent.selectOptions(await option('Larger model'), 'small');
      expect(screen.getByText('Choose a different model to look again with.')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Check 1 chapter' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('an item taken whole has one process and no crossover to choose', async () => {
      const { api, sent } = host();
      open(api, ['a']);
      await advanced();
      await userEvent.click(await screen.findByRole('checkbox', { name: /Do not cut recordings into pieces/ }));
      expect((screen.getByRole('slider', { name: 'Transcriptions at once' }) as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByRole('slider', { name: 'Overlap between pieces' }) as HTMLInputElement).disabled).toBe(true);
      expect((screen.getByRole('combobox', { name: 'Piece length' }) as HTMLSelectElement).disabled).toBe(true);
      expect((screen.getByRole('combobox', { name: 'Piece length' }) as HTMLSelectElement).selectedOptions[0].textContent).toBe('Each file whole');
      expect(screen.getByText('Whisper small, each recording in one piece.')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ workers: 1, chunkSeconds: 0 });
    });

    it('shows a setting the controls do not offer instead of silently changing it', async () => {
      const odd: CoverageEngines = { ...engines, defaults: { ...engines.defaults, chunkSeconds: 240, overlapSeconds: 7, workers: 5, recheckBelow: 0.45 } };
      const { api, sent } = host({ coverageEngines: async () => odd });
      open(api, ['a']);
      await advanced();
      expect(((await option('Piece length')) as HTMLSelectElement).value).toBe('240');
      expect(screen.getByText('7 s')).toBeTruthy();
      expect(screen.getByText('5')).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ chunkSeconds: 240, overlapSeconds: 7, workers: 5 });
    });

    it('the settings default of a second look starts checked', async () => {
      const on: CoverageEngines = { ...engines, defaults: { ...engines.defaults, recheck: true, recheckModel: 'tiny' } };
      const { api, sent } = host({ coverageEngines: async () => on });
      open(api, ['a']);
      expect(((await option('Larger model')) as HTMLSelectElement).value).toBe('tiny');
      await userEvent.click(screen.getByRole('button', { name: 'Check 1 chapter' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ recheck: true, recheckModel: 'tiny' });
    });
  });

  describe('the activity panel', () => {
    const activity = (recheck: NonNullable<CoverageState['activity']>['recheck']): NonNullable<CoverageState['activity']> => ({
      requested: 0,
      items: { total: 2, done: 1 },
      firstPass: { model: 'small', workers: 4, busy: 3, total: 112, done: 40, final: true },
      ...(recheck ? { recheck } : {}),
    });
    const figure = (label: string) => screen.getByLabelText(new RegExp(`^${label}: `)).getAttribute('aria-label');

    it('shows the chunks done, the workers busy and the passages the larger model re-checks, as the host reports them', async () => {
      const { api, emit } = host();
      open(api, ['a']);
      await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
      await screen.findByRole('region', { name: 'Check activity' });
      expect(figure('Pieces')).toMatch(/^Pieces: –\./);
      emit({
        runId: 'run-1',
        phase: 'running',
        percent: 30,
        pass: 'pipeline',
        activity: activity({ model: 'large-v3-turbo', workers: 1, busy: 1, total: 7, done: 3, final: false, reasons: ['low_confidence'] }),
      });
      await waitFor(() => expect(figure('Pieces')).toMatch(/^Pieces: 40 of 112\./));
      expect(figure('At once')).toMatch(/^At once: 4\/5 busy\./);
      expect(figure('Looked again')).toMatch(/^Looked again: 3 of 7\+\. large-v3-turbo looks again at passages the first model was unsure of\./);
    });

    it('lets a take key close it while a check runs and on its result: the form keeps Enter and Space', async () => {
      const { api, emit } = host();
      open(api, ['a']);
      const start = await screen.findByRole('button', { name: 'Check 1 chapter' });
      expect(screen.getByRole('dialog', { name: 'Check recordings' }).getAttribute('data-take-key')).toBeNull();
      await userEvent.click(start);
      await screen.findByRole('region', { name: 'Check activity' });
      expect(screen.getByRole('dialog', { name: 'Check recordings' }).getAttribute('data-take-key')).toBe('close');
      emit({ runId: 'run-1', phase: 'complete' });
      await screen.findByRole('button', { name: 'Back to chapters' });
      expect(screen.getByRole('dialog', { name: 'Check recordings' }).getAttribute('data-take-key')).toBe('close');
      await userEvent.click(screen.getByRole('button', { name: 'Back to chapters' }));
      expect(screen.getByRole('dialog', { name: 'Check recordings' }).getAttribute('data-take-key')).toBeNull();
    });

    it('says nothing needed re-checking when the first pass left nothing in doubt, and that there is no re-check when none was asked for', async () => {
      const { api, emit } = host();
      open(api, ['a']);
      await userEvent.click(await screen.findByRole('button', { name: 'Check 1 chapter' }));
      await screen.findByRole('region', { name: 'Check activity' });
      emit({
        runId: 'run-1',
        phase: 'running',
        percent: 90,
        activity: activity({ model: 'large-v3-turbo', workers: 1, busy: 0, total: 0, done: 0, final: true, reasons: [] }),
      });
      await waitFor(() => expect(figure('Looked again')).toMatch(/^Looked again: None\./));
      emit({ runId: 'run-1', phase: 'running', percent: 91, activity: activity(undefined) });
      await waitFor(() => expect(figure('Looked again')).toMatch(/^Looked again: Off\./));
    });
  });

  describe('several chapters at once', () => {
    beforeEach(() => vi.stubGlobal('navigator', { ...navigator, hardwareConcurrency: 8 }));
    afterEach(() => vi.unstubAllGlobals());

    it('starts as many as the choice names together and the next as each ends, every start naming the same number', async () => {
      const { api, starts, sent, emit } = host();
      open(api, ['a', 'b', 'c']);
      await userEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Chapters at once' }), '2');
      expect(screen.getByText(/Up to 2 chapters at once\./)).toBeTruthy();
      await userEvent.click(screen.getByRole('button', { name: 'Check 3 chapters' }));
      await waitFor(() => expect(starts.map((start) => start.id)).toEqual(['a', 'b']));
      expect(sent.every((options) => options?.chapters === 2)).toBe(true);
      const bars = await screen.findAllByRole('progressbar');
      // One bar per chapter and the activity panel's overall bar.
      expect(bars).toHaveLength(4);
      expect(screen.getByRole('progressbar', { name: 'Overall progress' })).toBeTruthy();
      emit({ runId: 'run-2', phase: 'running', percent: 60 });
      emit({ runId: 'run-1', phase: 'running', percent: 20 });
      expect((await screen.findByRole('progressbar', { name: /Checking Chapter b/ })).getAttribute('aria-valuenow')).toBe('60');
      expect(screen.getByRole('progressbar', { name: /Checking Chapter a/ }).getAttribute('aria-valuenow')).toBe('20');
      expect(screen.getByRole('progressbar', { name: /Checking Chapter c/ }).getAttribute('aria-valuenow')).toBe('0');
      emit({ runId: 'run-2', phase: 'complete', percent: 100 });
      await waitFor(() => expect(starts.map((start) => start.id)).toEqual(['a', 'b', 'c']));
      expect(sent).toHaveLength(3);
    });

    it('does not offer chapters at once for a chapter alone and sends one chapter at a time by default', async () => {
      const { api, sent } = host();
      open(api, ['a', 'b']);
      await userEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
      expect(((await screen.findByRole('combobox', { name: 'Chapters at once' })) as HTMLSelectElement).value).toBe('1');
      await userEvent.click(screen.getByRole('button', { name: 'Check 2 chapters' }));
      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]?.chapters).toBe(1);
    });

    it('stop says how many chapters in progress stored nothing', async () => {
      const { api, starts, emit, results } = host();
      const { service } = open(api, ['a', 'b', 'c']);
      await userEvent.click(await screen.findByRole('button', { name: 'Advanced' }));
      await userEvent.selectOptions(await screen.findByRole('combobox', { name: 'Chapters at once' }), '2');
      await userEvent.click(screen.getByRole('button', { name: 'Check 3 chapters' }));
      await waitFor(() => expect(starts).toHaveLength(2));
      results.a = stored('current');
      emit({ runId: 'run-1', phase: 'complete', percent: 100 });
      await waitFor(() => expect(starts).toHaveLength(3));
      await userEvent.click(await screen.findByRole('button', { name: 'Stop checking' }));
      await waitFor(() => expect(service.getSnapshot().dialogs).toHaveLength(0));
      expect(toasts(service)).toEqual(['Stopped. 1 chapter finished and kept; the 2 in progress stored nothing.']);
    });
  });
});

// #5053: the saved project behind the recording is saved from the result itself, not by sending the narrator to the DAW.
describe('a check made from an older saved project', () => {
  const saved = { ok: true, changed: true, message: 'Saved the project.', undoSteps: 0 };
  async function shown(overrides: Partial<NarrationApi> = {}) {
    const save = vi.fn(async () => saved);
    const made = host({ dawCapabilities: async () => DAW_SETUPS.reaper, dawSaveProject: save, ...overrides });
    made.results.a = {
      chapterId: 'a',
      state: 'stale',
      reasons: [],
      basis: { label: 'Saved project', modifiedAt: '2026-12-30T10:00:00Z', stale: true },
    } as CoverageResult;
    const opened = open(made.api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Show result: Chapter a' }));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={made.api}>{children}</ApiProvider>;
    /** A save asked for elsewhere in the app, as Ctrl+S asks it. */
    const saveElsewhere = async () => {
      const other = renderHook(() => useSaveInDaw(() => {}), { wrapper });
      await act(async () => other.result.current.onSave());
      await act(async () => {});
    };
    return { ...made, ...opened, save, saveElsewhere, button: () => screen.findByRole('button', { name: /^Save in REAPER/ }) };
  }

  it('saves in the DAW from the result and then checks the chapter again', async () => {
    const { starts, save, button } = await shown();
    const press = await button();
    expect(press.textContent).toBe('Save in REAPER and check again');
    expect(press.hasAttribute('data-starts')).toBe(true);
    await userEvent.click(press);
    await waitFor(() => expect(starts).toEqual([{ id: 'a', model: 'small' }]));
    expect(save).toHaveBeenCalledOnce();
    const dialog = screen.getByRole('dialog', { name: 'Check recordings' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Save in REAPER/ })).toBeNull());
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('starts no check for a save made elsewhere, such as Ctrl+S', async () => {
    const { starts, save, button, saveElsewhere, results } = await shown();
    await button();
    // The save brings the saved project up to date, and the result on screen is read again to say so.
    results.a = { ...results.a!, basis: { ...results.a!.basis!, stale: false } };
    await saveElsewhere();
    expect(save).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(/older than the recorded audio/)).toBeNull());
    expect(starts).toEqual([]);
  });

  it('forgets the press when the save is refused, so a later save starts no check', async () => {
    const refusal = { ok: false, changed: false, message: 'REAPER is recording.', undoSteps: 0, refused: 'REAPER is recording.' };
    const dawSaveProject = vi.fn(async () => saved).mockResolvedValueOnce(refusal);
    const { starts, button, saveElsewhere } = await shown({ dawSaveProject });
    await userEvent.click(await button());
    await waitFor(() => expect(dawSaveProject).toHaveBeenCalledOnce());
    await saveElsewhere();
    expect(dawSaveProject).toHaveBeenCalledTimes(2);
    expect(starts).toEqual([]);
  });

  it('only saves where a check cannot be started', async () => {
    const off = {
      ...DAW_SETUPS.reaper,
      capabilities: { ...DAW_SETUPS.reaper.capabilities, review: { level: 'planned' as const, available: false, message: 'No check here.' } },
    };
    const { starts, save } = await shown({ dawCapabilities: async () => off as unknown as DawCapabilities });
    const press = await screen.findByRole('button', { name: 'Save in REAPER' });
    expect(press.hasAttribute('data-starts')).toBe(false);
    await userEvent.click(press);
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(starts).toEqual([]);
  });

  it('says nothing about saving in the DAW until the DAW has said what it can do', async () => {
    await shown({ dawCapabilities: () => new Promise<DawCapabilities>(() => {}) });
    expect(await screen.findByText('The saved file is older than the recorded audio.')).toBeTruthy();
    expect(screen.queryByText(/save the project in your DAW/)).toBeNull();
  });

  it('offers the save for a saved project file that cannot be read, and reads the result again', async () => {
    const save = vi.fn(async () => saved);
    const made = host({ dawCapabilities: async () => DAW_SETUPS.reaper, dawSaveProject: save });
    made.results.a = { chapterId: 'a', state: 'stale', reasons: ['project_unreadable'] } as CoverageResult;
    open(made.api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Show result: Chapter a' }));
    expect(await screen.findByText('The saved REAPER project file could not be read.')).toBeTruthy();
    made.results.a = never('a');
    await userEvent.click(screen.getByRole('button', { name: 'Save in REAPER' }));
    await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull());
    expect(save).toHaveBeenCalledOnce();
    expect(made.starts).toEqual([]);
  });

  it('keeps the whole sentence and offers no save where the DAW cannot save from the app', async () => {
    const capabilities = Object.fromEntries(Object.entries(DAW_SETUPS.reaper.capabilities).filter(([key]) => key !== 'save_project'));
    const made = host({ dawCapabilities: async () => ({ ...DAW_SETUPS.reaper, capabilities }) as DawCapabilities });
    made.results.a = { chapterId: 'a', state: 'stale', reasons: ['project_unreadable'] } as CoverageResult;
    open(made.api, ['a']);
    await userEvent.click(await screen.findByRole('button', { name: 'Show result: Chapter a' }));
    expect(await screen.findByText(COVERAGE_REASON_TEXT.project_unreadable)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Save in/ })).toBeNull();
  });
});
