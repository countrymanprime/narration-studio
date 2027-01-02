// @vitest-environment jsdom
// The rebuilt Script page assembled (SN-B77): the columns and drawers, the rail's tabs, the empty state, what the page registers,
// the bookmark flow, the credits re-homed from the old page, one view state, and the old page's props. Over the browser mock host.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { mockGuides } from '../../../api/mockGuides';
import { DEFAULT_PROJECT_FOLDER } from '../../../api/mockHost/project';
import { projectStorageKey } from '../../../projectFolder';
import { READ_GIVES_UP_MS } from '../../../studio/store/createStudioStore';
import { withoutCredits } from '../../../chapterKinds';
import { providedCommands } from '../../../input/commandProviders';
import { currentPageContext } from '../../../input/pageCommands';
import { overlay } from '../../../overlay/overlayService';
import { CommandRouter } from '../../../input/router';
import { contextItemsFor } from '../../../registries/context';
import { searchLater, type SearchHit } from '../../../registries/search';
import { StudioProvider } from '../../../studio/StudioProvider';
import type { NarrationApi } from '../../../types';
import { TooltipProvider } from '../../primitives/Tooltip';
import type { ScriptViewState } from './data/scriptView';
import { useScriptView } from './data/useScriptData';
import { saveReaderPosition } from './reader/readerPosition';
import { DRAWER_FOCUS_DELAY_MS } from '../../primitives/useDrawerKeyboard';
import { ScriptPage, type ScriptPageProps } from './ScriptPage';
import { chaptersOf } from '../../../api/chaptersOf';
import { installTestClock } from '../../../test/fakeClock';

let view: ScriptViewState;
let setView: (patch: Partial<ScriptViewState>) => void;
/** What the sources that answer later (the book's, on the host) answer for a term, as the jump menu would ask them. */
const searchBook = async (term: string): Promise<SearchHit[]> =>
  (await Promise.all(searchLater(term, new AbortController().signal).map((pending) => pending.answer))).flat();
function ViewProbe() {
  [view, setView] = useScriptView((state) => state);
  return null;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
  window.localStorage.clear();
  window.getSelection()?.removeAllRanges();
});

type Mount = { api?: NarrationApi; at?: string; props?: Partial<ScriptPageProps> };

/** The chapter list of a book whose library has no credits templates: the host lists no credits chapters then. */
const noCreditsList = async () => {
  const list = await createMockApi().manuscriptChapters();
  return { ...list, chapters: withoutCredits(list.chapters) };
};

function mount({ api = createMockApi(), at = '/script', props = {} }: Mount = {}) {
  const handlers = { projectFolder: DEFAULT_PROJECT_FOLDER, notify: vi.fn(), focusStoryBibleEntity: vi.fn(), goToBooth: vi.fn(), goToEditing: vi.fn() };
  const utils = render(
    <MemoryRouter initialEntries={[at]}>
      <ApiProvider api={api}>
        <StudioProvider>
          <CommandRouter>
            <TooltipProvider>
              <ViewProbe />
              <Routes>
                <Route path="/script" element={<ScriptPage {...handlers} {...props} />} />
                <Route path="/" element={<p>Production</p>} />
              </Routes>
            </TooltipProvider>
          </CommandRouter>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
  return { api, ...handlers, ...utils };
}

const firstHeading = () => screen.findByRole('heading', { level: 2, name: 'Chapter 1: Down the Rabbit-Hole' }, { timeout: 3000 });
const columns = () => document.querySelector<HTMLElement>('[data-script-columns]')!;
const panel = (name: 'chapters' | 'rail') => document.querySelector<HTMLElement>(`[data-panel="${name}"]`)!;
const press = (code: string, key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { code, key, ...init });

/** Selects `from..to` of a paragraph's text, through its text nodes as a reader's selection would. */
function selectIn(pid: string, from: number, to: number): void {
  const p = document.querySelector(`p[data-pid="${pid}"]`)!;
  const at = (offset: number): [Node, number] => {
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
    let left = offset;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (left <= node.textContent!.length) return [node, left];
      left -= node.textContent!.length;
    }
    throw new Error('offset');
  };
  const range = document.createRange();
  range.setStart(...at(from));
  range.setEnd(...at(to));
  range.getBoundingClientRect = () => ({ left: 100, top: 100, width: 50, height: 20, right: 150, bottom: 120, x: 100, y: 100, toJSON: () => ({}) }) as DOMRect;
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
}

describe('reads-the-cues-of-the-chapters-drawn-only', () => {
  it('asks once, for no chapter the reader has not drawn, and never for the whole book', async () => {
    const api = createMockApi();
    const some = vi.spyOn(api, 'guideDialogueCuesIn');
    const all = vi.spyOn(api, 'guideDialogueCues');
    mount({ api });
    await firstHeading();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /^Speaker: / }).length).toBeGreaterThan(0));
    const pending = [...document.querySelectorAll('[data-pending-chapter]')].map((block) => block.getAttribute('data-pending-chapter'));
    expect(pending.length).toBeGreaterThan(0);
    const asked = some.mock.calls.flatMap(([chapterIds]) => [...chapterIds]);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((chapterId) => pending.includes(chapterId))).toEqual([]);
    expect(some).toHaveBeenCalledTimes(1);
    expect(all).not.toHaveBeenCalled();
  });
});

describe('three-columns-from-1440-and-drawers-below', () => {
  it('Alt+Down goes to the next chapter and leaves focus on its heading (#2902)', async () => {
    mount();
    await firstHeading();
    document.querySelector<HTMLElement>('section[aria-label="Reader"] [role="region"]')!.focus();
    press('ArrowDown', 'ArrowDown', { altKey: true });
    await waitFor(() => expect(document.activeElement?.tagName).toBe('H2'));
    expect(document.activeElement?.closest('[data-bound]')?.getAttribute('data-ch')).not.toBe(document.querySelector('[data-bound]')?.getAttribute('data-ch'));
  });

  it('lays the chapter list, the reader and the rail out as the mock does, at its widths', async () => {
    mount();
    await firstHeading();
    // jsdom does not lay out, so this pins the classes; the stories at 1440, 1024 and 768 show the result.
    expect(columns().className).toContain('min-[1281px]:grid-cols-[240px_minmax(0,1fr)_380px]');
    expect(columns().className).toContain('min-[1180px]:grid-cols-[240px_minmax(0,1fr)]');
    expect(panel('rail').className).toContain('max-[1281px]:absolute');
    expect(panel('chapters').className).toContain('max-[1180px]:absolute');
    expect(panel('rail').className).toContain('max-[1281px]:invisible');
    // At full width the list draws no title, as the mock's (its title and close button are the drawer's).
    expect(within(panel('chapters')).getByRole('region', { name: 'Chapters' })).toBeTruthy();
    expect(within(panel('chapters')).queryByRole('heading', { name: 'Chapters' })).toBeNull();
    expect(within(panel('rail')).getByRole('tablist', { name: 'Words, Story Bible and marks' })).toBeTruthy();
  });

  it('the reader header buttons open each drawer with a scrim, move focus in, and Escape or the scrim closes it and gives focus back', async () => {
    installTestClock();
    mount();
    await firstHeading();
    const chaptersButton = screen.getByRole('button', { name: 'Chapters' });
    chaptersButton.focus();
    fireEvent.click(chaptersButton);
    expect(view.drawer).toBe('ch');
    expect(columns().dataset.drawer).toBe('ch');
    expect(panel('chapters').className).not.toContain('max-[1180px]:invisible');
    expect(document.querySelector('[data-scrim]')!.className).toContain('min-[1180px]:hidden');
    act(() => void vi.advanceTimersByTime(DRAWER_FOCUS_DELAY_MS));
    expect(panel('chapters').contains(document.activeElement)).toBe(true);

    press('Escape', 'Escape');
    expect(view.drawer).toBeNull();
    expect(document.querySelector('[data-scrim]')).toBeNull();
    expect(document.activeElement).toBe(chaptersButton);

    const railButton = screen.getByRole('button', { name: 'Words, Story Bible and marks' });
    railButton.focus();
    fireEvent.click(railButton);
    expect(view.drawer).toBe('rail');
    act(() => void vi.advanceTimersByTime(DRAWER_FOCUS_DELAY_MS));
    expect(document.activeElement?.getAttribute('role')).toBe('tab');
    fireEvent.click(document.querySelector('[data-scrim]')!);
    expect(view.drawer).toBeNull();
    expect(document.activeElement).toBe(railButton);
  });

  it('the drawer close button in the rail closes it', async () => {
    mount();
    await firstHeading();
    fireEvent.click(screen.getByRole('button', { name: 'Words, Story Bible and marks' }));
    fireEvent.click(within(panel('rail')).getByRole('button', { name: 'Close' }));
    expect(view.drawer).toBeNull();
  });
});

