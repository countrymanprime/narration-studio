// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { readChapterText } from '../../studio/readChapterText';
import { StudioProvider, useStoreHandle } from '../../studio/StudioProvider';
import { useTeleprompterSession } from './useTeleprompterSession';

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
  const booth = () =>
    renderHook(({ id }) => ({ store: useStoreHandle(), session: useTeleprompterSession({ chapterId: id, chapter: undefined, migrateLegacyDevice: false }) }), {
      wrapper: Wrapper,
      initialProps: { id: '' },
    });
  const reads = () => read.mock.calls.filter(([id]) => id === chapterId).length;
  return { api, chapterId, read, reads, booth };
}

describe('the Booth takes a chapter’s text from the store (#3658)', () => {
  it('reads nothing for a chapter another page has read', async () => {
    const { api, chapterId, reads, booth } = await setup();
    const { result, rerender } = booth();
    await act(() => readChapterText(result.current.store, api, chapterId));
    rerender({ id: chapterId });
    await waitFor(() => expect(result.current.session.paragraphs).toBeDefined());
    expect(reads()).toBe(1);
  });

  it('asks the host on a Retry, and takes the shared text again for the next chapter', async () => {
    const { api, chapterId, read, reads, booth } = await setup();
    const other = (await api.manuscriptChapters()).chapters[2]!.id;
    read.mockRejectedValueOnce(new Error('The manuscript could not be read.'));
    const { result, rerender } = booth();
    rerender({ id: chapterId });
    await waitFor(() => expect(result.current.session.textError).toBe('The manuscript could not be read.'));
    act(() => void result.current.session.retryText());
    await waitFor(() => expect(result.current.session.paragraphs).toBeDefined());
    expect(reads()).toBe(2);
    await act(() => readChapterText(result.current.store, api, other));
    read.mockClear();
    rerender({ id: other });
    await waitFor(() => expect(result.current.session.paragraphs).toBeDefined());
    expect(read).not.toHaveBeenCalled();
  });
});
