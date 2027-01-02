// @vitest-environment jsdom
// The bookmarks model over the mock host, the journal and the command router: the journalled commands, the jump menu, the search source and the keys.
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import { withoutCredits } from '../../../../chapterKinds';
import type { Bookmark } from '../../../../api/contracts/bookmarks';
import { createMockApi } from '../../../../api/mockApi';
import { providedCommands } from '../../../../input/commandProviders';
import { gesture } from '../../../../input/gestures';
import type { GestureEvent, InputSource } from '../../../../input/InputSource';
import { CommandRouter, CommandScope } from '../../../../input/router';
import { findConflicts } from '../../../../input/findConflicts';
import { COMMAND_CATALOG } from '../../../../input/commands.catalog';
import { defaultKeymap } from '../../../../input/keymap';
import { searchAll } from '../../../../registries/search';
import { overlay } from '../../../../overlay/overlayService';
import { StudioProvider, useJournal, useStoreHandle } from '../../../../studio/StudioProvider';
import type { NarrationApi } from '../../../../types';
import { useBookmarkCommands, type BookmarkCommandsOptions } from './useBookmarkCommands';
import { useBookmarks } from './useBookmarks';

function fakeSource() {
  let listener: ((event: GestureEvent) => void) | undefined;
  const source: InputSource = {
    subscribe(onGesture) {
      listener = onGesture;
      return () => void (listener = undefined);
    },
  };
  return {
    source,
    press: (code: string, modifiers: Parameters<typeof gesture>[2] = [], target: EventTarget | null = null) =>
      listener?.({ gesture: gesture('keyboard', code, modifiers), target, preventDefault: () => {} }),
  };
}

let api: NarrationApi;
let keys: ReturnType<typeof fakeSource>;
type Extra = Partial<Omit<BookmarkCommandsOptions, 'bookmarks'>>;

function setup(extra: Extra = {}) {
  keys = fakeSource();
  const onGoTo = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ApiProvider api={api}>
      <StudioProvider>
        <CommandRouter source={keys.source}>
          <CommandScope kind="page">{children}</CommandScope>
        </CommandRouter>
      </StudioProvider>
    </ApiProvider>
  );
  const hook = renderHook(
    () => {
      const model = useBookmarks();
      const chapters = [{ id: chapter.id, name: 'Down the Rabbit-Hole' }];
      useBookmarkCommands({ bookmarks: model.bookmarks, failure: model.failure, chapters, lineText: (b) => lines.get(b.paragraphId), onGoTo, ...extra });
      return { model, journal: useJournal(), store: useStoreHandle() };
    },
    { wrapper },
  );
  return { ...hook, onGoTo };
}

let chapter: { id: string };
let lines: Map<string, string>;
const spot = (n: number, offset: number) => ({ chapterId: chapter.id, paragraphId: [...lines.keys()][n], offset });

beforeEach(async () => {
  api = createMockApi();
  const [first] = withoutCredits((await api.manuscriptChapters()).chapters);
  chapter = first!;
  lines = new Map((await api.manuscriptParagraphs(chapter.id)).map((p) => [p.id, p.text]));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('add-edit-remove-are-journal-entries', () => {
  it('each change is one journal entry with an inverse', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    let added: Bookmark | null = null;
    await act(async () => void (added = await result.current.model.add(spot(0, 4))));
    expect(added).toMatchObject({ offset: 4 });
    await act(async () => void (await result.current.model.update(added!.id, 'Roses', 'Painting scene')));
    expect(result.current.model.bookmarks).toMatchObject([{ label: 'Roses', note: 'Painting scene' }]);
    expect((await result.current.journal.entries()).map((e) => e.label)).toEqual([
      expect.stringMatching(/^Edited the bookmark “/),
      expect.stringMatching(/^Added the bookmark “/),
    ]);

    // Undo the edit, then remove and undo the remove: label and note come back on the replacement.
    await act(async () => void (await result.current.journal.undoLast()));
    await waitFor(() => expect(result.current.model.bookmarks).toMatchObject([{ label: '', note: '' }]));
    await act(async () => void (await result.current.model.update(added!.id, 'Roses', 'Painting scene')));
    await act(async () => void (await result.current.model.remove(added!.id)));
    expect(result.current.model.bookmarks).toEqual([]);
    await act(async () => void (await result.current.journal.undoLast()));
    await waitFor(() => expect(result.current.model.bookmarks).toMatchObject([{ label: 'Roses', note: 'Painting scene', offset: 4 }]));
  });

  it('a host refusal is the host sentence in a toast and journals nothing', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    await act(async () => void (await result.current.model.add({ ...spot(0, 0), offset: 99999 })));
    expect(toast).toHaveBeenCalledWith('that place is not in the line', { tone: 'error' });
    expect(await result.current.journal.entries()).toEqual([]);
  });
});

