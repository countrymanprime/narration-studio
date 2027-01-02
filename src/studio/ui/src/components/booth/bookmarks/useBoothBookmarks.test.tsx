// @vitest-environment jsdom
// The Booth's bookmark behaviour over the mock host, the journal and the command router: B, the step keys, the right-click items.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import type { Bookmark } from '../../../api/contracts/bookmarks';
import { createMockApi } from '../../../api/mockApi';
import { withoutCredits } from '../../../chapterKinds';
import { providedCommands } from '../../../input/commandProviders';
import { gesture } from '../../../input/gestures';
import type { GestureEvent, InputSource } from '../../../input/InputSource';
import { CommandRouter, CommandScope } from '../../../input/router';
import { overlay } from '../../../overlay/overlayService';
import { StudioProvider } from '../../../studio/StudioProvider';
import type { NarrationApi } from '../../../types';
import { boothUnits, type ReadingParagraph } from '../reading/boothUnits';
import type { ReadingPosition } from '../reading/readingPosition';
import { useBoothBookmarks, type BoothBookmarksOptions } from './useBoothBookmarks';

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
let chapters: { id: string; name: string }[];
let paragraphs: ReadingParagraph[];
let indexes: Map<string, number>;
const seek = vi.fn();
const goToChapter = vi.fn();

async function setup(
  over: Partial<BoothBookmarksOptions> = {},
  position: ReadingPosition | undefined = { paragraphId: paragraphs[0].id, word: 2 },
  held?: Bookmark[],
) {
  keys = fakeSource();
  if (held) vi.spyOn(api, 'bookmarksList').mockResolvedValue(held);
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
    () =>
      useBoothBookmarks({
        chapterId: chapters[0].id,
        chapters,
        paragraphs,
        units: boothUnits(paragraphs),
        position,
        recording: false,
        paragraphIndex: (id) => indexes.get(id) ?? null,
        seek,
        goToChapter,
        ...over,
      }),
    { wrapper },
  );
  await waitFor(() => expect(hook.result.current.bookmarks).toEqual(held ?? []));
  return hook;
}

const press = (code: string, modifiers: Parameters<typeof gesture>[2] = [], target: EventTarget | null = null) =>
  act(() => void keys.press(code, modifiers, target));

beforeEach(async () => {
  api = createMockApi();
  const all = (await api.manuscriptChapters()).chapters;
  chapters = withoutCredits(all)
    .slice(0, 2)
    .map((c) => ({ id: c.id, name: c.title }));
  const rows = await api.manuscriptParagraphs(chapters[0].id);
  paragraphs = rows.slice(0, 3).map((p) => ({ id: p.id, text: p.text }));
  indexes = new Map(rows.map((p) => [p.id, p.index]));
  seek.mockReset();
  goToChapter.mockReset();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const held = (id: string, chapterId: string, paragraphId: string, paragraph: number | null, offset: number): Bookmark => ({
  id,
  chapterId,
  paragraphId,
  paragraph,
  offset,
  kind: 'spot',
  label: '',
  note: '',
  createdAt: '2026-10-11T10:00:00Z',
  stale: false,
});

const wordStart = (text: string, word: number) => [...text.matchAll(/\S+/g)][word].index!;

describe('b-bookmarks-the-reading-position-and-says-so-with-an-undo', () => {
  it('bookmarks the start of the word being read and offers Undo, which takes it back', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { result } = await setup();
    press('KeyB');
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));
    expect(result.current.bookmarks![0]).toMatchObject({ chapterId: chapters[0].id, paragraphId: paragraphs[0].id, offset: wordStart(paragraphs[0].text, 2) });
    expect(toastUndo).toHaveBeenCalledWith('Bookmark added.', expect.any(Function), { entry: expect.any(Number), topic: 'bookmark' });
    await act(async () => void (await toastUndo.mock.calls[0][1]()));
    await waitFor(() => expect(result.current.bookmarks).toEqual([]));
  });

  it('a second B at the same word says so and adds nothing', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { result } = await setup();
    press('KeyB');
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));
    press('KeyB');
    await waitFor(() => expect(toast).toHaveBeenCalledWith('That word is already bookmarked.'));
    expect(result.current.bookmarks).toHaveLength(1);
    expect(toastUndo).toHaveBeenCalledTimes(1);
  });

  it('does nothing when there is no reading position', async () => {
    const { result } = await setup({}, undefined);
    press('KeyB');
    expect(result.current.bookmarks).toEqual([]);
  });
});

describe('typing-in-a-field-ignores-b', () => {
  it('B in a text field adds no bookmark', async () => {
    const { result } = await setup();
    const input = document.createElement('input');
    document.body.appendChild(input);
    press('KeyB', [], input);
    expect(result.current.bookmarks).toEqual([]);
    input.remove();
  });
});

