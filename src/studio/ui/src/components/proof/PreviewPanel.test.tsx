// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PreviewPanel } from './PreviewPanel';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { providedCommands } from '../../input/commandProviders';
import type { Bootstrap, ManuscriptChapter, PinnedPreview, PreviewCandidate, PreviewResult } from '../../types';
import { chaptersOf } from '../../api/chaptersOf';
import type { ChapterWithLines } from '../../api/contracts/manuscript';

afterEach(cleanup);

const CHAPTER: ChapterWithLines = {
  id: 'chapter-1',
  title: 'Chapter One',
  index: 0,
  wordCount: 800,
  status: 'not_started',
  paragraphIds: [
    { id: 'p-1', index: 10 },
    { id: 'p-2', index: 11 },
    { id: 'p-3', index: 12 },
  ],
};

const CANDIDATE: PreviewCandidate = {
  chapterId: 'chapter-1',
  chapterTitle: 'Chapter One',
  paragraphIds: ['p-1', 'p-2', 'p-3'],
  wordCount: 780,
  estimatedSeconds: 302,
  shorter: false,
  reasons: ['Mixes narration and dialogue (33% of paragraphs have dialogue).', 'Starts and ends on paragraph boundaries.'],
  warnings: [],
};

function apiWith(result: PreviewResult, chapters: ManuscriptChapter[] = [CHAPTER]) {
  return createMockApi({
    previewCandidates: () => Promise.resolve(result),
    manuscriptChapters: () => Promise.resolve(chaptersOf(chapters)),
    manuscriptParagraphIds: () => Promise.resolve({ [CHAPTER.id]: CHAPTER.paragraphIds! }),
  });
}

/** The panel's no-manuscript state links to Production, so it is drawn inside a router. */
const renderInRouter = (ui: ReactElement) => render(ui, { wrapper: MemoryRouter });