describe('a bookmark added while a read of the list is out', () => {
  // The store-level behaviour (a load after a write does not take a read that began before it) is pinned in createStudioStore.test.ts; this pins that the
  // commands ask for it, since no event or topic announces a bookmark written by this page.
  it('every command and undo reloads the bookmarks after the write, never taking a read that began before it', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    const load = vi.spyOn(result.current.store, 'load');
    let added: Bookmark | null = null;
    await act(async () => void (added = await result.current.model.add(spot(0, 4))));
    await act(async () => void (await result.current.model.update(added!.id, 'Roses', 'Painting scene')));
    await act(async () => void (await result.current.model.remove(added!.id)));
    await act(async () => void (await result.current.journal.undoLast()));
    expect(load.mock.calls.length).toBeGreaterThanOrEqual(4);
    for (const call of load.mock.calls) expect(call).toEqual(['bookmarks', { afterWrite: true }]);
  });
});

describe('same-spot-twice-is-one', () => {
  it('returns the bookmark that is there and journals nothing more', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    let a: Bookmark | null = null;
    let b: Bookmark | null = null;
    await act(async () => void (a = await result.current.model.add(spot(0, 4))));
    await act(async () => void (b = await result.current.model.add(spot(0, 4))));
    expect(b!.id).toBe(a!.id);
    expect(await result.current.journal.entries()).toHaveLength(1);
  });

  it('says whether the press added a bookmark or found one already there', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const toast = vi.spyOn(overlay, 'toast');
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    await act(async () => void (await result.current.model.add(spot(0, 4))));
    expect(toastUndo).toHaveBeenCalledWith('Bookmark added.', expect.any(Function), { entry: expect.any(Number), topic: 'bookmark' });
    toast.mockClear();
    await act(async () => void (await result.current.model.add(spot(0, 4))));
    expect(toast).toHaveBeenCalledWith('That spot is already bookmarked.');
    expect(toastUndo).toHaveBeenCalledOnce();
  });
});

describe('add-without-undo-when-an-editor-follows', () => {
  it('says "Bookmark added." with no Undo, since the page opens the bookmark\'s editor and a later Undo would undo what was typed there', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const toast = vi.spyOn(overlay, 'toast');
    toastUndo.mockClear();
    toast.mockClear();
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    await act(async () => void (await result.current.model.add(spot(0, 4), { undo: false })));
    expect(toast).toHaveBeenCalledWith('Bookmark added.', { topic: 'bookmark', entry: expect.any(Number) });
    expect(toastUndo).not.toHaveBeenCalled();
    expect(await result.current.journal.entries()).toHaveLength(1);
  });
});

describe('a delete says so, with an Undo (#4677)', () => {
  it('takes the place of "Bookmark added.", and its Undo brings back label and note and tells the caller', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    let added: Bookmark | null = null;
    await act(async () => void (added = await result.current.model.add(spot(0, 4))));
    await act(async () => void (await result.current.model.update(added!.id, 'Roses', 'Painting scene')));
    const restored = vi.fn();
    await act(async () => void (await result.current.model.remove(added!.id, restored)));
    const toasts = () => overlay.getSnapshot().toasts.map((t) => t.text);
    expect(toasts()).toContain('Bookmark deleted.');
    expect(toasts()).not.toContain('Bookmark added.');
    expect((await result.current.journal.entries())[0]!.label).toBe('Deleted the bookmark “Roses”');
    await act(async () =>
      overlay
        .getSnapshot()
        .toasts.find((t) => t.text === 'Bookmark deleted.')!
        .action!.onAction(),
    );
    await waitFor(() => expect(result.current.model.bookmarks).toMatchObject([{ label: 'Roses', note: 'Painting scene', offset: 4 }]));
    await waitFor(() => expect(restored).toHaveBeenCalledOnce());
  });

  it('calls a stopping place cleared, not deleted', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const stop = (await api.bookmarksSetStop(chapter.id, [...lines.keys()][0]!, 4)).find((b) => b.kind === 'stop')!;
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toHaveLength(1));
    await act(async () => void (await result.current.model.remove(stop.id)));
    expect(toastUndo).toHaveBeenCalledWith('Stopping place cleared.', expect.any(Function), { entry: expect.any(Number), topic: 'stopping-place' });
    expect((await result.current.journal.entries())[0]!.label).toMatch(/^Cleared the stopping place in Chapter 1: /);
  });
});

