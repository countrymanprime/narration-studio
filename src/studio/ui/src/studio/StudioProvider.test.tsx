// @vitest-environment jsdom
import { cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { act } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../api/ApiContext';
import { createMockApi } from '../api/mockApi';
import type { ManuscriptChapter } from '../api/contracts/manuscript';
import type { ProjectAttachState } from '../api/contracts/system';
import type { Journal } from './journal/createJournal';
import type { StudioRegistry } from './slots';
import { dawShortName, StudioProvider, useJournal, useStoreHandle, useStudio } from './StudioProvider';
import { createHostEvents, createSlots } from './slots';
import { createStudioStore, type StudioStore } from './store/createStudioStore';
import { overlay, TOAST_MAX_MS } from '../overlay/overlayService';
import { chaptersOf } from '../api/chaptersOf';

afterEach(cleanup);

const wrapper = (daw: 'REAPER' | 'Audacity' | 'none') =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ApiProvider api={createMockApi({}, { daw: { daw } })}>
        <StudioProvider>{children}</StudioProvider>
      </ApiProvider>
    );
  };

describe('dawShortName', () => {
  it('names the DAW the way the header chip does', () => {
    expect(dawShortName('REAPER')).toBe('REAPER');
    expect(dawShortName('Audacity')).toBe('Audacity');
    expect(dawShortName('none')).toBe('Built-in');
  });
});

describe('StudioProvider', () => {
  it('gives every consumer the same journal', () => {
    const { result } = renderHook(() => [useJournal(), useJournal()], { wrapper: wrapper('REAPER') });
    expect(result.current[0]).toBe(result.current[1]);
  });

  it('starts empty and keeps what a page records', async () => {
    const { result } = renderHook(() => useJournal(), { wrapper: wrapper('REAPER') });
    expect(await result.current.entries()).toEqual([]);
    await result.current.act({
      label: 'Added a bookmark',
      touches: ['bookmarks'],
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => ({ ok: true, value: 1 }),
    });
    expect((await result.current.entries()).map((row) => row.label)).toEqual(['Added a bookmark']);
  });

  it("words a DAW refusal with the DAW's name from the capabilities", async () => {
    const { result } = renderHook(() => useJournal(), { wrapper: wrapper('Audacity') });
    // The name arrives with the first capabilities answer.
    await waitFor(async () => {
      await result.current.act({
        label: 'Moved a marker',
        touches: ['markers'],
        daw: true,
        run: async () => ({ ok: true, value: 1 }),
        undo: async () => ({ ok: true, value: 1 }),
      });
      const [row] = await result.current.entries();
      expect(row?.refusal).toContain('Audacity');
    });
  });

  it('throws outside a provider, so a missing mount is found at once', () => {
    expect(() => renderHook(() => useJournal())).toThrow(/StudioProvider/);
  });

  it('renders its children', () => {
    render(
      <ApiProvider api={createMockApi({}, {})}>
        <StudioProvider>
          <p>inside</p>
        </StudioProvider>
      </ApiProvider>,
    );
    expect(screen.getByText('inside')).toBeTruthy();
  });
});

const chapter = (id: string) => ({ id, title: id, number: 1, index: 1, wordCount: 10, status: 'not_started' }) as unknown as ManuscriptChapter;

function projectRig(lists: Record<string, ManuscriptChapter[]>) {
  let folder = 'A';
  let attach: (state: ProjectAttachState) => void = () => undefined;
  const api = createMockApi({
    manuscriptChapters: async () => chaptersOf(lists[folder] ?? [], folder),
    subscribeProjectAttach: (cb) => {
      attach = cb;
      return () => undefined;
    },
  });
  return {
    api,
    switchTo: (next: string) => {
      folder = next;
      attach({ attached: true });
    },
  };
}

describe('provider-creates-and-starts-the-store', () => {
  it('starts the store on mount and stops it on unmount, using a store a test passes', () => {
    const stop = vi.fn();
    const store = createStudioStore({
      registry: createSlots({ manuscriptChapters: async () => ({ project: 'A', chapters: [] }) }, { bookmarksList: async () => [] }),
      subscribe: () => () => undefined,
    });
    const start = vi.spyOn(store, 'start').mockReturnValue(stop);
    const view = render(
      <ApiProvider api={createMockApi({}, {})}>
        <StudioProvider store={store}>
          <p>x</p>
        </StudioProvider>
      </ApiProvider>,
    );
    expect(start).toHaveBeenCalledOnce();
    view.unmount();
    expect(stop).toHaveBeenCalledOnce();
  });

  it('exposes one store to every consumer and useStudio reads its slots', async () => {
    const { api } = projectRig({ A: [chapter('c1')] });
    const { result } = renderHook(() => ({ store: useStoreHandle(), again: useStoreHandle(), chapters: useStudio((s) => s.slots.chapters) }), {
      wrapper: ({ children }) => (
        <ApiProvider api={api}>
          <StudioProvider>{children}</StudioProvider>
        </ApiProvider>
      ),
    });
    expect(result.current.store).toBe(result.current.again);
    expect(result.current.chapters).toBeUndefined();
    await act(() => result.current.store.load('chapters'));
    expect(result.current.chapters).toHaveLength(1);
  });
});

