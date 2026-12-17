// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { mockDocumentId } from '../../../api/mockHost/state';
import { ProjectTrackProviders } from '../../chapterTracks/ChapterTrackState';
import { seedTrackCopy } from '../../chapterTracks/seedTrackCopy';
import { readTrackCopy, writeTrackCopy } from '../../chapterTracks/trackCopy';
import { LINKS_UNREADABLE } from '../../chapterTracks/chapterLink';
import { READING_TRACKS } from '../../engine/destination';
import { noAudioFor, summarize } from '../model';
import { useChapterSource } from './useChapterSource';

// A page that never read the chapter links knows nothing of a chapter's link: with the copy holding only the tracks and the tracks read failing, or with no copy
// and the links read failing, it must not call the chapter unlinked, and it must stop saying it is reading (#4303).

const FOLDER = 'links-project';

function open(api: ReturnType<typeof createMockApi>, chapterId: string, renders?: ReturnType<typeof useChapterSource>[]) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <ProjectTrackProviders projectFolder={FOLDER} enabled notify={() => {}} documentId={mockDocumentId}>
        {children}
      </ProjectTrackProviders>
    </ApiProvider>
  );
  return renderHook(
    () => {
      const state = useChapterSource(chapterId, 'Chapter');
      renders?.push(state);
      return state;
    },
    { wrapper },
  );
}

describe('the Editing page with links it never read', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('does not call a chapter unlinked when the copy holds only the tracks and the tracks read fails', async () => {
    await seedTrackCopy(FOLDER);
    const copy = readTrackCopy(FOLDER, mockDocumentId)!;
    writeTrackCopy(FOLDER, { ...copy, links: undefined });
    const base = createMockApi();
    const chapterId = (await base.manuscriptChapters()).chapters[0].id;
    const api = createMockApi({
      tracksLive: async () => {
        throw new Error('REAPER went away');
      },
      chapterTrackMapList: () => new Promise(() => {}),
    });
    const { result } = open(api, chapterId);
    await waitFor(() => expect(result.current.source.status).toBe('ready'));
    const source = result.current.source;
    if (source.status !== 'ready') throw new Error('not ready');
    expect(['unlinked', 'missing']).not.toContain(source.read.audio.kind);
  });

  it('stops reading and says the links could not be read when their read fails and no copy stands in', async () => {
    const chapterId = (await createMockApi().manuscriptChapters()).chapters[0].id;
    const api = createMockApi({
      chapterTrackMapList: async () => {
        throw new Error('the links file is locked');
      },
      dawProjectState: async () => ({ savedAt: '', unsavedChanges: false, playState: 'stopped' as const, playPosition: 0 }),
    });
    const { result } = open(api, chapterId);
    await waitFor(() => {
      const source = result.current.source;
      expect(source.status === 'ready' && source.read.audio).toEqual({ kind: 'unreadable', reason: LINKS_UNREADABLE });
    });
  });

  it('says the links are unreadable after three answers for another document, marked as told so no banner repeats the toast', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const chapterId = (await createMockApi().manuscriptChapters()).chapters[0].id;
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-OLD' });
    const { result } = open(api, chapterId);
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    const source = result.current.source;
    expect(source.status === 'ready' && source.read.audio).toEqual({ kind: 'unreadable', reason: LINKS_UNREADABLE, told: true });
  });

  it('never renders the links-unreadable sentence before an answer or a real failure', async () => {
    const chapterId = (await createMockApi().manuscriptChapters()).chapters[0].id;
    const api = createMockApi({}, { voiceFolders: true });
    const renders: ReturnType<typeof useChapterSource>[] = [];
    const { result } = open(api, chapterId, renders);
    await waitFor(() => {
      const source = result.current.source;
      expect(source.status === 'ready' && source.read.audio.kind).not.toBe('reading');
    });
    const said = renders.map((r) => r.source).filter((source) => source.status === 'ready' && source.read.audio.kind === 'unreadable');
    expect(said).toEqual([]);
  });

  // The tools that need a word's audio (Add FX, Mute, Replace, Delete, Play) take their reason from `noAudioFor(summarize(doc, keys))`: while the chapter's items are out,
  // that reason is the reading one, never "There is no audio for these words." (#4303).
  it('says the tracks are being read, not that there is no audio, while the items of a chapter the copy knows are unread', async () => {
    await seedTrackCopy(FOLDER, { voiceFolders: true });
    const chapterId = readTrackCopy(FOLDER, mockDocumentId)!.links!.mappings[0]!.chapterId;
    const api = createMockApi({ tracksLive: () => new Promise(() => {}) }, { voiceFolders: true });
    const { result } = open(api, chapterId);
    await waitFor(() => expect(result.current.source.status).toBe('ready'));
    const source = result.current.source;
    if (source.status !== 'ready') throw new Error('not ready');
    expect(source.read.itemsRead.kind).toBe('reading');
    const keys = source.doc.items.map((item) => item.key);
    const summary = summarize(source.doc, keys, [], (sec) => sec);
    expect(noAudioFor(summary)).toBe(READING_TRACKS);
  });
});