describe('rail-tabs-rove-and-show-the-right-body', () => {
  it('has the three tabs, and Left and Right move the focus, wrapping, without selecting', async () => {
    mount();
    await firstHeading();
    const tabs = within(panel('rail')).getAllByRole('tab');
    expect(tabs.map((tab) => tab.textContent)).toEqual(['Words', 'Story Bible', 'Notes']);
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowLeft', code: 'ArrowLeft' });
    await waitFor(() => expect(document.activeElement).toBe(tabs[2]));
    expect(view.tab).toBe('pron');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight', code: 'ArrowRight' });
    await waitFor(() => expect(document.activeElement).toBe(tabs[0]));
    expect(view.tab).toBe('pron');
  });

  it('each tab shows its body, for the chapter in view', async () => {
    mount();
    await firstHeading();
    const body = () => document.getElementById('railbody')!;
    await waitFor(() => expect(within(body()).getByText('Definitions from')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    await waitFor(() => expect(view.tab).toBe('marks'));
    await waitFor(() => expect(body().textContent).toContain('No notes in this chapter yet.'));
    // The rail follows the chapter at the top of the reader.
    fireEvent.click(screen.getByRole('tab', { name: 'Story Bible' }));
    await waitFor(() => expect(view.tab).toBe('bible'));
  });

  it('has no Queries or Bookmarks tab and no header Bookmarks button', async () => {
    mount();
    await firstHeading();
    expect(screen.queryByRole('tab', { name: 'Queries' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Bookmarks' })).toBeNull();
    expect(within(document.querySelector('section[aria-label="Reader"]')!).queryByRole('button', { name: 'Bookmarks' })).toBeNull();
  });
});

describe('no-manuscript-shows-the-empty-state-and-moves-nowhere', () => {
  it('draws the need-a-manuscript state, offers the import, and goes to Production only when asked', async () => {
    const api = createMockApi({ manuscriptChapters: async () => chaptersOf([]) });
    mount({ api });
    expect(await screen.findByText('This project has no manuscript yet. Import one to begin.')).toBeTruthy();
    expect(document.querySelector('[data-script-columns]')).toBeNull();
    // Issue 1720: the page does not open the import by itself; the button goes to Production, where the import lives.
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(screen.queryByText('Production')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Import manuscript' }));
    expect(screen.getByText('Production')).toBeTruthy();
  });
});

describe('registers-and-unregisters', () => {
  it('registers the search sources, the right-click provider, the keys and the bookmark commands once, and removes them on unmount', async () => {
    const { unmount } = mount();
    await firstHeading();
    await waitFor(async () => expect((await searchBook('Alice')).some((hit) => hit.group === 'In the script')).toBe(true));
    const p = document.querySelector('p[data-pid]')!;
    expect(contextItemsFor(p)).not.toBeNull();
    const ours = () => providedCommands().filter((row) => row.id.startsWith('bookmark.menu.'));
    expect(ours().map((row) => row.id)).toEqual(['bookmark.menu.here', 'bookmark.menu.next', 'bookmark.menu.prev']);

    // Ctrl+F is the shell's jump.page now: the page opens no search of its own.
    press('KeyF', 'f', { ctrlKey: true });
    expect(view.find.open).toBe(false);
    expect(currentPageContext()).toMatchObject({ id: 'script', label: 'Script' });

    unmount();
    expect(currentPageContext()).toBeNull();
    expect((await searchBook('Alice')).some((hit) => hit.group === 'In the script')).toBe(false);
    expect(contextItemsFor(p)).toBeNull();
    expect(ours()).toEqual([]);
  });
});

describe('right-click-menus-reach-what-the-page-draws', () => {
  const labels = (target: Element | null) =>
    target ? (contextItemsFor(target) ?? []).flatMap((item) => (item.submenu ? item.submenu.map((sub) => `${item.label}: ${sub.label}`) : [item.label])) : [];

  it('a mark, a chapter row, a chapter card and a Words row each get their menu', async () => {
    const api = createMockApi({ manuscriptChapters: noCreditsList });
    const [chapter] = withoutCredits((await api.manuscriptChapters()).chapters);
    const [line] = await api.manuscriptParagraphs(chapter!.id);
    const types = await api.marksList();
    await api.marksAdd(chapter!.id, line!.id, 0, 5, types.types[0]!.key, 'Check this');
    mount({ api });
    await firstHeading();
    await waitFor(() => expect(document.querySelector('[data-pid] [data-st]')).not.toBeNull());
    expect(labels(document.querySelector('[data-pid] [data-st]'))).toContain('Delete mark');
    // The reader marks story elements only: no word of the text carries a word target (#2595).
    expect(document.querySelector('[data-pid] [data-w]')).toBeNull();
    const row = within(panel('chapters')).getAllByRole('button')[0]!;
    expect(labels(row)).toContain('Go to this chapter');
    expect(labels(document.querySelector('[data-reader] [data-bound] h2'))).toContain('My prep: Prepped');
    const wordRow = await waitFor(() => document.querySelector('#railbody tbody tr')!);
    expect(labels(wordRow).some((label) => label.startsWith('Show “'))).toBe(true);
    expect(labels(wordRow)).not.toContain('Remove from my words');
  });
});

describe('record-from-here-and-words', () => {
  it('Record from here on the selection tool and in the menu opens the Booth at the selection', async () => {
    const { goToBooth } = mount();
    await firstHeading();
    await waitFor(() => expect(document.querySelector('p[data-pid="p-2"]')).not.toBeNull());
    selectIn('p-2', 3, 6);
    fireEvent.mouseUp(document.getElementById('reader')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Record from here' }));
    expect(goToBooth).toHaveBeenLastCalledWith({ chapter: 'chapter-1', from: { paragraphId: 'p-2', offset: 3 } });
    selectIn('p-2', 3, 6);
    const menu = contextItemsFor(document.querySelector('p[data-pid="p-2"]')!)!;
    menu.find((row) => row.label === 'Record from here')!.onSelect();
    expect(goToBooth).toHaveBeenCalledTimes(2);
  });

  it('Look up on a word no dictionary has opens its card, which saves it to my dictionary and never to the Story Bible (#2595)', async () => {
    const api = createMockApi({ manuscriptChapters: noCreditsList });
    const create = vi.spyOn(api, 'guideCreate');
    const save = vi.spyOn(api, 'userDictionarySave');
    mount({ api });
    await firstHeading();
    const p = await waitFor(() => document.querySelector<HTMLElement>('p[data-pid="p-2"]')!);
    const found = /\b(?!Alice\b|Rabbit\b|White\b)\p{L}{4,}/u.exec(p.textContent!)!;
    selectIn('p-2', found.index, found.index + found[0].length);
    fireEvent.mouseUp(document.getElementById('reader')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Look up in the dictionary or the Story Bible' }));
    await waitFor(() => expect(view.tab).toBe('pron'));
    const field = await screen.findByLabelText(`Pronunciation of ${found[0]} for my dictionary`);
    fireEvent.change(field, { target: { value: 'SAY-it' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save to my dictionary' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(found[0], 'SAY-it'));
    expect(create).not.toHaveBeenCalled();
  });
});

describe('bookmark-flow-end-to-end', () => {
  it('Bookmark here adds a ribbon, opens its editor, and Next and Previous move between bookmarks, wrapping', async () => {
    const { api } = mount();
    await firstHeading();
    await waitFor(() => expect(document.querySelector('p[data-pid="p-2"]')).not.toBeNull());

    selectIn('p-1', 6, 9);
    press('KeyB', 'b');
    await waitFor(async () => expect(await api.bookmarksList()).toHaveLength(1));
    const [first] = await api.bookmarksList();
    expect(first).toMatchObject({ chapterId: 'chapter-1', paragraphId: 'p-1', offset: 6 });
    const ribbon = await waitFor(() => document.querySelector<HTMLElement>(`[data-para] [data-bm="${first!.id}"]`)!);
    expect(ribbon).not.toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Edit bookmark' })).toBeTruthy();
    press('Escape', 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit bookmark' })).toBeNull());

    // Selecting with the pointer puts focus in the reader, not on the ribbon the editor gave it back to.
    document.querySelector<HTMLElement>('section[aria-label="Reader"] [role="region"]')!.focus();
    selectIn('p-2', 3, 6);
    press('KeyB', 'b');
    await waitFor(async () => expect(await api.bookmarksList()).toHaveLength(2));
    await screen.findByRole('dialog', { name: 'Edit bookmark' });
    press('Escape', 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit bookmark' })).toBeNull());
    window.getSelection()!.removeAllRanges();

    // Going to a bookmark lights its ribbon in the reader. From the top of the page the next bookmark is the first, then the second, then round
    // to the first; Previous goes back.
    const [one, two] = await api.bookmarksList();
    const lit = () => document.querySelector<HTMLElement>('[data-bm] [data-just-changed]')?.closest<HTMLElement>('[data-bm]')?.dataset.bm;
    press('BracketRight', ']', { altKey: true });
    await waitFor(() => expect(lit()).toBe(one!.id));
    press('BracketRight', ']', { altKey: true });
    await waitFor(() => expect(lit()).toBe(two!.id));
    press('BracketRight', ']', { altKey: true });
    await waitFor(() => expect(lit()).toBe(one!.id));
    press('BracketLeft', '[', { altKey: true });
    await waitFor(() => expect(lit()).toBe(two!.id));
  });
});

describe('a bookmark whose text is gone (#4473)', () => {
  it('says so, keeps the bookmark and leaves the reader where it is', async () => {
    const gone = {
      id: 'b1',
      chapterId: 'chapter-1',
      paragraphId: 'gone',
      offset: 0,
      paragraph: null,
      kind: 'spot' as const,
      label: 'Old line',
      note: '',
      createdAt: '2026-01-01T00:00:00Z',
      stale: true,
      staleReason: 'paragraph_missing' as const,
    };
    const toast = vi.spyOn(overlay, 'toast');
    const { api } = mount({ api: createMockApi({ bookmarksList: async () => [gone] }) });
    await firstHeading();
    const row = await waitFor(() => {
      const found = providedCommands().find((command) => command.id === 'bookmark.go.b1');
      expect(found).toBeTruthy();
      return found!;
    });
    act(() => void row.run());
    expect(toast).toHaveBeenCalledWith('The text this bookmark marked is no longer in the script.');
    expect(await api.bookmarksList()).toHaveLength(1);
    expect(document.querySelector('.flash')).toBeNull();
  });
});

describe('credits-cards-and-banner-stay', () => {
  // Ported from the old page's `ScriptPage.test.tsx`: "credits pseudo-entries", "the credits-setup banner and Fill in", "retail
  // sample marker" and "Record in Booth" on the credits cards.
  const card = (name: string) => screen.getByRole('heading', { name }).closest('[data-credits-entry]') as HTMLElement;

  it('shows the Opening credits at the start of the book and the Closing credits after the last chapter', async () => {
    mount();
    await firstHeading();
    const opening = await screen.findByRole('heading', { name: 'Opening credits' });
    const closing = screen.getByRole('heading', { name: 'Closing credits' });
    // Each chapter's section in the reader, in book order.
    const sections = [...document.querySelectorAll<HTMLElement>('[data-reader] [data-bound]')];
    expect(sections.length).toBeGreaterThan(1);
    const chapterOne = screen.getByRole('heading', { level: 2, name: 'Chapter 1: Down the Rabbit-Hole' });
    // The opening card comes before chapter 1's title; the closing card after the last chapter's section, not beside the opening card.
    expect(chapterOne.compareDocumentPosition(opening) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    expect(opening.compareDocumentPosition(sections[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The credits are sections of their own, as the mock's chapters: neither sits inside a chapter's.
    const lastChapter = sections.at(-2)!;
    expect(lastChapter.compareDocumentPosition(closing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(lastChapter.contains(closing)).toBe(false);
    expect(sections[1]!.contains(opening)).toBe(false);
    expect(await within(card('Opening credits')).findByText(/unresolved token/)).toBeTruthy();
  });

  it('lists Opening credits first and Closing credits last in the chapter list', async () => {
    mount();
    await firstHeading();
    const list = screen.getAllByRole('list', { name: 'Chapters' })[0]!;
    await waitFor(() => expect(within(list).getAllByRole('button').at(-1)!.textContent).toContain('Closing credits'));
    expect(within(list).getAllByRole('button')[0]!.textContent).toContain('Opening credits');
  });

  it('draws the credits as the mock draws a chapter: the card, its text, and the end of the one before', async () => {
    mount();
    const opening = await waitFor(() => card('Opening credits'));
    expect(within(opening).getByText('Credits')).toBeTruthy();
    // The facts are separate unbreakable spans (alignment audit XSC-10): match the paragraph's whole text. The minutes follow once the pace is read.
    await waitFor(() =>
      expect(
        within(opening).getByText(
          (_, element) =>
            element?.tagName === 'P' &&
            /words · (about \d+|less than 1) min finished audio · 0 notes/.test((element.textContent ?? '').replace(/\u00a0/g, ' ')),
        ),
      ).toBeTruthy(),
    );
    expect(within(opening).getByRole('group', { name: 'Prep state for Opening credits' })).toBeTruthy();
    // The text the template renders, with the tokens left to fill in, as lines of the reader under the card.
    await waitFor(() => expect(document.querySelectorAll('[data-para][data-ch="credits:opening"]').length).toBeGreaterThan(0));
    expect(screen.queryByRole('button', { name: 'Opening credits', expanded: true })).toBeNull();
    expect(await screen.findByText(/End of opening credits · [\d,]+ words/i)).toBeTruthy();
    expect(within(card('Closing credits')).getByText(/End of .+ · [\d,]+ words/i)).toBeTruthy();
  });

  // #3735: the finished minutes are at the pace the narrator chose, as on Production and Proof.
  it('works out the finished minutes at the measured pace once it is the chosen basis', async () => {
    const api = createMockApi();
    const plan = await api.productionPlan();
    api.productionPlan = async () => ({ ...plan, rateBasis: 'own' });
    const read = api.manuscriptChapters;
    let chapterOne = 0;
    // Every chapter read at 18,600 words an hour, twice the standard rate, so its minutes halve.
    api.manuscriptChapters = async () => {
      const list = await read();
      chapterOne = list.chapters.find((c) => c.id === 'chapter-1')!.wordCount;
      return { ...list, chapters: list.chapters.map((c) => ({ ...c, recordedSeconds: (c.wordCount / 18600) * 3600 })) };
    };
    mount({ api });
    const facts = () => screen.getByRole('region', { name: /^Chapter 1: Down the Rabbit-Hole, chapter card/ }).textContent!.replace(/\u00a0/g, ' ');
    await waitFor(() => expect(facts()).toContain(`about ${Math.floor((chapterOne * 60) / 18600)} min finished audio`));
  });

  it('keeps the credits prep state on the host, as a chapter', async () => {
    const api = createMockApi();
    const set = vi.spyOn(api, 'scriptPrepSetChapter');
    mount({ api });
    const opening = await waitFor(() => card('Opening credits'));
    fireEvent.click(within(opening).getByRole('button', { name: 'Prepped' }));
    await waitFor(() => expect(set).toHaveBeenCalledWith('credits:opening', 'prepped'));
    const row = await within(panel('chapters')).findByRole('button', { name: /Opening credits/ });
    await waitFor(() => expect(within(row).getByRole('img').getAttribute('data-prep')).toBe('prepped'));
  });

  it('renders no credits cards when the chapter list has no credits chapters (the library has no opening or closing template)', async () => {
    mount({ api: createMockApi({ manuscriptChapters: noCreditsList }) });
    await firstHeading();
    expect(screen.queryByRole('heading', { name: 'Opening credits' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Closing credits' })).toBeNull();
  });

  it('lists each credits chapter once: one row each in the chapter list and one card each in the reader', async () => {
    mount();
    await firstHeading();
    const list = screen.getAllByRole('list', { name: 'Chapters' })[0]!;
    await waitFor(() => expect(within(list).getAllByRole('button').at(-1)!.textContent).toContain('Closing credits'));
    const rows = within(list).getAllByRole('button');
    expect(rows.filter((row) => /Opening credits/.test(row.textContent ?? ''))).toHaveLength(1);
    expect(rows.filter((row) => /Closing credits/.test(row.textContent ?? ''))).toHaveLength(1);
    expect(document.querySelectorAll('[data-credits-entry="opening"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-credits-entry="closing"]')).toHaveLength(1);
  });

  it('is the empty state when the list holds only the credits: they are not a manuscript', async () => {
    const base = createMockApi();
    const credits = (await base.manuscriptChapters()).chapters.filter((chapter) => chapter.isCredits);
    expect(credits.length).toBe(2);
    mount({ api: createMockApi({ manuscriptChapters: async () => chaptersOf(credits) }) });
    expect(await screen.findByText('This project has no manuscript yet. Import one to begin.')).toBeTruthy();
  });

  it('a "#credits-closing" link goes to the closing credits', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.ch === 'credits:closing' && this.hasAttribute('data-bound') ? 5000 : 0;
    });
    const scrolled: number[] = [];
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value: number) => void scrolled.push(value));
    mount({ at: '/script#credits-closing' });
    await screen.findByRole('heading', { name: 'Closing credits' });
    await waitFor(() => expect(scrolled).toContain(4992));
  });

  // #3821, the owner's steps: go to the closing credits from the chapter list, leave the page, come back.
  it('opens on the closing credits again after the narrator went to them and left the page', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.ch === 'credits:closing' && this.hasAttribute('data-bound') ? 5000 : 0;
    });
    const at = new WeakMap<Element, number>();
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
      return at.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, value: number) {
      at.set(this, value);
    });
    const reader = () => screen.getByRole('region', { name: /Script reader/ });
    const first = mount();
    await firstHeading();
    fireEvent.click(await within(panel('chapters')).findByRole('button', { name: /Closing credits/ }));
    await waitFor(() => expect(at.get(reader())).toBe(4992));
    fireEvent.scroll(reader());
    await waitFor(() => expect(window.localStorage.getItem('narration.script.reader.position.c:/projects/alice-in-wonderland')).toContain('credits:closing'));
    first.unmount();
    mount();
    await firstHeading();
    expect(at.get(reader())).toBe(4992);
  });

  it('shows the banner above the cards; its Fill in opens the setup dialog and the banner steps aside; Save closes it', async () => {
    mount({ api: createMockApi({}, { creditsSetup: true }) });
    const banner = (await screen.findByText(/The credits need 3 values/)).closest('section') as HTMLElement;
    const opening = await waitFor(() => card('Opening credits'));
    expect(banner.compareDocumentPosition(opening) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(banner).getByRole('button', { name: 'Fill in' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Set up the credits' }));
    expect(screen.queryByText(/The credits need 3 values/)).toBeNull();
    fireEvent.change(dialog.getByLabelText('Narrator'), { target: { value: 'Ada Finch' } });
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Set up the credits' })).toBeNull());
  });

  it('Fill in on a credits card opens the same dialog', async () => {
    mount();
    const opening = await waitFor(() => card('Opening credits'));
    await within(opening).findByText(/unresolved token/);
    fireEvent.click(within(opening).getByRole('button', { name: /unresolved token.*Fill in$/ }));
    expect(await screen.findByRole('dialog', { name: 'Set up the credits' })).toBeTruthy();
  });

  it('Record in Booth on the credits cards opens the Booth on them', async () => {
    const { goToBooth } = mount();
    for (const [kind, name] of [
      ['opening', 'Opening credits'],
      ['closing', 'Closing credits'],
    ] as const) {
      await screen.findByRole('heading', { name });
      fireEvent.click(await within(card(name)).findByRole('button', { name: `Record ${name} in Booth` }));
      expect(goToBooth).toHaveBeenLastCalledWith({ credits: kind });
    }
  });

  it('marks the chapter that holds the retail sample and exactly its lines', async () => {
    const base = createMockApi();
    const chapter = withoutCredits((await base.manuscriptChapters()).chapters)[0]!;
    const ids = (await base.manuscriptParagraphIds())[chapter.id] ?? [];
    const sample = {
      startParagraphId: ids[1]!.id,
      endParagraphId: ids[2]!.id,
      startChapterId: chapter.id,
      startLine: 2,
      endChapterId: chapter.id,
      endLine: 3,
      words: 60,
      seconds: 23.2,
    };
    mount({ api: createMockApi({ creditsRetailSample: async () => ({ sample, problem: '' }) }) });
    await firstHeading();
    await waitFor(() => expect(document.querySelectorAll('[data-retail-sample]')).toHaveLength(2));
    const marked = [...document.querySelectorAll('[data-retail-sample]')].map((row) => Number(row.getAttribute('data-paragraph')));
    expect(marked).toEqual([ids[1]!.index, ids[2]!.index]);
    expect(screen.getByText(/Retail sample starts · about 0m 23s/)).toBeTruthy();
    expect(screen.getAllByText('Retail sample')).toHaveLength(1);
  });

  it('marks nothing when no retail sample is picked', async () => {
    mount({ api: createMockApi({ creditsRetailSample: async () => ({ sample: null, problem: '' }) }) });
    await firstHeading();
    expect(document.querySelector('[data-retail-sample]')).toBeNull();
  });
});

describe('view-state-is-one-module', () => {
  it('the tab, the drawer, the word and the selected mark the page shows are the SN-B70 view module’s', async () => {
    mount();
    await firstHeading();
    fireEvent.click(screen.getByRole('tab', { name: 'Notes' }));
    await waitFor(() => expect(view.tab).toBe('marks'));
  });

  it('no file of the page or its layout keeps its own copy of a view-module field', () => {
    const fields = ['tab', 'sel', 'word', 'entryId', 'miss', 'find', 'drawer', 'spyAt'];
    const dir = join(__dirname, 'layout');
    const sources = [
      'ScriptPage.tsx',
      ...readdirSync(dir)
        .filter((name) => /\.tsx?$/.test(name) && !/\.(test|stories)\./.test(name))
        .map((name) => `layout/${name}`),
    ];
    const copies = sources.flatMap((name) => {
      const text = readFileSync(join(__dirname, name), 'utf8');
      return [...text.matchAll(/const \[(\w+), set\w+\] = useState/g)]
        .map((m) => m[1]!)
        .filter((held) => fields.includes(held))
        .map((held) => `${name}: ${held}`);
    });
    expect(copies).toEqual([]);
  });
});

describe('deep-links-from-other-pages', () => {
  it('#p<index> asks the reader for that paragraph and takes the hash off the address', async () => {
    const api = createMockApi();
    const chapters = (await api.manuscriptChapters()).chapters;
    const lines = await api.manuscriptParagraphIds();
    const target = lines[chapters.find((chapter) => chapter.id !== chapters[0]!.id && (lines[chapter.id]?.length ?? 0) > 1)!.id]![1]!;
    const asked: string[] = [];
    function Probe() {
      const [pid] = useScriptView((state) => state.pendingPid);
      if (pid && asked.at(-1) !== pid.paragraphId) asked.push(pid.paragraphId);
      return null;
    }
    render(
      <MemoryRouter initialEntries={[`/script#p${target.index}`]}>
        <ApiProvider api={api}>
          <StudioProvider>
            <CommandRouter>
              <TooltipProvider>
                <Probe />
                <Routes>
                  <Route path="/script" element={<ScriptPage notify={vi.fn()} focusStoryBibleEntity={vi.fn()} />} />
                </Routes>
              </TooltipProvider>
            </CommandRouter>
          </StudioProvider>
        </ApiProvider>
      </MemoryRouter>,
    );
    await firstHeading();
    await waitFor(() => expect(asked).toContain(target.id));
  });

  it('#p<index> into the last chapter, far from where the reader opens, reads that chapter and draws the line (#4405)', async () => {
    const api = createMockApi();
    const chapters = (await api.manuscriptChapters()).chapters;
    const lines = await api.manuscriptParagraphIds();
    const last = chapters.filter((chapter) => (lines[chapter.id]?.length ?? 0) > 0).at(-1)!;
    expect(chapters.indexOf(last)).toBeGreaterThan(2); // past the reader's reach from the first chapter
    const target = lines[last.id]!.at(-1)!;
    mount({ api, at: `/script#p${target.index}` });
    await waitFor(() => expect(document.querySelector(`[data-para="${target.id}"]`)).not.toBeNull());
  });
});

describe('props-match-the-old-page', () => {
  it('takes the props the /script route passes (App.tsx)', () => {
    type Old = {
      notify: ScriptPageProps['notify'];
      focusStoryBibleEntity: (id: string) => void;
      goToEditing?: (chapterId: string) => void;
      goToBooth?: ScriptPageProps['goToBooth'];
    };
    const same: Old = { notify: vi.fn(), focusStoryBibleEntity: vi.fn(), goToEditing: vi.fn(), goToBooth: vi.fn() };
    const asNew: ScriptPageProps = same;
    const back: Old = asNew;
    expect(back).toBe(same);
  });

  it('Record in Booth on a narration chapter calls goToBooth with the chapter', async () => {
    const { goToBooth } = mount();
    await firstHeading();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Record in Booth' }))[0]!);
    expect(goToBooth).toHaveBeenCalledWith({ chapter: 'chapter-1' });
  });
});

beforeEach(() => {
  // The reader remembers its place in storage; each test starts at the top.
  window.localStorage.clear();
});

describe('the keys over the reader', () => {
  it('shows them where they act when Keys is pressed, and nothing under the text until then', async () => {
    mount();
    await firstHeading();
    expect(document.querySelector('[data-keys-layer]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keys' }));
    const keys = document.querySelector('[data-keys-layer]')!;
    for (const label of ['Prep state', 'Select words', 'Chapter', 'Bookmark', 'Search', 'All shortcuts']) expect(keys.textContent).toContain(label);
    expect(keys.textContent).not.toContain('Scroll');
  });
});

describe('the first-time guide of the Script', () => {
  it('tells the narrator once how to use the text, and closing it is kept', async () => {
    // jsdom lays nothing out: give every element a place, so the guide finds what it explains.
    const laid = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 100, 200, 40));
    mockGuides.closed = false;
    const api = createMockApi();
    mount({ api });
    await firstHeading();
    const guide = await screen.findByRole('dialog', { name: 'Guide for this page' });
    expect(guide.textContent).toContain('Select words to mark them, add a note or look them up');
    fireEvent.click(within(guide).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Guide for this page' })).toBeNull());
    await waitFor(async () => expect((await api.settingsForScope('global')).Tips?.[0]?.effectiveValue).toBe('guide.script'));
    laid.mockRestore();
  });
});

describe('dictionary-download-in-place', () => {
  it('offers the dictionary download in place', async () => {
    window.localStorage.setItem('narration.script.definitions', 'local');
    // No credits, so the section at the top of the reader is a chapter, whose words the tab lists.
    const api = createMockApi({ manuscriptChapters: noCreditsList }, { dictionary: 'missing' });
    const install = vi.spyOn(api, 'assetsInstall');
    // A story element named in every chapter, so the Words tab has a row to open whichever chapter the reader reports as in view.
    for (const chapter of withoutCredits((await api.manuscriptChapters()).chapters)) {
      const [line] = await api.manuscriptParagraphs(chapter.id);
      await api.guideCreate(/\p{L}{5,}/u.exec(line!.text)![0], 'Item', []);
    }
    mount({ api });
    await firstHeading();
    const body = () => document.getElementById('railbody')!;
    // A word's row opens its card, which reads the definition from the chosen source.
    fireEvent.click((await within(body()).findAllByRole('row', {}, { timeout: 5000 }))[0]!);
    await waitFor(() => expect(within(body()).getByText(/is not installed/)).toBeTruthy(), { timeout: 5000 });
    expect(install).not.toHaveBeenCalled();
    fireEvent.click(within(body()).getByRole('button', { name: 'Download dictionary' }));
    const question = await screen.findByRole('alertdialog', { name: 'Download the dictionary?' });
    expect(install).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Download dictionary' }));
    await waitFor(() => expect(install).toHaveBeenCalledWith('dictionary', expect.any(String)));
  });
});

// #5046: a B pressed while the list is not read marks the line of the press once the press's own read works.
describe('b-pressed-while-the-bookmarks-are-not-read', () => {
  it('marks the selected line when its own read works', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const api = createMockApi();
    const list = api.bookmarksList.bind(api);
    let fails = true;
    vi.spyOn(api, 'bookmarksList').mockImplementation(() => (fails ? Promise.reject(new Error('the project is locked')) : list()));
    mount({ api });
    await firstHeading();
    await waitFor(() => expect(document.querySelector('p[data-pid="p-2"]')).not.toBeNull());
    await waitFor(() => expect(providedCommands().some((command) => command.id === 'bookmark.menu.retry')).toBe(true));
    selectIn('p-1', 6, 9);
    fails = false;
    press('KeyB', 'b');
    await waitFor(async () => expect(await list()).toHaveLength(1));
    expect((await list())[0]).toMatchObject({ paragraphId: 'p-1', offset: 6 });
  });
});

describe('bookmarks-from-the-jump-menu', () => {
  /** Makes one bookmark in the second paragraph with the keyboard, as a narrator would, and returns it. */
  async function bookmarked(api: NarrationApi) {
    await firstHeading();
    await waitFor(() => expect(document.querySelector('p[data-pid="p-2"]')).not.toBeNull());
    selectIn('p-2', 3, 6);
    press('KeyB', 'b');
    await waitFor(async () => expect(await api.bookmarksList()).toHaveLength(1));
    await screen.findByRole('dialog', { name: 'Edit bookmark' });
    press('Escape', 'Escape');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit bookmark' })).toBeNull());
    window.getSelection()!.removeAllRanges();
    return (await api.bookmarksList())[0]!;
  }

  it('a slow save before a delete leaves the keyboard where the narrator has gone meanwhile (#4685)', async () => {
    const { api } = mount();
    await bookmarked(api);
    let answer = () => {};
    const update = api.bookmarksUpdate.bind(api);
    vi.spyOn(api, 'bookmarksUpdate').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return update(...args);
    });
    fireEvent.click(document.querySelector('[data-bm]')!);
    fireEvent.change(await screen.findByRole('textbox', { name: /label/i }), { target: { value: 'Roses' } });
    fireEvent.click(screen.getByRole('button', { name: 'Delete bookmark' }));
    await waitFor(() => expect(api.bookmarksUpdate).toHaveBeenCalled());
    const elsewhere = document.body.appendChild(document.createElement('input'));
    fireEvent.pointerDown(elsewhere);
    elsewhere.focus();
    await act(async () => answer());
    await waitFor(() => expect(document.querySelector('[data-bm]')).toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('a slow Undo of a delete leaves the keyboard where the narrator has gone meanwhile (#4677)', async () => {
    const { api } = mount();
    await bookmarked(api);
    fireEvent.click(document.querySelector('[data-bm]')!);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete bookmark' }));
    await waitFor(() => expect(document.querySelector('[data-bm]')).toBeNull());
    let answer = () => {};
    const add = api.bookmarksAdd.bind(api);
    vi.spyOn(api, 'bookmarksAdd').mockImplementation(async (...args) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return add(...args);
    });
    act(() =>
      overlay
        .getSnapshot()
        .toasts.find((toast) => toast.text === 'Bookmark deleted.')!
        .action!.onAction(),
    );
    const elsewhere = document.body.appendChild(document.createElement('input'));
    await waitFor(() => expect(api.bookmarksAdd).toHaveBeenCalled());
    elsewhere.focus();
    await act(async () => answer());
    await waitFor(() => expect(document.querySelector('[data-bm]')).not.toBeNull());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it('choosing Bookmark: label in the jump menu scrolls the reader to it', async () => {
    const { api } = mount();
    const bookmark = await bookmarked(api);
    const reader = document.querySelector<HTMLElement>('section[aria-label="Reader"] [role="region"]')!;
    const tops: number[] = [];
    let top = 0;
    Object.defineProperty(reader, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
        tops.push(value);
      },
    });
    const entry = providedCommands().find((row) => row.id === `bookmark.go.${bookmark.id}`);
    expect(entry?.label).toMatch(/^Bookmark: /);
    act(() => entry!.run());
    // The reader is asked once, scrolls, and the bookmark's ribbon pulses.
    await waitFor(() => expect(tops.length).toBeGreaterThan(0));
    await waitFor(() => expect(document.querySelector(`[data-bm="${bookmark.id}"] [data-just-changed]`)).not.toBeNull());
  });

  it('names a bookmark in a chapter the reader has not read by its words (#4405)', async () => {
    const api = createMockApi();
    const chapters = (await api.manuscriptChapters()).chapters;
    const lines = await api.manuscriptParagraphIds();
    const last = chapters.filter((chapter) => (lines[chapter.id]?.length ?? 0) > 0).at(-1)!;
    const line = (await api.manuscriptParagraphs(last.id)).at(-1)!;
    const bookmark = await api.bookmarksAdd(last.id, line.id, 0);
    mount({ api });
    await waitFor(() => expect(providedCommands().find((row) => row.id === `bookmark.go.${bookmark.id}`)?.label).toContain(line.text.slice(0, 12)));
  });

  it('opens at the remembered place, not at a line never reached, when the page is left and opened again (#4405)', async () => {
    const tops = new WeakMap<Element, number>();
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockReturnValue(0);
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
      return tops.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, value: number) {
      tops.set(this, value);
    });
    const api = createMockApi();
    const chapterId = (await api.manuscriptChapters()).chapters[1]!.id;
    const first = mount({ api });
    await firstHeading();
    first.unmount();
    saveReaderPosition({ chapterId, offset: 40 }, DEFAULT_PROJECT_FOLDER);
    act(() => setView({ pendingPid: { chapterId: 'gone-later', paragraphId: 'p-1' } }));
    mount({ api });
    await firstHeading();
    expect(document.querySelector<HTMLElement>('section[aria-label="Reader"] [role="region"]')!.scrollTop).toBe(40);
    expect(view.pendingPid).toBeNull();
  });

  it('Next bookmark with none says No bookmarks yet.', async () => {
    const toast = vi.spyOn(overlay, 'toast');
    mount();
    await firstHeading();
    press('BracketRight', ']', { altKey: true });
    expect(toast).toHaveBeenCalledWith('No bookmarks yet.', { topic: 'bookmark-step' });
    toast.mockClear();
    act(() =>
      providedCommands()
        .find((row) => row.id === 'bookmark.menu.next')!
        .run(),
    );
    expect(toast).toHaveBeenCalledWith('No bookmarks yet.', { topic: 'bookmark-step' });
    toast.mockRestore();
  });
});

describe('search-through-the-jump-menu', () => {
  it('the toolbar has no Find button and the page draws no search bar', async () => {
    mount();
    await firstHeading();
    expect(screen.queryByRole('button', { name: /Find in the manuscript/ })).toBeNull();
    expect(screen.queryByRole('search')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Find in the manuscript' })).toBeNull();
  });

  it('a result chosen in the menu marks every match in the reader, makes the chosen one current, and the menu steps them', async () => {
    mount();
    await firstHeading();
    await waitFor(async () => expect((await searchBook('the')).filter((hit) => hit.group === 'In the script').length).toBeGreaterThan(2));
    const hits = (await searchBook('the')).filter((hit) => hit.group === 'In the script');
    expect(hits[0]!.snippet!.hit.toLowerCase()).toBe('the');
    expect(hits[0]!.sub).toMatch(/¶/);
    act(() => hits[2]!.run());
    expect(view.find).toMatchObject({ open: true, q: 'the', i: 2 });
    await waitFor(() => expect(document.querySelectorAll('mark[data-kind="search"]').length).toBeGreaterThan(2));
    expect(document.querySelectorAll('.a-find-cur')).toHaveLength(1);
    const items = () => currentPageContext()!.items.filter((row) => row.group === 'Search');
    await waitFor(() => expect(items()[0]!.hint).toMatch(/^3 of (the first \d+ of )?\d+ for “the”$/));
    act(() => items()[0]!.run());
    expect(view.find.i).toBe(3);
    press('F3', 'F3', { shiftKey: true });
    await waitFor(() => expect(view.find.i).toBe(2));
    press('Escape', 'Escape');
    await waitFor(() => expect(view.find.open).toBe(false));
    expect(document.querySelectorAll('.a-find-cur')).toHaveLength(0);
  });

  it('/script?find=Alice marks Alice in the reader', async () => {
    mount({ at: '/script?find=Alice' });
    await firstHeading();
    await waitFor(() => expect(view.find).toMatchObject({ open: true, q: 'Alice', i: 0 }));
    expect(screen.queryByRole('search')).toBeNull();
  });

  it('takes the query off the address once read, so Back does not search again', async () => {
    mount({ at: '/script?find=Alice' });
    await firstHeading();
    await waitFor(() => expect(view.find.open).toBe(true));
    press('Escape', 'Escape');
    await waitFor(() => expect(view.find.open).toBe(false));
    expect(view.find.q).toBe('Alice');
  });
});

describe('opening-credits-row', () => {
  it('lists the opening credits above chapter 1 and jumps to the card', async () => {
    mount();
    await firstHeading();
    const list = within(panel('chapters'));
    const row = await list.findByRole('button', { name: /Opening credits/ });
    expect(list.getAllByRole('button')[0]).toBe(row);
    // Nothing is set yet, so the dot says Not started.
    expect(within(row).getByRole('img').getAttribute('data-prep')).toBe('none');
    // jsdom lays nothing out: the opening credits' section is put 1000 px down, and the jump scrolls the reader to it.
    vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.ch === 'credits:opening' && this.hasAttribute('data-bound') ? 1000 : 0;
    });
    const scrolled: number[] = [];
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation((value: number) => void scrolled.push(value));
    fireEvent.click(row);
    await waitFor(() => expect(scrolled).toContain(992));
  });

  it('draws the credits row from the credits own prep state', async () => {
    const api = createMockApi();
    await api.scriptPrepSetChapter('credits:opening', 'prepped');
    mount({ api });
    await firstHeading();
    const row = await within(panel('chapters')).findByRole('button', { name: /Opening credits/ });
    await waitFor(() => expect(within(row).getByRole('img').getAttribute('data-prep')).toBe('prepped'));
  });

  it('lists no credits row when the library has no opening template', async () => {
    mount({ api: createMockApi({ manuscriptChapters: noCreditsList }) });
    await firstHeading();
    expect(within(panel('chapters')).queryByRole('button', { name: /Opening credits/ })).toBeNull();
  });
});

describe('chapter-title-once-and-end-marker-after-its-chapter', () => {
  // The mock's chapter boundary: "End of {previous}", then the card with the title, then the text. The reader's own heading used to
  // sit above the card, so a title showed twice in the text and the new heading came before the previous chapter's end marker.
  it('draws each chapter title once in the text, as the card heading', async () => {
    mount();
    await firstHeading();
    const inText = screen.getAllByRole('heading', { level: 2, name: 'Chapter 1: Down the Rabbit-Hole' }).filter((h) => h.closest('[data-reader]'));
    expect(inText).toHaveLength(1);
    expect(inText[0]!.closest('[data-chapter-id]')).not.toBeNull();
    expect(document.querySelectorAll('[data-reader] [data-bound] > h2')).toHaveLength(0);
  });

  it('puts the end-of-chapter marker after the last paragraph of that chapter and before the next chapter title', async () => {
    mount();
    await firstHeading();
    const ends = await screen.findAllByText(/^End of /);
    const end = ends[0]!;
    const paragraphs = Array.from(document.querySelectorAll<HTMLElement>('[data-reader] [data-para]'));
    const chapterOne = paragraphs.filter((row) => row.dataset.ch === paragraphs[0]!.dataset.ch);
    const last = chapterOne[chapterOne.length - 1]!;
    expect(last.compareDocumentPosition(end) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const next = screen.getByRole('heading', { level: 2, name: 'Chapter 2: The Pool of Tears' });
    expect(end.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

// The loading state (definition-of-done.md state matrix): the page's own columns as blocks while the chapters are read, then the page, the
// empty state or the error with Retry; never a bare line, a blank page or an endless skeleton.
describe('Script loading state', () => {
  const never = () => new Promise<never>(() => {});
  const region = () => screen.queryByRole('group', { name: 'Loading the Script' });

  it('keeps the page title and draws a busy region in the columns while the chapters are read, however long that takes', async () => {
    mount({ api: createMockApi({ manuscriptChapters: never }) });
    expect(await screen.findByRole('heading', { level: 1, name: 'Script' })).toBeTruthy();
    expect(region()?.getAttribute('aria-busy')).toBe('true');
    expect(within(region()!).getByRole('status').textContent).toBe('Reading the manuscript…');
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(region()).toBeTruthy();
    expect(document.querySelector('[data-script-columns]')).toBeNull();
  });

  it('is replaced by the page when the chapters arrive', async () => {
    mount();
    await firstHeading();
    expect(region()).toBeNull();
    expect(screen.getAllByRole('heading', { level: 1, name: 'Script' })).toHaveLength(1);
  });

  it('shows the empty state, not a skeleton, for a manuscript with no chapters', async () => {
    mount({ api: createMockApi({ manuscriptChapters: async () => chaptersOf([]) }) });
    await screen.findByText('This project has no manuscript yet. Import one to begin.');
    expect(region()).toBeNull();
  });

  it('shows the error with Retry, not a skeleton, when the chapters cannot be read, and the skeleton again while Retry reads', async () => {
    let calls = 0;
    const api = createMockApi({
      manuscriptChapters: () => (++calls === 1 ? Promise.reject(new Error('The manuscript could not be read.')) : never()),
    });
    mount({ api });
    const retry = await screen.findByRole('button', { name: /Retry/ });
    expect(region()).toBeNull();
    fireEvent.click(retry);
    await waitFor(() => expect(calls).toBe(2));
  });
});

describe('the reader position across project switches (#4091)', () => {
  /** A host with two books: A (the mock's) and B (its chapter ids prefixed `v-`), switched by `switchTo`, with the attach event the window hears. */
  function twoProjects() {
    const attach = new Set<(state: { attached: boolean }) => void>();
    let other = false;
    let readsOfB = 0;
    const base = createMockApi();
    const api = {
      ...base,
      subscribeProjectAttach: (listener: (state: { attached: boolean }) => void) => {
        attach.add(listener);
        return () => attach.delete(listener);
      },
      manuscriptChapters: async () => {
        const list = await base.manuscriptChapters();
        if (!other) return list;
        readsOfB += 1;
        return { ...list, project: 'C:/Books/B', chapters: list.chapters.map((c) => ({ ...c, id: `v-${c.id}` })) };
      },
      manuscriptParagraphs: (chapterId: string) => base.manuscriptParagraphs(chapterId.replace(/^v-/, '')),
    } as NarrationApi;
    const at = new WeakMap<Element, number>();
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
      return at.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (this: Element, value: number) {
      at.set(this, value);
    });
    const page = (show: boolean, folder: string, refreshProject?: () => void) => (
      <MemoryRouter initialEntries={['/script']}>
        <ApiProvider api={api}>
          <StudioProvider>
            <CommandRouter>
              <TooltipProvider>
                {show ? (
                  <Routes>
                    <Route
                      path="/script"
                      element={<ScriptPage notify={vi.fn()} focusStoryBibleEntity={vi.fn()} projectFolder={folder} refreshProject={refreshProject} />}
                    />
                  </Routes>
                ) : null}
              </TooltipProvider>
            </CommandRouter>
          </StudioProvider>
        </ApiProvider>
      </MemoryRouter>
    );
    const reader = () => screen.getByRole('region', { name: /Script reader/ });
    const stored = (folder: string) => window.localStorage.getItem(projectStorageKey('script.reader.position', folder));
    const narratorScrolls = async (folder: string, top: number) => {
      fireEvent.wheel(reader());
      at.set(reader(), top);
      fireEvent.scroll(reader());
      await waitFor(() => expect(stored(folder)).not.toBeNull());
      return (JSON.parse(stored(folder)!) as { chapterId: string; offset: number }).chapterId;
    };
    const switchTo = (isB: boolean) => {
      other = isB;
      act(() => attach.forEach((listener) => listener({ attached: true })));
    };
    return { page, reader, stored, narratorScrolls, switchTo, at, readsOfB: () => readsOfB };
  }
  const A = DEFAULT_PROJECT_FOLDER;
  const B = 'C:/Books/B';

  // The Script's cache listened for a switch only while a Script page was mounted: a switch made on another page left the old project's chapters in it, and the
  // Script opened on them for the new project and saved the old project's chapter id under the new project's key.
  it("opening the Script for project B with project A's chapter list cached never writes an A chapter id under B's key", async () => {
    const t = twoProjects();
    const view = render(t.page(true, A));
    await firstHeading();
    const chapterOfA = await t.narratorScrolls(A, 250);
    expect(chapterOfA.startsWith('v-')).toBe(false);

    // The switch is made on another page: no Script page is mounted when the project changes.
    view.rerender(t.page(false, A));
    t.switchTo(true);
    view.rerender(t.page(true, B));
    await firstHeading();
    expect(t.stored(B)).toBeNull();
    const chapterOfB = await t.narratorScrolls(B, 400);
    expect(chapterOfB.startsWith('v-')).toBe(true);
    expect((JSON.parse(t.stored(A)!) as { chapterId: string }).chapterId).toBe(chapterOfA);
  });

  it("A to B to A: each project opens at its own place and B never opens at A's", async () => {
    const t = twoProjects();
    const view = render(t.page(true, A));
    await firstHeading();
    await t.narratorScrolls(A, 250);
    view.rerender(t.page(false, A));
    t.switchTo(true);
    view.rerender(t.page(true, B));
    await firstHeading();
    expect(t.at.get(t.reader()) ?? 0).toBe(0);
    await t.narratorScrolls(B, 400);
    view.rerender(t.page(false, B));
    t.switchTo(false);
    view.rerender(t.page(true, A));
    await firstHeading();
    await waitFor(() => expect(t.at.get(t.reader())).toBe(250));
    view.rerender(t.page(false, A));
    t.switchTo(true);
    view.rerender(t.page(true, B));
    await firstHeading();
    await waitFor(() => expect(t.at.get(t.reader())).toBe(400));
  });

  // After an attach while the Script is open, the store can hold B's list before the page is told B's folder: the reader would open B's chapters on A's place.
  it("never draws the new project's chapters under the old project's folder while the page has not heard the new folder", async () => {
    const t = twoProjects();
    const view = render(t.page(true, A));
    await firstHeading();
    t.switchTo(true);
    await waitFor(() => expect(t.readsOfB()).toBeGreaterThan(0));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: /Script reader/ })).toBeNull();
    expect(window.localStorage.getItem(projectStorageKey('script.reader.position', A))).toBeNull();
    view.rerender(t.page(true, B));
    await firstHeading();
    expect(t.reader()).toBeTruthy();
  });

  // The bootstrap that names the new folder can fail: the page then waits on the store's own clock and says so, with Retry (a skeleton with no way out is no state).
  it("a switch whose bootstrap fails does not leave the Script on its skeleton: after the store's give-up time it shows an error with Retry", async () => {
    installTestClock();
    const t = twoProjects();
    const refresh = vi.fn();
    const view = render(t.page(true, A, refresh));
    await firstHeading();
    t.switchTo(true);
    await waitFor(() => expect(t.readsOfB()).toBeGreaterThan(0));
    act(() => void vi.advanceTimersByTime(READ_GIVES_UP_MS - 1000));
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => void vi.advanceTimersByTime(2000));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/still being opened/);
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).toBeNull(); // the wait starts over, with no extra render of the error
    act(() => void vi.advanceTimersByTime(READ_GIVES_UP_MS - 1000));
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => void vi.advanceTimersByTime(2000));
    expect(await screen.findByRole('alert')).toBeTruthy(); // still no folder: it gives up again
    view.rerender(t.page(true, B, refresh));
    await firstHeading();
  });

  it('a folder that changes while the lists still disagree starts the wait over instead of carrying the give-up over', async () => {
    installTestClock();
    const t = twoProjects();
    const view = render(t.page(true, A));
    await firstHeading();
    t.switchTo(true);
    await waitFor(() => expect(t.readsOfB()).toBeGreaterThan(0));
    act(() => void vi.advanceTimersByTime(READ_GIVES_UP_MS + 1000));
    expect(await screen.findByRole('alert')).toBeTruthy();
    view.rerender(t.page(true, 'C:/Books/C'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a slow bootstrap (answering at 4 s) still shows the skeleton, then the new project', async () => {
    installTestClock();
    const t = twoProjects();
    const view = render(t.page(true, A));
    await firstHeading();
    t.switchTo(true);
    await waitFor(() => expect(t.readsOfB()).toBeGreaterThan(0));
    act(() => void vi.advanceTimersByTime(4000));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('region', { name: /Script reader/ })).toBeNull();
    view.rerender(t.page(true, B));
    await firstHeading();
    expect(t.reader()).toBeTruthy();
    // Async: the host's answer, on a timer of its own, is delivered before the next timer fires, as in the app.
    await act(() => vi.advanceTimersByTimeAsync(READ_GIVES_UP_MS * 2));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
