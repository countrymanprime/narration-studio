// @vitest-environment jsdom
// #4090 item 8: the narrator's check outlives its dialog. Closing it mid-run keeps the run going (waiting chapters still start), shows progress on the
// page, and reopening shows the run; a page loaded mid-run finds it on the host.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { chaptersOf } from '../../api/chaptersOf';
import type { CoverageEngines, CoverageState } from '../../api/contracts/coverage';
import type { ManuscriptChapter } from '../../api/contracts/manuscript';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import type { NarrationApi } from '../../types';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { BackgroundChecks } from './background/BackgroundChecks';
import { openCheckRecordings } from './openCheckRecordings';

afterEach(() => {
  act(() => void overlay.getSnapshot().toasts.forEach((t) => overlay.dismissToast(t.id)));
  cleanup();
});

const chapter = (id: string): ManuscriptChapter => ({ id, title: `Chapter ${id}`, index: 1, wordCount: 100, status: 'recording', recordedSeconds: 600 });
const engines: CoverageEngines = {
  default: 'small',
  defaults: { recheck: false, recheckModel: 'small', recheckBelow: 0.5, workers: 0, chunkSeconds: 300, overlapSeconds: 6, chapters: 1 },
  engines: [{ id: 'small', label: 'Whisper small', family: 'whisper', installState: 'installed' }],
};

function host(state?: CoverageState) {
  const listeners = new Set<(s: CoverageState) => void>();
  const starts: string[] = [];
  let cancelled = 0;
  const api = createMockApi({
    manuscriptChapters: async () => chaptersOf([chapter('a'), chapter('b')]),
    coverageEngines: async () => engines,
    coverageResult: async (id) => ({ chapterId: id, state: 'never', reasons: [] }),
    coverageState: async () => state ?? { runId: '', phase: 'idle', percent: 0, message: '' },
    subscribeCoverage: (onUpdate) => {
      listeners.add(onUpdate);
      return () => void listeners.delete(onUpdate);
    },
    coverageStart: async (id) => {
      starts.push(id);
      return { status: 'started', state: { runId: `run-${id}`, chapterId: id, phase: 'running', percent: 0, message: '' } };
    },
    coverageCancel: async () => void (cancelled += 1),
  });
  const emit = (next: Partial<CoverageState> & { runId: string; phase: CoverageState['phase'] }) =>
    act(async () => listeners.forEach((l) => l({ percent: 0, message: '', ...next })));
  return { api, starts, emit, cancels: () => cancelled };
}

const page = (api: NarrationApi) =>
  render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <BackgroundChecks chapterSync={undefined} />
        </ChapterTrackStateProvider>
        <OverlayProvider service={overlay} />
      </ApiProvider>
    </MemoryRouter>,
  );

const corner = () => screen.queryByRole('region', { name: 'Recording check' });
const dialog = () => screen.findByRole('dialog', { name: 'Check recordings' });

describe('a check outlives its dialog (#4090)', () => {
  it('goes on when the dialog is closed, shows on the page, starts the chapter that waited, is there on reopening, and says when it ends', async () => {
    const h = host();
    page(h.api);
    const ended = vi.fn();
    act(() => void openCheckRecordings(['a', 'b'], { onClosed: ended }));
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Check 2 chapters' }));
    expect(corner()).toBeNull();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    expect(ended).toHaveBeenCalledTimes(1);
    await h.emit({ runId: 'run-a', phase: 'running', percent: 40 });
    expect(corner()!.textContent).toContain('0 of 2 checked');
    expect(within(corner()!).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('20');
    await h.emit({ runId: 'run-a', phase: 'complete' });
    expect(h.starts).toEqual(['a', 'b']);
    await userEvent.click(within(corner()!).getByRole('button', { name: 'Show' }));
    expect(within(await dialog()).getByRole('button', { name: 'Stop checking' })).toBeTruthy();
    expect(corner()).toBeNull();
    await userEvent.click(within(await dialog()).getByRole('button', { name: 'Close' }));
    await h.emit({ runId: 'run-b', phase: 'complete' });
    expect(corner()).toBeNull();
    expect(
      overlay
        .getSnapshot()
        .toasts.map((t) => t.text)
        .join(' '),
    ).toContain('Checked 2 chapters');
  });

  it('is found again after a page load, and stopped from the page', async () => {
    const h = host({ runId: 'run-a', chapterId: 'a', phase: 'running', percent: 30, message: '' });
    page(h.api);
    const found = await screen.findByRole('region', { name: 'Recording check' });
    expect(within(found).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('30');
    await userEvent.click(within(found).getByRole('button', { name: 'Stop checking' }));
    expect(h.cancels()).toBe(1);
    expect(h.starts).toEqual([]);
    expect(corner()).toBeNull();
  });
});
