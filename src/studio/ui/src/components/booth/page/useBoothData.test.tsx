// @vitest-environment jsdom
import { act, render, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { StudioProvider, useStoreHandle } from '../../../studio/StudioProvider';
import { createMockApi } from '../../../api/mockApi';
import { createJournal } from '../../../studio/journal/createJournal';
import type { RecordedThrough } from '../../../api/contracts/manuscript';
import type { NarrationApi } from '../../../types';
import { CHAPTERS } from './testPage';
import { useBoothData } from './useBoothData';
import { chaptersOf } from '../../../api/chaptersOf';

const zero: RecordedThrough = { paragraphId: 'p2', word: 3, percent: 0, complete: false, source: 'booth', confident: true };

// T1 (qa delta): `recordedAt` pairs each chapter's `recordedThrough` with whether its track holds audio, from ONE read; `refreshRecorded` replaces the pairs together.
describe('useBoothData recordedAt', () => {
  it('after a take the audio flag comes from the same read as recordedThrough', async () => {
    const answer = { seconds: 0 };
    const api = {
      ...createMockApi(),
      manuscriptChapters: async () =>
        chaptersOf(CHAPTERS.map((chapter) => (chapter.id === 'c1' ? { ...chapter, recordedThrough: zero, recordedSeconds: answer.seconds } : chapter))),
    } as NarrationApi;
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result } = renderHook(() => useBoothData(null), { wrapper });
    await waitFor(() => expect(result.current.recordedAt['c1']).toEqual({ through: zero, audio: false }));
    answer.seconds = 12;
    act(() => void result.current.refreshRecorded());
    await waitFor(() => expect(result.current.recordedAt['c1']).toEqual({ through: zero, audio: true }));
    expect(result.current.recorded['c1']).toBe(result.current.recordedAt['c1']!.through);
  });
});

describe('useBoothData reads the chapter list from the store (#3658)', () => {
  const wrap =
    (api: NarrationApi) =>
    ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider>{children}</StudioProvider>
      </ApiProvider>
    );

  it('shares the list with the other readers (one read), and a take reads it again', async () => {
    const api = { ...createMockApi(), manuscriptChapters: async () => chaptersOf(CHAPTERS) } as NarrationApi;
    const read = vi.spyOn(api, 'manuscriptChapters');
    const { result } = renderHook(() => ({ data: useBoothData(null), store: useStoreHandle() }), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.data.chapters).toBeDefined());
    await act(async () => result.current.store.ensure('chapters'));
    expect(read).toHaveBeenCalledTimes(1);
    const load = vi.spyOn(result.current.store, 'load');
    act(() => void result.current.data.refreshRecorded());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
    // A take is a write no event may have announced yet: the read after it never takes one that began before it (#4202).
    expect(load).toHaveBeenCalledWith('chapters', expect.objectContaining({ afterWrite: true }));
  });

  it('shows the error with Retry when the list cannot be read, and the chapters once Retry reads it', async () => {
    let fail = true;
    const api = {
      ...createMockApi(),
      manuscriptChapters: async () => {
        if (fail) throw new Error('offline');
        return chaptersOf(CHAPTERS);
      },
    } as NarrationApi;
    const { result } = renderHook(() => useBoothData(null), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.error).not.toBe(''));
    fail = false;
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.chapters).toBeDefined());
    expect(result.current.error).toBe('');
  });

  it('a read the store dropped at a reset is read again, so the page opens on the project it is on and never on the one before', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let project: 'a' | 'b' = 'a';
    const api = {
      ...createMockApi(),
      manuscriptChapters: async () => {
        if (project === 'a') await gate;
        return project === 'a' ? chaptersOf([{ ...CHAPTERS[0]!, id: 'a1' }]) : chaptersOf([{ ...CHAPTERS[0]!, id: 'b1' }]);
      },
    } as NarrationApi;
    const { result } = renderHook(() => ({ data: useBoothData(null), store: useStoreHandle() }), { wrapper: wrap(api) });
    project = 'b';
    act(() => result.current.store.reset());
    release();
    await waitFor(() => expect(result.current.data.chapters?.map((c) => c.id)).toEqual(['b1']));
    expect(result.current.data.error).toBe('');
  });
  it('keeps the chapters it read when the store later lists them differently, and a take reads the list fresh over a held one', async () => {
    let list = [CHAPTERS[0]!];
    const api = { ...createMockApi(), manuscriptChapters: async () => chaptersOf(list) } as NarrationApi;
    const read = vi.spyOn(api, 'manuscriptChapters');
    const { result } = renderHook(() => ({ data: useBoothData(null), store: useStoreHandle() }), { wrapper: wrap(api) });
    await waitFor(() => expect(result.current.data.chapters?.map((c) => c.id)).toEqual(['c1']));
    const before = result.current.data.chapters;
    list = [{ ...CHAPTERS[0]!, id: 'c1-renamed' }, CHAPTERS[1]!];
    await act(async () => result.current.store.load('chapters'));
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.data.chapters).toBe(before);
    act(() => void result.current.data.refreshRecorded());
    await waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  });
  it('opens on the list a re-read in flight answers, not the held one it replaces', async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    let list = [CHAPTERS[0]!, CHAPTERS[1]!];
    let slow = false;
    const api = {
      ...createMockApi(),
      manuscriptChapters: async () => {
        if (slow) await gate;
        return chaptersOf(list);
      },
    } as NarrationApi;
    let latest: ReturnType<typeof useBoothData> | undefined;
    let store: ReturnType<typeof useStoreHandle> | undefined;
    function BoothProbe() {
      latest = useBoothData(null);
      return null;
    }
    function Harness({ open }: { open: boolean }) {
      store = useStoreHandle();
      return open ? <BoothProbe /> : null;
    }
    const view = render(<Harness open={false} />, { wrapper: wrap(api) });
    // Another reader holds [c1, c2]; the host's list becomes [c2] and the store's re-read is out when the Booth opens.
    await act(async () => store!.ensure('chapters'));
    list = [CHAPTERS[1]!];
    slow = true;
    void store!.load('chapters');
    view.rerender(<Harness open />);
    await act(async () => {});
    expect(latest?.chapters).toBeUndefined();
    release();
    await waitFor(() => expect(latest?.chapters?.map((c) => c.id)).toEqual(['c2']));
  });
});