describe('right-click-offers-bookmark-here-on-the-clicked-word', () => {
  const wordIn = (unit: number, word: number) => {
    const host = document.createElement('div');
    host.innerHTML = `<span data-unit="${unit}"><span data-word="${word}">w</span></span>`;
    return host.querySelector('[data-word]')!;
  };

  it('offers Bookmark here on a word, and it bookmarks that word', async () => {
    const { result } = await setup();
    const items = result.current.menuItems(wordIn(0, 1));
    expect(items.map((item) => item.label)).toEqual(['Bookmark here', 'Read to here']);
    await act(async () => items[0].onSelect());
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));
    expect(result.current.bookmarks![0]).toMatchObject({ paragraphId: paragraphs[0].id, offset: wordStart(paragraphs[0].text, 1) });
  });

  it('offers Edit and Delete on a ribbon, and Delete removes it', async () => {
    const { result } = await setup();
    press('KeyB');
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));
    const ribbon = document.createElement('button');
    ribbon.dataset.bm = result.current.bookmarks![0].id;
    const click = vi.spyOn(ribbon, 'click');
    const items = result.current.menuItems(ribbon);
    expect(items.map((item) => item.label)).toEqual(['Edit bookmark', 'Delete bookmark']);
    items[0].onSelect();
    expect(click).toHaveBeenCalled();
    await act(async () => items[1].onSelect());
    await waitFor(() => expect(result.current.bookmarks).toEqual([]));
  });

  it('offers nothing off a word', async () => {
    const { result } = await setup();
    expect(result.current.menuItems(document.createElement('div'))).toEqual([]);
  });
});

describe('read-to-here-marks-one-stopping-place-per-chapter', () => {
  const wordIn = (unit: number, word: number) => {
    const host = document.createElement('div');
    host.innerHTML = `<span data-unit="${unit}"><span data-word="${word}">w</span></span>`;
    return host.querySelector('[data-word]')!;
  };
  const pageLabel = (paragraphId: string, offset: number) => {
    const label = document.createElement('span');
    Object.assign(label.dataset, { pageBreak: '2', paragraphId, offset: String(offset) });
    return label;
  };
  const stops = (list: Bookmark[] | undefined) => (list ?? []).filter((bookmark) => bookmark.kind === 'stop');

  it('Read to here on a word marks it with an Undo, and only marks: nothing is seeked or stopped', async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { result } = await setup();
    const read = result.current.menuItems(wordIn(0, 1)).find((item) => item.label === 'Read to here')!;
    await act(async () => read.onSelect());
    await waitFor(() => expect(stops(result.current.bookmarks)).toHaveLength(1));
    expect(stops(result.current.bookmarks)[0]).toMatchObject({ paragraphId: paragraphs[0].id, offset: wordStart(paragraphs[0].text, 1) });
    expect(toastUndo).toHaveBeenCalledWith('Stopping place marked.', expect.any(Function), expect.anything());
    expect(seek).not.toHaveBeenCalled();
  });

  it("a page marker offers only Read to here, at the page's first word, and a second one replaces the first", async () => {
    const toastUndo = vi.spyOn(overlay, 'toastUndo');
    const { result } = await setup();
    const first = result.current.menuItems(pageLabel(paragraphs[0].id, 0));
    expect(first.map((item) => item.label)).toEqual(['Read to here']);
    await act(async () => first[0].onSelect());
    await waitFor(() => expect(stops(result.current.bookmarks)).toHaveLength(1));
    const offset = wordStart(paragraphs[1].text, 0);
    await act(async () => result.current.menuItems(pageLabel(paragraphs[1].id, offset))[0].onSelect());
    await waitFor(() => expect(stops(result.current.bookmarks)[0]).toMatchObject({ paragraphId: paragraphs[1].id, offset }));
    expect(stops(result.current.bookmarks)).toHaveLength(1);
    expect(toastUndo).toHaveBeenLastCalledWith('Stopping place moved.', expect.any(Function), expect.anything());
  });

  it("a stopping place's ribbon offers Edit and Clear stopping place", async () => {
    const { result } = await setup();
    await act(async () => result.current.menuItems(pageLabel(paragraphs[0].id, 0))[0].onSelect());
    await waitFor(() => expect(stops(result.current.bookmarks)).toHaveLength(1));
    const ribbon = document.createElement('button');
    ribbon.dataset.bm = stops(result.current.bookmarks)[0].id;
    ribbon.dataset.bmKind = 'stop';
    const items = result.current.menuItems(ribbon);
    expect(items.map((item) => item.label)).toEqual(['Edit stopping place', 'Clear stopping place']);
    await act(async () => items[1].onSelect());
    await waitFor(() => expect(result.current.bookmarks).toEqual([]));
  });
});

