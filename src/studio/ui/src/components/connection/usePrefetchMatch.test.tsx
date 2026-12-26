// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { ChapterTrackStateProvider } from '../chapterTracks/ChapterTrackState';
import { cachedMatch, forgetMatches } from './chapterMatchCache';
import { usePrefetchMatch } from './usePrefetchMatch';

afterEach(() => {
  cleanup();
  forgetMatches();
});

describe('usePrefetchMatch', () => {
  it('reads ahead again once what it read is dropped (#3732)', async () => {
    const api = createMockApi();
    const id = (await api.manuscriptChapters()).chapters[2]!.id;
    const read = vi.spyOn(api, 'chapterTrackMatch');
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          {children}
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    renderHook(() => usePrefetchMatch(id, false), { wrapper });
    await waitFor(() => expect(cachedMatch('C:/Projects/Alice', id)).toBeDefined());
    expect(read).toHaveBeenCalledTimes(1);
    act(() => forgetMatches());
    await waitFor(() => expect(cachedMatch('C:/Projects/Alice', id)).toBeDefined());
    expect(read).toHaveBeenCalledTimes(2);
  });
});