describe('project-switch-clears-both', () => {
  it('empties the slots and the journal, loads again for B, and drops an A load that lands late', async () => {
    const rig = projectRig({ A: [chapter('a1')], B: [chapter('b1'), chapter('b2')] });
    let release: (list: ManuscriptChapter[]) => void = () => undefined;
    const slow = new Promise<ManuscriptChapter[]>((resolve) => (release = resolve));
    const api = { ...rig.api, manuscriptChapters: vi.fn().mockReturnValueOnce(slow).mockImplementation(rig.api.manuscriptChapters) };
    const { result } = renderHook(() => ({ store: useStoreHandle(), journal: useJournal(), chapters: useStudio((s) => s.slots.chapters) }), {
      wrapper: ({ children }) => (
        <ApiProvider api={api}>
          <StudioProvider>{children}</StudioProvider>
        </ApiProvider>
      ),
    });
    // A's load is still in flight when the project switches.
    const inFlight = result.current.store.load('chapters');
    await result.current.journal.act({ label: 'Edit', touches: ['x'], run: async () => ({ ok: true, value: 1 }), undo: async () => ({ ok: true, value: 1 }) });
    act(() => rig.switchTo('B'));
    expect(await result.current.journal.entries()).toEqual([]);
    release([chapter('a1')]);
    await act(() => inFlight);
    // The late A answer was dropped, never written; the load read again for the project the app is on.
    expect(result.current.chapters?.map((c) => c.id)).toEqual(['b1', 'b2']);
  });
});

describe('createHostEvents wired by the provider', () => {
  it('reloads the chapters slot when a job ends', async () => {
    let ended: () => void = () => undefined;
    const load = vi.fn().mockResolvedValue({ project: 'A', chapters: [] });
    const subscribe = createHostEvents({
      subscribeJobEnded: (cb: () => void) => ((ended = cb), () => undefined),
      subscribeChapterSync: () => () => undefined,
    } as never);
    const store = createStudioStore({
      registry: createSlots({ manuscriptChapters: load }, { bookmarksList: async () => [] }),
      subscribe,
      subscribeFocus: () => () => undefined,
    });
    store.start();
    ended();
    await Promise.resolve();
    expect(load).toHaveBeenCalledOnce();
  });
});

describe('an Undo that asks for the DAW (#3752)', () => {
  it('takes down the question about the change at the press', async () => {
    const { result } = renderHook(() => useJournal(), { wrapper: wrapper('REAPER') });
    const made = await result.current.act({
      label: 'Recorded a take',
      touches: ['takes/1'],
      daw: true,
      dawAction: () => ({ kind: 'record_take', steps: 1 }),
      run: async () => ({ ok: true, value: 1 }),
      undo: async () => ({ ok: true, value: 1 }),
    });
    if (!made.ok) throw new Error('act refused');
    overlay.toast('Check this recording against the script?', { topic: 'check', durationMs: TOAST_MAX_MS });
    overlay.toastUndo('Take saved.', () => new Promise(() => undefined), { entry: made.value.id, clears: ['check'] });
    const undoing = result.current.undo(made.value.id);
    expect(overlay.getSnapshot().toasts.map((t) => t.text)).toEqual(['Take saved.']);
    await act(async () => void (await undoing));
  });
});

describe('a change that outlives its project (#4069)', () => {
  function mounted() {
    let attach: (state: ProjectAttachState) => void = () => undefined;
    const api = createMockApi({ subscribeProjectAttach: (cb) => ((attach = cb), () => undefined) });
    let journal!: Journal;
    let store!: StudioStore<StudioRegistry>;
    function Probe() {
      journal = useJournal();
      store = useStoreHandle();
      return null;
    }
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <Probe />
        </StudioProvider>
      </ApiProvider>,
    );
    act(() => store.setProject('/books/a'));
    return { journal, store, attach: () => act(() => attach({ attached: true })) };
  }

  it('waits to hear which project an attach opened: the same one keeps the change, another does not', async () => {
    for (const [next, still] of [
      ['/books/a', true],
      ['/books/b', false],
    ] as const) {
      const { journal, store, attach } = mounted();
      const stillOpen = journal.mark();
      attach();
      const answer = stillOpen();
      act(() => store.setProject(next));
      expect(await answer).toBe(still);
      cleanup();
    }
  });
});
