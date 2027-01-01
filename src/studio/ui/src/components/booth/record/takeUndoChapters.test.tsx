// @vitest-environment jsdom
// The undo of a take reads the shared chapter list again with no Booth on screen (#5080): from another page, or after another chapter was
// opened, how far the chapter is recorded still comes down.
import { waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { withChapterListWrites } from '../../../api/chapterListWrites';
import { createMockApi } from '../../../api/mockApi';
import { recordedTakeCommand } from './takeCommand';
import { createSlots, createHostEvents } from '../../../studio/slots';
import { createStudioStore } from '../../../studio/store/createStudioStore';

describe('a take undone from anywhere', () => {
  it('reads the held chapter list again', async () => {
    const mock = createMockApi();
    const manuscriptChapters = vi.fn(mock.manuscriptChapters);
    const api = withChapterListWrites({ ...mock, manuscriptChapters, dawUndoLast: async () => ({ ok: true, changed: true, message: '', undoSteps: 0 }) });
    const store = createStudioStore({
      registry: createSlots(api, api),
      subscribe: createHostEvents({ subscribeJobEnded: () => () => {}, subscribeChapterSync: () => () => {} }),
    });
    const stop = store.start();
    await store.ensure('chapters');
    expect(manuscriptChapters).toHaveBeenCalledTimes(1);
    const take = recordedTakeCommand({
      daw: { undoLast: (kind, steps) => api.dawUndoLast(kind, steps) },
      result: { ok: true, changed: true, message: '', undoSteps: 1 },
      title: 'One',
    });
    await take.undo?.({ ok: true, changed: true, message: '', undoSteps: 1 });
    await waitFor(() => expect(manuscriptChapters).toHaveBeenCalledTimes(2));
    stop();
  });
});