describe('next-and-previous-move-the-reading-position', () => {
  async function withTwo(over: Partial<BoothBookmarksOptions> = {}) {
    const hook = await setup(over);
    const add = hook.result.current.add;
    await act(async () => void (await add({ chapterId: chapters[0].id, paragraphId: paragraphs[0].id, offset: wordStart(paragraphs[0].text, 5) })));
    await act(async () => void (await add({ chapterId: chapters[0].id, paragraphId: paragraphs[1].id, offset: wordStart(paragraphs[1].text, 1) })));
    return hook;
  }

  it('] moves to the next bookmark and wraps to the first; [ goes back', async () => {
    await withTwo();
    press('BracketRight', ['Alt']);
    expect(seek).toHaveBeenLastCalledWith(paragraphs[0].id, 5);
    press('BracketLeft', ['Alt']);
    expect(seek).toHaveBeenLastCalledWith(paragraphs[1].id, 1);
  });

  it('says so when [ goes back round the book instead of wrapping silently, and not for an ordinary step', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    await withTwo();
    press('BracketRight', ['Alt']);
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/last bookmark|first bookmark/));
    // Nothing is behind the reading position, so [ goes round to the last one.
    press('BracketLeft', ['Alt']);
    expect(toast).toHaveBeenCalledWith('That was the first bookmark: on to the last.', { topic: 'bookmark-step' });
  });

  it('says so when ] goes past the last bookmark round to the first', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const hook = await setup({}, { paragraphId: paragraphs[1].id, word: 6 });
    const add = hook.result.current.add;
    await act(async () => void (await add({ chapterId: chapters[0].id, paragraphId: paragraphs[0].id, offset: wordStart(paragraphs[0].text, 5) })));
    press('BracketRight', ['Alt']);
    expect(toast).toHaveBeenCalledWith('That was the last bookmark: back to the first.', { topic: 'bookmark-step' });
  });

  it('steps into another chapter by asking the page to change it', async () => {
    const spot = { chapterId: chapters[1].id, paragraphId: 'q1', offset: 3 };
    await setup({}, undefined, [held('x', spot.chapterId, 'q1', 99, 3)]);
    press('BracketRight', ['Alt']);
    expect(goToChapter).toHaveBeenCalledWith(spot.chapterId, { paragraphId: 'q1', offset: 3 });
    expect(seek).not.toHaveBeenCalled();
  });

  it('says when there is nowhere to go', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    await setup();
    press('BracketRight', ['Alt']);
    expect(toast).toHaveBeenCalledWith('No bookmarks yet.', { topic: 'bookmark-step' });
  });
});

describe('a step from a chapter’s title or the credits starts where the narrator is (#4824)', () => {
  const credits = (id: string) => ({ id, name: id });
  const book = () => [credits('opening'), chapters[0], chapters[1], credits('closing')];
  // One bookmark in the chapter of the title and one in the chapter before it would hide the start: here they stand before and after.
  const marks = () => [held('a', chapters[0].id, paragraphs[0].id, 0, 1), held('b', chapters[1].id, 'q1', 99, 3)];
  const back = 'That was the first bookmark: on to the last.';
  const round = 'That was the last bookmark: back to the first.';
  const title = { paragraphId: 'title', word: 0 };

  it('from a title: ] goes on from the start of that chapter and [ to the one before it', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    await setup({ chapterId: chapters[1].id, chapters: book() }, title, marks());
    press('BracketRight', ['Alt']);
    expect(goToChapter).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalledWith(round, expect.anything());
    press('BracketLeft', ['Alt']);
    expect(goToChapter).toHaveBeenCalledWith(chapters[0].id, { paragraphId: paragraphs[0].id, offset: 1 });
    expect(toast).not.toHaveBeenCalledWith(back, expect.anything());
  });

  for (const [where, key, sentence, to] of [
    ['opening', 'BracketRight', undefined, 0],
    ['opening', 'BracketLeft', back, 1],
    ['closing', 'BracketRight', round, 0],
    ['closing', 'BracketLeft', undefined, 1],
  ] as const) {
    it(`from the ${where} credits, ${key === 'BracketRight' ? 'on' : 'back'}`, async () => {
      const toast = vi.spyOn(overlay, 'toast');
      // The page passes no chapter for the credits, and no position.
      const hook = await setup({ chapterId: '', openChapterId: where, chapters: book(), position: undefined }, undefined, marks());
      press(key, ['Alt']);
      const mark = hook.result.current.bookmarks![to]!;
      expect(goToChapter).toHaveBeenCalledWith(mark.chapterId, { paragraphId: mark.paragraphId, offset: mark.offset });
      if (sentence) expect(toast).toHaveBeenCalledWith(sentence, { topic: 'bookmark-step' });
      else expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/last bookmark|first bookmark/), expect.anything());
    });
  }
});