describe('jump-menu-lists-each-bookmark-and-the-actions', () => {
  it('lists each bookmark by title with note and chapter as the hint, and the actions only while the page gave handlers', async () => {
    const onHere = vi.fn();
    const withHandlers = setup({ onHere, stepFrom: () => null });
    await waitFor(() => expect(withHandlers.result.current.model.bookmarks).toEqual([]));
    await act(async () => void (await withHandlers.result.current.model.add(spot(0, 4))));
    await act(async () => void (await withHandlers.result.current.model.update(withHandlers.result.current.model.bookmarks![0].id, 'Roses', 'Painting scene')));
    const rows = providedCommands();
    expect(rows.map((r) => r.label)).toEqual(['Bookmark: Roses', 'Bookmark here', 'Next bookmark', 'Previous bookmark']);
    expect(rows[0]).toMatchObject({ group: 'Bookmarks', hint: 'painting scene down the rabbit-hole' });
    act(() => rows[0].run());
    expect(withHandlers.onGoTo).toHaveBeenCalledWith(expect.objectContaining({ label: 'Roses' }));
    act(() => rows[1].run());
    expect(onHere).toHaveBeenCalled();
    withHandlers.unmount();

    const bare = setup();
    await waitFor(() => expect(bare.result.current.model.bookmarks).toHaveLength(1));
    expect(providedCommands().map((r) => r.label)).toEqual(['Bookmark: Roses']);
  });
});

describe('search-source-finds-bookmarks', () => {
  it('hits are grouped "Bookmarks" with the title and a muted note and chapter line, and the registry holds the minimum term', async () => {
    const { result, onGoTo } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    await act(async () => void (await result.current.model.add(spot(0, 4))));
    await act(async () => void (await result.current.model.update(result.current.model.bookmarks![0].id, 'Roses', 'Painting scene')));
    const hits = searchAll('paint');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ group: 'Bookmarks', title: 'Roses', sub: 'Painting scene · Down the Rabbit-Hole' });
    hits[0].run();
    expect(onGoTo).toHaveBeenCalled();
    expect(searchAll('p')).toEqual([]);
    expect(searchAll('zzzzzz')).toEqual([]);
  });
});

describe('keys-are-catalogue-rows', () => {
  it('fire only with handlers, step from where the page says, and never while typing', async () => {
    expect(findConflicts(COMMAND_CATALOG, defaultKeymap(COMMAND_CATALOG, false))).toEqual([]);
    const onHere = vi.fn();
    const none = vi.fn();
    const { result, onGoTo } = setup({ onHere, stepFrom: () => null, onNone: none });
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    act(() => keys.press('BracketRight', ['Alt']));
    expect(none).toHaveBeenCalledTimes(1);
    await act(async () => void (await result.current.model.add(spot(0, 4))));
    await act(async () => void (await result.current.model.add(spot(1, 2))));
    act(() => keys.press('BracketRight', ['Alt']));
    expect(onGoTo).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 4 }));
    act(() => keys.press('BracketLeft', ['Alt']));
    expect(onGoTo).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 2 }));
    act(() => keys.press('KeyB'));
    expect(onHere).toHaveBeenCalledTimes(1);

    const field = document.createElement('input');
    document.body.append(field);
    act(() => keys.press('KeyB', [], field));
    act(() => keys.press('BracketRight', ['Alt'], field));
    expect(onHere).toHaveBeenCalledTimes(1);
    expect(onGoTo).toHaveBeenCalledTimes(2);
    field.remove();
  });

  it('a page with no handlers leaves the keys inert', async () => {
    const { result, onGoTo } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    act(() => keys.press('KeyB'));
    act(() => keys.press('BracketRight', ['Alt']));
    expect(onGoTo).not.toHaveBeenCalled();
  });
});

