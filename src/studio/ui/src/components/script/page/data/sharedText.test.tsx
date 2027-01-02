// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import { createMockApi } from '../../../../api/mockApi';
import { readChapterText } from '../../../../studio/readChapterText';
import { StudioProvider, useStoreHandle } from '../../../../studio/StudioProvider';
import { useParagraphs } from './useScriptData';

afterEach(cleanup);

async function setup() {
  const api = createMockApi();
  const { chapters } = await api.manuscriptChapters();
  const chapterId = chapters[1]!.id;
  const read = vi.spyOn(api, 'manuscriptParagraphs');
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <StudioProvider>{children}</StudioProvider>
    </ApiProvider>
  );
  return { api, chapterId, read, Wrapper };
}

describe('the Script page takes a chapter’s text from the store (#3658)', () => {
  it('reads nothing for a chapter another page has read', async () => {
    const { api, chapterId, read, Wrapper } = await setup();
    const { result, rerender } = renderHook(({ id }) => ({ store: useStoreHandle(), text: useParagraphs(id) }), {
      wrapper: Wrapper,
      initialProps: { id: '' },
    });
    await act(() => readChapterText(result.current.store, api, chapterId));
    read.mockClear();
    rerender({ id: chapterId });
    await waitFor(() => expect(result.current.text.status).toBe('ready'));
    expect(read).not.toHaveBeenCalledWith(chapterId);
  });

  it('holds what it reads for the next page, and asks the host on a Retry', async () => {
    const { api, chapterId, read, Wrapper } = await setup();
    const { result } = renderHook(() => ({ store: useStoreHandle(), text: useParagraphs(chapterId) }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.text.status).toBe('ready'));
    await act(() => readChapterText(result.current.store, api, chapterId));
    expect(read.mock.calls.filter(([id]) => id === chapterId)).toHaveLength(1);
    await act(async () => void result.current.text.retry());
    await waitFor(() => expect(read.mock.calls.filter(([id]) => id === chapterId)).toHaveLength(2));
  });
});