describe('PreviewPanel', () => {
  it('shows a computing message while the read is in flight', async () => {
    const hang = vi.fn(() => new Promise<PreviewResult>(() => {}));
    renderInRouter(
      <ApiProvider api={createMockApi({ previewCandidates: hang })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    expect(screen.getByRole('status').textContent).toMatch(/computing/i);
  });

  it('says so when there is no manuscript', async () => {
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'no_manuscript', candidates: [] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByText(/import a manuscript/i);
  });

  it('says so when nothing is eligible', async () => {
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'nothing_eligible', candidates: [] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByText(/no eligible text/i);
  });

  it('lists each candidate with its chapter, paragraph range, length, word count and reasons', async () => {
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'ok', candidates: [CANDIDATE] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByText('Chapter One');
    screen.getByText('1–3');
    await screen.findByText('~5:02');
    screen.getByText('780');
    screen.getByText(/Mixes narration and dialogue/);
  });

  // #3735: the narrator's own pace, chosen on Production, is the rate here too, not the host's standard one.
  it('works out a passage length at the measured pace once it is the chosen basis', async () => {
    const measured = [1, 2, 3].map((n) => ({ ...CHAPTER, id: `chapter-${n}`, wordCount: 6000, recordedSeconds: 1800 }));
    const api = apiWith({ outcome: 'ok', candidates: [CANDIDATE] }, measured);
    const plan = await api.productionPlan();
    api.productionPlan = async () => ({ ...plan, rateBasis: 'own' });
    renderInRouter(
      <ApiProvider api={api}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    // 18,000 words in 1.5 hours is 12,000 an hour: 780 words are 3:54.
    await screen.findByText('~3:54');
  });

  it('leaves the length and its brackets out of the pinned passage and a copy until the plan is read', async () => {
    const api = apiWith({ outcome: 'ok', candidates: [CANDIDATE] });
    api.productionPlan = () => new Promise(() => {});
    api.previewPin = () =>
      Promise.resolve({
        present: true,
        stale: false,
        candidate: CANDIDATE,
        canExtendStart: false,
        canShrinkStart: true,
        canExtendEnd: true,
        canShrinkEnd: true,
      });
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderInRouter(
      <ApiProvider api={api}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    // The pinned line ends at its paragraphs: no "( )".
    const pinned = await screen.findByText(/^Chapter One, paragraphs 1 to 3/);
    expect(pinned.textContent).toBe('Chapter One, paragraphs 1 to 3');
    fireEvent.click(await screen.findByRole('button', { name: /copy range and length for chapter one/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Chapter One, paragraphs 1 to 3'));
  });

  it('shows a warning in text and an icon, never by colour alone', async () => {
    const warned: PreviewCandidate = { ...CANDIDATE, shorter: true, warnings: ['This chapter is shorter than the target length even in full.'] };
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'ok', candidates: [warned] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    const warning = await screen.findByText(/shorter than the target length/);
    // The icon sits beside the words - the words carry the meaning on their own (WCAG 1.4.1).
    expect(warning.closest('li')?.querySelector('svg')).toBeTruthy();
  });

  it('opens a candidate in the reader at its first paragraph', async () => {
    const goToManuscript = vi.fn();
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'ok', candidates: [CANDIDATE] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={goToManuscript} />
      </ApiProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /open chapter one in the manuscript reader/i }));
    expect(goToManuscript).toHaveBeenCalledWith('chapter-1', 10);
  });

  it('copies the range and length, then shows it was copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderInRouter(
      <ApiProvider api={apiWith({ outcome: 'ok', candidates: [CANDIDATE] })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    const copy = await screen.findByRole('button', { name: /copy range and length for chapter one/i });

    vi.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.click(copy);
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(writeText).toHaveBeenCalledWith('Chapter One, paragraphs 1 to 3 (~5:02)');
      screen.getByRole('button', { name: /^copied$/i });

      act(() => vi.advanceTimersByTime(2000));
      screen.getByRole('button', { name: /copy range and length for chapter one/i });
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a failed read instead of an unhandled rejection', async () => {
    renderInRouter(
      <ApiProvider api={createMockApi({ previewCandidates: () => Promise.reject(new Error('the host is busy')) })}>
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/the host is busy/);
  });
});

describe('PreviewPanel pin and adjust', () => {
  const NOT_PINNED: PinnedPreview = { present: false, stale: false, canExtendStart: false, canShrinkStart: false, canExtendEnd: false, canShrinkEnd: false };

  const PINNED: PinnedPreview = {
    present: true,
    stale: false,
    candidate: CANDIDATE,
    pinnedAt: '2026-09-27T12:00:00.000Z',
    canExtendStart: false,
    canShrinkStart: true,
    canExtendEnd: true,
    canShrinkEnd: true,
  };

  it('pins a candidate, showing the pinned section and switching the row to Unpin', async () => {
    const previewPinSet = vi.fn().mockResolvedValue(PINNED);
    renderInRouter(
      <ApiProvider
        api={createMockApi({
          previewCandidates: () => Promise.resolve({ outcome: 'ok', candidates: [CANDIDATE] }),
          manuscriptChapters: () => Promise.resolve(chaptersOf([CHAPTER])),
          previewPin: () => Promise.resolve(NOT_PINNED),
          previewPinSet,
        })}
      >
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    const pin = await screen.findByRole('button', { name: /pin chapter one as the preview to keep/i });
    fireEvent.click(pin);
    expect(previewPinSet).toHaveBeenCalledWith('chapter-1', ['p-1', 'p-2', 'p-3']);
    await screen.findByText('Pinned preview');
    await screen.findByRole('button', { name: /^unpin chapter one$/i });
  });

  it('shows the pinned window, its stale reason with text and an icon, and clears it', async () => {
    const staleReason: PinnedPreview = { ...PINNED, stale: true, staleReason: 'text_changed' };
    const previewPinClear = vi.fn().mockResolvedValue(NOT_PINNED);
    renderInRouter(
      <ApiProvider
        api={createMockApi({
          previewCandidates: () => Promise.resolve({ outcome: 'ok', candidates: [CANDIDATE] }),
          manuscriptChapters: () => Promise.resolve(chaptersOf([CHAPTER])),
          previewPin: () => Promise.resolve(staleReason),
          previewPinClear,
        })}
      >
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    const warning = await screen.findByText(/manuscript text under this pin has changed/i);
    // The icon sits beside the words - the words carry the meaning on their own (WCAG 1.4.1).
    expect(warning.closest('p')?.querySelector('svg')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /clear the pinned preview/i }));
    expect(previewPinClear).toHaveBeenCalled();
    await screen.findByRole('button', { name: /pin chapter one as the preview to keep/i });
  });

  it('a paragraph_missing pin shows no candidate, only the stale message and a clear action', async () => {
    const missing: PinnedPreview = {
      present: true,
      stale: true,
      staleReason: 'paragraph_missing',
      canExtendStart: false,
      canShrinkStart: false,
      canExtendEnd: false,
      canShrinkEnd: false,
    };
    renderInRouter(
      <ApiProvider
        api={createMockApi({
          previewCandidates: () => Promise.resolve({ outcome: 'ok', candidates: [] }),
          manuscriptChapters: () => Promise.resolve(chaptersOf([])),
          previewPin: () => Promise.resolve(missing),
        })}
      >
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByText(/no longer in the manuscript/i);
    expect(screen.queryByText(/paragraphs 1 to 3/)).toBeNull();
  });

  it('extends and shrinks the pinned range by one paragraph', async () => {
    const previewPinAdjust = vi.fn().mockResolvedValue({ ...PINNED, canExtendEnd: false });
    renderInRouter(
      <ApiProvider
        api={createMockApi({
          previewCandidates: () => Promise.resolve({ outcome: 'ok', candidates: [CANDIDATE] }),
          manuscriptChapters: () => Promise.resolve(chaptersOf([CHAPTER])),
          previewPin: () => Promise.resolve(PINNED),
          previewPinAdjust,
        })}
      >
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /extend the end by one paragraph/i }));
    expect(previewPinAdjust).toHaveBeenCalledWith('end', true);

    // canExtendStart is false in PINNED: that edge's extend button is disabled but stays focusable (WCAG 1.4.13).
    const extendStart = screen.getByRole('button', { name: /extend the start by one paragraph/i });
    fireEvent.click(extendStart);
    expect(previewPinAdjust).toHaveBeenCalledTimes(1);
  });

  it('reports a failed pin action without crashing', async () => {
    const notify = vi.fn();
    renderInRouter(
      <ApiProvider
        api={createMockApi({
          previewCandidates: () => Promise.resolve({ outcome: 'ok', candidates: [CANDIDATE] }),
          manuscriptChapters: () => Promise.resolve(chaptersOf([CHAPTER])),
          previewPin: () => Promise.resolve(NOT_PINNED),
          previewPinSet: () => Promise.reject(new Error('a pin needs at least one paragraph')),
        })}
      >
        <PreviewPanel notify={notify} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: /pin chapter one as the preview to keep/i }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringMatching(/a pin needs at least one paragraph/), 'error'));
  });

  it('offers its options from the jump menu and reads the candidates again when one is saved', async () => {
    const read = vi.fn(() => Promise.resolve({ outcome: 'ok', candidates: [CANDIDATE] } as PreviewResult));
    const save = vi.fn(async () => ({}) as Bootstrap);
    renderInRouter(
      <ApiProvider
        api={createMockApi({ previewCandidates: read, manuscriptChapters: () => Promise.resolve(chaptersOf([CHAPTER])), saveSettings: save } as Parameters<
          typeof createMockApi
        >[0])}
      >
        <PreviewPanel notify={vi.fn()} goToManuscript={vi.fn()} />
      </ApiProvider>,
    );
    await screen.findByRole('table', { name: 'Preview candidates' });
    expect(read).toHaveBeenCalledTimes(1);
    act(() =>
      providedCommands()
        .find((command) => command.label === 'Open Preview options')!
        .run(),
    );
    fireEvent.change(await screen.findByRole('combobox', { name: 'Preset' }), { target: { value: 'spot_check' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith('Preview', 'project', { preset: 'spot_check' }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });
});
