// @vitest-environment jsdom
// The chapter-kind write (Restore, Remove from recording) is a write this page made that no event announces: the list is read after it with `afterWrite`, so a
// read of the chapters that began before the write cannot be the answer (#4202). Without it a Restore shows the list as it was until the next event.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { StudioProvider, useStoreHandle } from '../../studio/StudioProvider';
import { useChapterTools } from './useChapterTools';

afterEach(cleanup);

function Harness({ onStore }: { onStore: (store: ReturnType<typeof useStoreHandle>) => void }) {
  onStore(useStoreHandle());
  const tools = useChapterTools({
    rows: [],
    credits: { retry: async () => {} },
    notify: () => {},
    go: (() => {}) as never,
    active: true,
    refreshKey: 'k',
    onChanged: () => {},
    daw: { name: 'REAPER' },
  });
  return <>{tools.panels}</>;
}

describe('useChapterTools reads the chapter list after a write with afterWrite', () => {
  it('Restore reloads the list as a read that began after the write', async () => {
    const api = createMockApi();
    const original = api.manuscriptChapters.bind(api);
    vi.spyOn(api, 'manuscriptChapters').mockImplementation(async () => {
      const list = await original();
      return {
        ...list,
        chapters: list.chapters.map((chapter, i) => (i === 0 ? { ...chapter, contentKind: 'reference' as const, removedFromRecording: true } : chapter)),
      };
    });
    vi.spyOn(api, 'manuscriptSetChapterKind').mockImplementation(
      async (chapterId: string) => ({ chapter: { id: chapterId, title: 'One' }, previousKind: 'reference' }) as never,
    );
    let store: ReturnType<typeof useStoreHandle> | undefined;
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <Harness onStore={(handle) => (store = handle)} />
        </StudioProvider>
      </ApiProvider>,
    );
    const restore = await screen.findByRole('button', { name: 'Restore' });
    const load = vi.spyOn(store!, 'load');
    fireEvent.click(restore);
    await waitFor(() => expect(load).toHaveBeenCalled());
    expect(load).toHaveBeenCalledWith('chapters', expect.objectContaining({ afterWrite: true }));
  });
});
