// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { useMissingSpeakers } from '../../engine/useMissingSpeakers';
import { readChapterText } from '../../../studio/readChapterText';
import { StudioProvider, useStoreHandle } from '../../../studio/StudioProvider';
import { useParagraphsAround } from './useParagraphsAround';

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

describe('one read of a chapter for its readers (#3658)', () => {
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
});