describe('choosing a bookmark in the jump menu puts the reading position there in its chapter', () => {
  const choose = (label: RegExp) => {
    const command = providedCommands().find((item) => label.test(item.label));
    expect(command).toBeTruthy();
    act(() => command!.run());
  };

  it('in this chapter: the reading position moves to the word', async () => {
    await setup({}, undefined, [held('x', chapters[0].id, paragraphs[1].id, 1, wordStart(paragraphs[1].text, 2))]);
    choose(/^Bookmark: /);
    expect(seek).toHaveBeenLastCalledWith(paragraphs[1].id, 2);
    expect(goToChapter).not.toHaveBeenCalled();
  });

  it('in another chapter: the page is asked to open that chapter at it', async () => {
    await setup({}, undefined, [held('x', chapters[1].id, 'q1', 99, 3)]);
    // The Booth reads only the open chapter, so this one is named by its chapter, not by its words (#4473).
    choose(/^Bookmark in /);
    expect(goToChapter).toHaveBeenCalledWith(chapters[1].id, { paragraphId: 'q1', offset: 3 });
    expect(seek).not.toHaveBeenCalled();
  });
});

describe('no-chapter-change-during-a-take', () => {
  const mine = () => held('y', chapters[0].id, paragraphs[2].id, indexes.get(paragraphs[2].id)!, 0);
  const theirs = () => held('x', chapters[1].id, 'q1', 99, 3);

  it('a bookmark in another chapter during a take the DAW started says to stop it there (UX 1)', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    const why = 'REAPER started this take, so stop it in REAPER.';
    await setup({ recording: true, whileRecording: why }, { paragraphId: paragraphs[2].id, word: 0 }, [mine(), theirs()]);
    press('BracketRight', ['Alt']);
    expect(toast).toHaveBeenCalledWith(why, { topic: 'daw-held' });
    expect(goToChapter).not.toHaveBeenCalled();
  });

  it('stepping to another chapter while recording is refused with the existing sentence', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    await setup({ recording: true }, { paragraphId: paragraphs[2].id, word: 0 }, [mine(), theirs()]);
    press('BracketRight', ['Alt']);
    expect(toast).toHaveBeenCalledWith('Not while recording. Stop the take first.', { topic: 'daw-held' });
    expect(goToChapter).not.toHaveBeenCalled();
    expect(seek).not.toHaveBeenCalled();
  });

  it('a step inside the chapter goes on during a take', async () => {
    await setup({ recording: true }, { paragraphId: paragraphs[0].id, word: 0 }, [mine(), theirs()]);
    press('BracketRight', ['Alt']);
    expect(seek).toHaveBeenLastCalledWith(paragraphs[2].id, 0);
  });
});

describe('a-stale-bookmark-is-drawn-flagged-not-moved', () => {
  it('is never stepped to', async () => {
    await setup({}, undefined, [{ ...held('s', chapters[0].id, 'gone', null, 9), stale: true, staleReason: 'paragraph_missing' }]);
    press('BracketRight', ['Alt']);
    expect(seek).not.toHaveBeenCalled();
    expect(goToChapter).not.toHaveBeenCalled();
  });
});

// #5046: a B pressed while the list is not read marks the line of the press once the press's own read works.
describe('b-pressed-while-the-bookmarks-are-not-read', () => {
  it('marks the word of the press when its own read works', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const list = api.bookmarksList.bind(api);
    let fails = true;
    vi.spyOn(api, 'bookmarksList').mockImplementation(() => (fails ? Promise.reject(new Error('the project is locked')) : list()));
    const add = vi.spyOn(api, 'bookmarksAdd');
    keys = fakeSource();
    const { result } = renderHook(
      () =>
        useBoothBookmarks({
          chapterId: chapters[0].id,
          chapters,
          paragraphs,
          units: boothUnits(paragraphs),
          position: { paragraphId: paragraphs[0].id, word: 2 },
          recording: false,
          paragraphIndex: (id) => indexes.get(id) ?? null,
          seek,
          goToChapter,
        }),
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <ApiProvider api={api}>
            <StudioProvider>
              <CommandRouter source={keys.source}>
                <CommandScope kind="page">{children}</CommandScope>
              </CommandRouter>
            </StudioProvider>
          </ApiProvider>
        ),
      },
    );
    await waitFor(() => expect(providedCommands().some((command) => command.id === 'bookmark.menu.retry')).toBe(true));
    fails = false;
    press('KeyB');
    await waitFor(() => expect(result.current.bookmarks).toHaveLength(1));
    expect(add).toHaveBeenCalledExactlyOnceWith(chapters[0].id, paragraphs[0].id, wordStart(paragraphs[0].text, 2));
  });
});
