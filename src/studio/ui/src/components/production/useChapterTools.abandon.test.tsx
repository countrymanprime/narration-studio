// @vitest-environment jsdom
// #4303: a links read the host never answers is given up after LIVE_TRACKS_ABANDON_MS and that is no news: the board's own read of the links (run when it opens and
// after each change) says nothing for it, as the shared state's own reads say nothing.
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { StudioProvider } from '../../studio/StudioProvider';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { LIVE_TRACKS_ABANDON_MS } from '../engine/useLiveTracks';
import { useChapterTools } from './useChapterTools';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Harness({ notify }: { notify: () => void }) {
  const tools = useChapterTools({
    rows: [],
    credits: { retry: async () => {} },
    notify,
    go: (() => {}) as never,
    active: true,
    refreshKey: 'k',
    onChanged: () => {},
    daw: { name: 'REAPER' },
  });
  return <>{tools.panels}</>;
}

describe('the board reads the chapter links through the shared state', () => {
  it('a links read abandoned after LIVE_TRACKS_ABANDON_MS raises no toast, from the board or the state', async () => {
    vi.useFakeTimers();
    const api = createMockApi({}, { voiceFolders: true });
    api.chapterTrackMapList = () => new Promise(() => {});
    api.chapterTrackLinks = () => new Promise(() => {});
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Harness notify={notify} />
          </ChapterTrackStateProvider>
        </StudioProvider>
      </ApiProvider>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1000);
    });
    expect(notify.mock.calls.filter((call) => call[1] === 'error')).toEqual([]);
  });
});