describe('the store emptied while the bookmarks are shown (#4194)', () => {
  it('holds the list for the project again when a read answered between the attach and the bootstrap', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    act(() => result.current.store.reset());
    // The window's focus reads the list before the bootstrap answers: it is held as doubtful and `setProject` empties it.
    await act(() => result.current.store.load('bookmarks'));
    act(() => result.current.store.setProject('/project-a'));
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
  });

  it('asks once per attach when the host never answers', async () => {
    const { result } = setup();
    await waitFor(() => expect(result.current.model.bookmarks).toEqual([]));
    const read = vi.spyOn(api, 'bookmarksList').mockReturnValue(new Promise(() => undefined));
    for (let attach = 0; attach < 10; attach += 1) await act(async () => result.current.store.reset());
    expect(read.mock.calls.length).toBeGreaterThan(0);
    expect(read.mock.calls.length).toBeLessThanOrEqual(10);
  });

  it('leaves a failed read recorded, without an unhandled rejection or a loop', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const read = vi.spyOn(api, 'bookmarksList').mockRejectedValue(new Error('the project is locked'));
    const { result } = setup();
    await waitFor(() => expect(result.current.store.getState().errors.bookmarks?.message).toBe('the project is locked'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(read.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('a mount reads again, so a bookmark the host gained meanwhile shows', async () => {
    const List = () => <output>{useBookmarks().bookmarks?.length ?? 'none'}</output>;
    const page = (shown: boolean) => (
      <ApiProvider api={api}>
        <StudioProvider>{shown && <List />}</StudioProvider>
      </ApiProvider>
    );
    const view = render(page(true));
    await waitFor(() => expect(view.container.textContent).toBe('0'));
    view.rerender(page(false));
    await api.bookmarksAdd(chapter.id, [...lines.keys()][0]!, 4);
    view.rerender(page(true));
    await waitFor(() => expect(view.container.textContent).toBe('1'));
  });
});

describe('a bookmarks list that could not be read (#4608)', () => {
  it('is said by B, the step keys and the jump menu, with no button, and never as no bookmarks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const toast = vi.spyOn(overlay, 'toast');
    const read = vi.spyOn(api, 'bookmarksList').mockRejectedValue(new Error('the project is locked'));
    const onNone = vi.fn();
    const onHere = vi.fn();
    const { result } = setup({ onNone, onHere, stepFrom: () => null });
    await waitFor(() => expect(result.current.model.failure).toBeDefined());
    // The keys and the menu learn of it in an effect after that draw.
    await waitFor(() => expect(providedCommands().some((command) => command.id === 'bookmark.menu.retry')).toBe(true));
    // A press reads again, and one that fails is said at once, in the one message the app's own reads use (#5046).
    const sentence = 'The bookmarks could not be read. The app keeps trying. Reason: the project is locked';
    for (const [key, modifiers] of [
      ['KeyB', []],
      ['BracketRight', ['Alt']],
      ['BracketLeft', ['Alt']],
    ] as const) {
      toast.mockClear();
      const reads = read.mock.calls.length;
      act(() => keys.press(key, [...modifiers]));
      await waitFor(() => expect(toast).toHaveBeenCalledWith(sentence, expect.objectContaining({ tone: 'error', topic: 'unread-reads' })));
      expect(read.mock.calls.length).toBe(reads + 1);
      expect(toast.mock.calls.every(([text]) => text === sentence)).toBe(true);
    }
    expect(onNone).not.toHaveBeenCalled();
    expect(onHere).not.toHaveBeenCalled();
    const row = () => providedCommands().find((command) => command.id === 'bookmark.menu.retry');
    expect(row()).toMatchObject({ label: 'The bookmarks could not be read', sub: 'Retry', staysOpen: 'Reading…' });
    const topic = 'unread-reads';
    read.mockRestore();
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    await act(async () => void (await row()!.run()));
    await waitFor(() => expect(result.current.model.failure).toBeUndefined());
    expect(row()).toBeUndefined();
    expect(dismiss).toHaveBeenCalledWith(topic);
  });

  /** The list is not read; the next read (the press's own) is held until `answer` says whether it works. */
  async function unread() {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const list = api.bookmarksList.bind(api);
    const read = vi.spyOn(api, 'bookmarksList').mockRejectedValue(new Error('the project is locked'));
    const at = { spot: spot(0, 0), chapter: chapter.id };
    const markAt = vi.fn();
    const onHere = vi.fn();
    const { result, onGoTo } = setup({ onHere, spotHere: () => at.spot, markAt, stepFrom: () => ({ chapterId: at.chapter, paragraph: 0, offset: 0 }) });
    await waitFor(() => expect(result.current.model.failure).toBeDefined());
    await waitFor(() => expect(providedCommands().some((command) => command.id === 'bookmark.menu.retry')).toBe(true));
    let settle: (works: boolean) => void = () => {};
    read.mockImplementationOnce(
      () => new Promise((resolve, reject) => (settle = (works) => (works ? void list().then(resolve) : reject(new Error('still locked'))))),
    );
    read.mockImplementation(list);
    const answer = async (works: boolean) => {
      await act(async () => settle(works));
      if (works) await waitFor(() => expect(result.current.model.failure).toBeUndefined());
      await act(async () => {});
    };
    return { at, markAt, onHere, onGoTo, answer, result };
  }

  it('carries out a B on the line of the press when its own read works', async () => {
    const { at, markAt, onHere, answer } = await unread();
    const pressed = at.spot;
    act(() => keys.press('KeyB'));
    at.spot = spot(1, 0);
    await answer(true);
    expect(markAt).toHaveBeenCalledExactlyOnceWith(pressed, false);
    expect(onHere).not.toHaveBeenCalled();
  });

  it('carries out a step when its own read works', async () => {
    const { onGoTo, answer } = await unread();
    await api.bookmarksAdd(chapter.id, [...lines.keys()][1]!, 0);
    act(() => keys.press('BracketRight', ['Alt']));
    await answer(true);
    await waitFor(() => expect(onGoTo).toHaveBeenCalledOnce());
  });

  it('marks the line quietly once the narrator has pressed something else', async () => {
    const first = await unread();
    act(() => keys.press('KeyB'));
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'r' })));
    await first.answer(true);
    expect(first.markAt).toHaveBeenCalledExactlyOnceWith(first.at.spot, true);
  });

  it('drops a step once the narrator has pressed something else', async () => {
    const { onGoTo, answer } = await unread();
    // A bookmark there is somewhere for the step to go, so only the press after it keeps it from going.
    await api.bookmarksAdd(chapter.id, [...lines.keys()][1]!, 0);
    act(() => keys.press('BracketRight', ['Alt']));
    act(() => void window.dispatchEvent(new Event('pointerdown')));
    await answer(true);
    expect(onGoTo).not.toHaveBeenCalled();
  });

  it('drops a press whose own read fails, though a later read works', async () => {
    const { markAt, answer, result } = await unread();
    act(() => keys.press('KeyB'));
    await answer(false);
    await act(
      async () =>
        void (await providedCommands()
          .find((command) => command.id === 'bookmark.menu.retry')!
          .run()),
    );
    await waitFor(() => expect(result.current.model.failure).toBeUndefined());
    await act(async () => {});
    expect(markAt).not.toHaveBeenCalled();
  });

  it('drops a held B when the narrator has changed chapter', async () => {
    const { at, markAt, answer } = await unread();
    act(() => keys.press('KeyB'));
    at.chapter = 'elsewhere';
    await answer(true);
    expect(markAt).not.toHaveBeenCalled();
  });

  it('is read again by the app, and said once with no button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const toast = vi.spyOn(overlay, 'toast');
      const read = vi.spyOn(api, 'bookmarksList').mockRejectedValue(new Error('the project is locked'));
      const { result } = setup();
      await waitFor(() => expect(result.current.model.failure).toBeDefined());
      const before = read.mock.calls.length;
      for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
      expect(read.mock.calls.length).toBe(before + 2);
      const said = toast.mock.calls.filter(([text]) => String(text).startsWith('The bookmarks could not be read.'));
      expect(said).toHaveLength(1);
      expect(said[0]![1]).not.toHaveProperty('action');
    } finally {
      vi.useRealTimers();
    }
  });

  it('is not said by the app during a take, and a key still gets its answer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const toast = vi.spyOn(overlay, 'toast');
      vi.spyOn(api, 'bookmarksList').mockRejectedValue(new Error('the project is locked'));
      const { result } = setup({ hush: true, onHere: vi.fn() });
      await waitFor(() => expect(result.current.model.failure).toBeDefined());
      for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
      expect(toast).not.toHaveBeenCalled();
      act(() => keys.press('KeyB'));
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(toast.mock.calls.map(([text]) => text)).toEqual(['The bookmarks could not be read: the project is locked']);
    } finally {
      vi.useRealTimers();
    }
  });
});
