// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import { createMockApi } from '../api/mockApi';
import { useMissingSpeakers } from '../components/engine/useMissingSpeakers';
import { useParagraphsAround } from '../components/proof/around/useParagraphsAround';
import { MANUSCRIPT_CHANGED } from './slots';
import { readChapterText } from './readChapterText';
import { StudioProvider, useStoreHandle } from './StudioProvider';

afterEach(cleanup);

async function setup() {
  const api = createMockApi();
  const { chapters } = await api.manuscriptChapters();
  const texts = await Promise.all(chapters.map(async (row) => ({ chapter: row, lines: await api.manuscriptParagraphs(row.id) })));
  const { chapter, lines } = texts.find((text) => text.lines.length > 0)!;
  const first = lines[0];
  const read = vi.spyOn(api, 'manuscriptParagraphs');
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <StudioProvider>{children}</StudioProvider>
    </ApiProvider>
  );
  return { api, chapterId: chapter.id, paragraphId: first!.id, read, Wrapper };
}

describe('readChapterText (#3658)', () => {
  it('reads a chapter once for Proof, the Voices card and a later reader', async () => {
    const { api, chapterId, paragraphId, read, Wrapper } = await setup();
    const { result } = renderHook(
      () => ({ around: useParagraphsAround(api, chapterId, paragraphId), missing: useMissingSpeakers(chapterId, []), store: useStoreHandle() }),
      { wrapper: Wrapper },
    );
    await waitFor(() => expect(result.current.around.around).toBeDefined());
    await act(() => readChapterText(result.current.store, api, chapterId));
    expect(read).toHaveBeenCalledTimes(1);
  });

  // A read that takes real time, as the host's does: an answer in the same few microtasks hides which read a caller was given.
  const slowly = <T,>(value: T) => new Promise<T>((resolve) => setTimeout(() => resolve(value), 30));

  it('reads again after the manuscript changes, and answers the new text', async () => {
    const { api, chapterId, read, Wrapper } = await setup();
    const { result } = renderHook(() => useStoreHandle(), { wrapper: Wrapper });
    const before = await act(() => readChapterText(result.current, api, chapterId));
    read.mockImplementationOnce(() => slowly([{ ...before[0]!, text: 'Rewritten.' }]));
    act(() => result.current.publish(MANUSCRIPT_CHANGED));
    const after = await act(() => readChapterText(result.current, api, chapterId));
    expect(after.map((line) => line.text)).toEqual(['Rewritten.']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not answer from a read that began before a change, for a chapter not held yet', async () => {
    const { api, chapterId, read, Wrapper } = await setup();
    const [line] = await api.manuscriptParagraphs(chapterId);
    read.mockClear();
    read.mockImplementationOnce(() => slowly([{ ...line!, text: 'Old.' }])).mockImplementationOnce(() => slowly([{ ...line!, text: 'New.' }]));
    const { result } = renderHook(() => useStoreHandle(), { wrapper: Wrapper });
    const answer = await act(async () => {
      const first = readChapterText(result.current, api, chapterId);
      result.current.publish(MANUSCRIPT_CHANGED);
      const second = await readChapterText(result.current, api, chapterId);
      await first;
      return second;
    });
    expect(answer.map((row) => row.text)).toEqual(['New.']);
  });

  it('gives each reader its own list, so one that empties it leaves the next one whole', async () => {
    const { api, chapterId, Wrapper } = await setup();
    const { result } = renderHook(() => useStoreHandle(), { wrapper: Wrapper });
    const first = await act(() => readChapterText(result.current, api, chapterId));
    const count = first.length;
    first.splice(0);
    const second = await act(() => readChapterText(result.current, api, chapterId));
    expect(second).toHaveLength(count);
  });

  it('fails as the host failed, and asks again the next time', async () => {
    const { api, chapterId, read, Wrapper } = await setup();
    const { result } = renderHook(() => useStoreHandle(), { wrapper: Wrapper });
    read.mockRejectedValueOnce(new Error('The manuscript could not be read.'));
    await expect(act(() => readChapterText(result.current, api, chapterId))).rejects.toThrow('The manuscript could not be read.');
    await act(() => readChapterText(result.current, api, chapterId));
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('reads the port when there is no store', async () => {
    const { api, chapterId, read } = await setup();
    await readChapterText(null, api, chapterId);
    await readChapterText(null, api, chapterId);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
