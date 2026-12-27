import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import { ApiProvider } from '../../api/ApiContext';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';

import { createMockApi } from '../../api/mockApi';
import type { CoverageResult, CoverageStartResult } from '../../api/contracts/coverage';
import type { ManuscriptChapter } from '../../api/contracts/manuscript';
import type { NarrationApi } from '../../types';
import { CheckRecordingsDialog } from './CheckRecordingsDialog';
import { chaptersOf } from '../../api/chaptersOf';

// The Check recordings dialog body (docs/research/mockups/research-mock/src/pages/pickups/CheckRecordings.tsx), the app's one recording check:
// every page's entry opens it through `openCheckRecordings`.
const chapter = (index: number, extra: Partial<ManuscriptChapter> = {}): ManuscriptChapter => ({
  id: `c${index}`,
  title: `Chapter ${index}`,
  index,
  wordCount: 2400,
  status: 'recording',
  recordedSeconds: 900 + index * 60,
  ...extra,
});
const chapters = [chapter(1), chapter(2), chapter(3), chapter(4, { recordedSeconds: undefined, recordedFraction: 0.4 }), chapter(5, { recordedSeconds: 0 })];
const stored = (state: CoverageResult['state'], gaps: number, unfinished: { start: number; end: number }): CoverageResult =>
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
const results: Record<string, CoverageResult> = { c1: stored('current', 2, { start: 0, end: 2 }), c2: stored('stale', 0, { start: 0, end: 0 }) };
const engines = {
  default: 'small',
  defaults: { recheck: false, recheckModel: 'large', recheckBelow: 0.5, workers: 0, chunkSeconds: 300, overlapSeconds: 6, chapters: 1 },
  engines: [
    { id: 'tiny', label: 'Whisper tiny', family: 'whisper' as const, installState: 'installed' as const },
    { id: 'small', label: 'Whisper small', family: 'whisper' as const, installState: 'installed' as const },
    { id: 'large', label: 'Whisper large', family: 'whisper' as const, installState: 'not_installed' as const },
  ],
};
const running = (id: string): CoverageStartResult => ({
  status: 'started',
  state: { runId: `run-${id}`, chapterId: id, phase: 'running', percent: 37, message: 'Transcribing' },
});

const host = (overrides: Partial<NarrationApi> = {}) =>
  createMockApi({
    manuscriptChapters: async () => chaptersOf(chapters),
    coverageEngines: async () => engines,
    coverageResult: async (id) => results[id] ?? { chapterId: id, state: 'never', reasons: [] },
    subscribeCoverage: () => () => undefined,
    ...overrides,
  });

const meta = {
  title: 'RecordingCheck/CheckRecordingsDialog',
  component: CheckRecordingsDialog,
  args: { preselected: ['c1', 'c2'], close: () => undefined },
  decorators: [
    (Story, { parameters }) => (
      <MemoryRouter>
        <ApiProvider api={parameters.api}>
          <ChapterTrackStateProvider projectFolder="C:/Audio" enabled notify={() => {}}>
            <div className="max-w-[60rem] bg-[var(--bg)] p-4">
              <Story />
            </div>
          </ChapterTrackStateProvider>
        </ApiProvider>
      </MemoryRouter>
    ),
  ],
} satisfies Meta<typeof CheckRecordingsDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const IdleWithStates: Story = {
  parameters: { api: host() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('small · 2 lines to redo · read 4 of 6 paragraphs')).toBeTruthy();
    await expect(canvas.getByRole('button', { name: 'Check 2 chapters' })).toBeTruthy();
  },
};

export const RunningTwoChapters: Story = {
  parameters: { api: host({ coverageStart: async (id) => running(id) }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    (await canvas.findByRole('button', { name: 'Check 2 chapters' })).click();
    await expect(await canvas.findByRole('button', { name: 'Stop checking' })).toBeTruthy();
    // One bar per chapter and the activity panel's overall bar.
    await expect(canvas.getAllByRole('progressbar')).toHaveLength(3);
  },
};

export const RefusedChapter: Story = {
  args: { preselected: ['c1'] },
  parameters: {
    api: host({ coverageStart: async () => ({ status: 'refused', reason: 'unmapped', message: 'Link a REAPER track to this chapter first.' }) }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    (await canvas.findByRole('button', { name: 'Check 1 chapter' })).click();
    // The reason in plain words, and the chapter-track link made right in the row.
    await expect(await canvas.findByText('The recording could not be checked')).toBeTruthy();
    await expect(await canvas.findByRole('combobox', { name: /^Track for Chapter 1/ })).toBeTruthy();
  },
};

/** A credits check: the credits are chapters of the list, offered ticked when asked for even with no recording measured. */
export const CreditsRowChapter: Story = {
  args: { preselected: ['credits-opening'] },
  parameters: {
    api: host({
      manuscriptChapters: async () =>
        chaptersOf([{ id: 'credits-opening', title: 'Opening credits', index: -2, wordCount: 0, status: 'recording', isCredits: true }, ...chapters]),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('checkbox', { name: /Opening credits/ })).toBeTruthy();
    await expect(canvas.getByRole('button', { name: 'Check 1 chapter' })).toBeTruthy();
  },
};

export const NoRecordedChapters: Story = {
  args: { preselected: [] },
  parameters: { api: host({ manuscriptChapters: async () => chaptersOf([chapter(5, { recordedSeconds: 0 })]) }) },
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByText('No chapter has a recording to check yet.')).toBeTruthy();
  },
};

export const SecondLookWithParallelChunks: Story = {
  parameters: {
    api: host({
      coverageEngines: async () => ({
        ...engines,
        default: 'tiny',
        defaults: { recheck: true, recheckModel: 'small', recheckBelow: 0.4, workers: 4, chunkSeconds: 600, overlapSeconds: 10, chapters: 2 },
      }),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      await canvas.findByText(
        'Whisper tiny, in 10 min pieces, 4 at once. Up to 2 chapters at once. Then Whisper small looks again at what is missing and words less certain than 40%.',
      ),
    ).toBeTruthy();
    await expect(canvas.getByRole('combobox', { name: 'Larger model' })).toBeTruthy();
  },
};

export const WholeRecording: Story = {
  parameters: { api: host() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Advanced' }));
    await userEvent.click(canvas.getByRole('checkbox', { name: /Do not cut recordings into pieces/ }));
    const chunk = canvas.getByRole('combobox', { name: 'Piece length' }) as HTMLSelectElement;
    await expect(chunk.disabled).toBe(true);
    await expect(chunk.selectedOptions[0].textContent).toBe('Each file whole');
  },
};

export const ChunkLengthSettingsDoNotOffer: Story = {
  parameters: {
    api: host({ coverageEngines: async () => ({ ...engines, defaults: { ...engines.defaults, chunkSeconds: 240 } }) }),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Advanced' }));
    const chunk = within(canvasElement).getByRole('combobox', { name: 'Piece length' }) as HTMLSelectElement;
    await expect(chunk.value).toBe('240');
  },
};