describe('useBoothData after an Undo (#4765)', () => {
  it('reads the cues again, so a later change starts from the restored line', async () => {
    const api = createMockApi();
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>{children}</StudioProvider>
      </ApiProvider>
    );
    const { result } = renderHook(() => useBoothData(null), { wrapper });
    await waitFor(() => expect(result.current.storyBible.cues?.length).toBeGreaterThan(0));
    const before = result.current.storyBible.cues![0]!;
    await act(async () => result.current.storyBible.correctCue(before.id, 'unknown'));
    expect(result.current.storyBible.cues![0]!.corrected).toBe(true);
    await act(async () => void (await journal.undoLast()));
    await waitFor(() => expect(result.current.storyBible.cues![0]!.corrected).toBe(before.corrected));
    expect(result.current.storyBible.cues![0]!.speaker_entity_id).toBe(before.speaker_entity_id);
  });

  it('drops an older read that answers after a newer one', async () => {
    const api = createMockApi();
    const journal = createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={api}>
        <StudioProvider journal={journal}>{children}</StudioProvider>
      </ApiProvider>
    );
    const { result } = renderHook(() => useBoothData(null), { wrapper });
    await waitFor(() => expect(result.current.storyBible.cues?.length).toBeGreaterThan(0));
    const now = result.current.storyBible.cues!;
    const stale = now.map((cue) => ({ ...cue, speaker_entity_id: null, corrected: true }));
    let answerFirst = () => {};
    vi.spyOn(api, 'guideDialogueCues')
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = () => resolve(stale))))
      .mockResolvedValue(now);
    const command = { label: 'x', touches: [], run: async () => ({ ok: true as const, value: null }), undo: async () => ({ ok: true as const, value: null }) };
    await act(async () => void (await journal.act(command)));
    await act(async () => void (await journal.undoLast()));
    await act(async () => answerFirst());
    expect(result.current.storyBible.cues!).toEqual(now);
  });
});
