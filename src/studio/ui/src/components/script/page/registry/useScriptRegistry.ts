// What the Script page registers while it is mounted (SNB-7b): its three search sources (the book's on the host, #2775), its items for the jump menu (chapters, Story Bible
// entries, mark types and, while a search shows, its steps), its right-click provider and its keys (Alt+Down and Alt+Up, F3 and Shift+F3,
// the reader's Left and Right, Escape; mock `pages/script/keys.ts`). Each registration is removed when the page unmounts. The page passes
// the handlers that move its own view (show a search on a term, show a mark, go to a chapter); the data, the commands and the search and
// drawer state come from the page's hooks, so nothing here holds state. Ctrl+F is the shell's `jump.page`, not a Script key. The reader's Left and Right are
// the `script.prep.*` rows, so the page passes the Reader no `onStepPrep` of its own.

import { useMemo, useRef } from 'react';
import type { ManuscriptSearchResult } from '../../../../api/contracts/manuscript';
import type { Mark } from '../../../../api/contracts/marks';
import { withoutCredits } from '../../../../chapterKinds';
import { EDITABLE } from '../../../../input/targets';
import { overlay } from '../../../../overlay/overlayService';
import { getSelection } from '../tools/select/getSelection';
import { selectWords, type WordStep, type Words } from '../tools/select/wordSelect';
import { isolatedIfRtl } from '../../../../visibleText';
import { usePageCommands, type PageItem } from '../../../../input/pageCommands';
import { useCommand } from '../../../../input/useCommand';
import { POPOVER_POPUP_SELECTOR } from '../../../primitives/Popover';
import { useContextProvider } from '../../../../registries/context';
import { useAsyncSearchSource, useSearchSource } from '../../../../registries/search';
import type { ChapterNameInput } from '../../../../chapterName';
import { headingName } from '../../../../chapterHeading';
import type { ScriptViewState } from '../data/scriptView';
import { useChapters, useEntries, useMarks, useScriptCommands, useScriptPrep, useScriptView } from '../data/useScriptData';
import { closeFind, escapeClosesFind, quoteTerm, stepFind } from '../tools/find/findState';
import { scriptContextProvider, type MenuHandlers } from './contextProvider';
import { bookSource, marksSource, MANUSCRIPT_GROUP } from './searchSources';
import { clamp } from '../../../../clamp';

export type ScriptRegistryOptions = MenuHandlers & {
  /** The host's whole-book search, cached per term (`useManuscriptSearch`), for the manuscript source. */
  search: (term: string, signal?: AbortSignal) => Promise<ManuscriptSearchResult>;
  /** Where a match is, for its muted line in the menu ("Chapter 3 · ¶ 12"). */
  locationOf: (spot: { chapterId: string; paragraphId: string }) => string;
  /** The search showing in the reader: how many matches Find steps through, how many the book has, and whether its answer is awaited. */
  findCount: () => FindCount;
  /** The Story Bible kinds a selection can be added as. */
  kinds: readonly string[];
  /** The chapter at the top of the reader. */
  currentChapterId: () => string | null;
  /** The paragraph a new keyboard selection begins on: the line `B` would bookmark. */
  startLine?: () => string | undefined;
  /** What Alt+Up and Alt+Down step through and Left and Right step the prep of, in reading order, when the page draws more than the
   * chapters (the credits); the chapters alone when omitted. */
  stops?: ReadonlyArray<ChapterNameInput & { id: string }>;
};

export type FindCount = { steps: number; total: number; searching: boolean };

/** Where the search showing stands, for its menu rows ("3 of 12 for “rabbit”"). The total is exact; past the host's cap Find steps the first ones. */
export function findWhere({ steps, total, searching }: FindCount, i: number, q: string): string {
  if (searching) return `Searching for ${quoteTerm(q)}`;
  if (steps === 0) return `No matches for ${quoteTerm(q)}`;
  const at = Math.min(i, steps - 1) + 1;
  return steps < total ? `${at} of the first ${steps} of ${total} for ${quoteTerm(q)}` : `${at} of ${total} for ${quoteTerm(q)}`;
}

/** A menu or a popover that takes Escape for itself: one is showing, or the key was pressed inside one. */
const LAYER = `[role="menu"], ${POPOVER_POPUP_SELECTOR}`;
const layerOpen = (target: EventTarget | null) => (target instanceof Element && target.closest(LAYER) !== null) || document.querySelector(LAYER) !== null;

/** The reader's scroll area, or the line a jump left the keyboard on (`Reader.tsx`). */
const isReader = (target: EventTarget | null) =>
  target instanceof Element && (target.hasAttribute('data-para') || target.querySelector(':scope > [data-reader]') !== null);

/** The reader, a line of it, or anything in its text but a field: where Shift and the arrows select words. */
const inReader = (target: EventTarget | null) =>
  isReader(target) || (target instanceof Element && target.closest('[data-reader]') !== null && target.closest(EDITABLE) === null);

/** The keyboard is on no control: the page itself, as on arrival. */
const onNothing = (target: EventTarget | null) => target instanceof Element && target.matches('body, main');

/** The line the keyboard is on (a row, a link or a match in it), or the first after a chapter's heading; none for the reader itself. */
const lineAt = (target: Element): string | undefined => {
  const own = (target.closest('[data-para]') ?? target).querySelector(':scope > p[data-pid]');
  const column = target.closest('[data-reader]');
  const after = column && Array.from(column.querySelectorAll('p[data-pid]')).find((p) => target.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING);
  return (own ?? after)?.getAttribute('data-pid') ?? undefined;
};

/** Escape closes Find when no menu is open and no drawer shows; else it closes the drawer, as the mock's does. A menu closes itself. */
const escapePatch =
  (otherLayerOpen: boolean) =>
  (state: ScriptViewState): Partial<ScriptViewState> => {
    if (escapeClosesFind(state, otherLayerOpen)) return closeFind(state);
    return state.drawer === null ? {} : { drawer: null };
  };

const typing = (target: EventTarget | null) => target instanceof Element && target.closest(EDITABLE) !== null;

/** Registers the Script page's search sources, context provider and keys while the caller is mounted. */
export function useScriptRegistry(options: ScriptRegistryOptions): void {
  const chapters = useChapters().value;
  const marks = useMarks();
  const entries = useEntries();
  const prep = useScriptPrep();
  const commands = useScriptCommands();
  const [find, updateView] = useScriptView((state) => state.find);
  const { search, locationOf, findCount, kinds, currentChapterId, stops, ...handlers } = options;
  // The sources and the provider read the latest handlers, so a new function from the page does not register them again.
  const latest = useRef(handlers);
  latest.current = handlers;
  const stable = useMemo(
    () => ({
      openFind: (term: string, index?: number) => latest.current.openFind(term, index),
      showMark: (mark: Mark) => latest.current.showMark(mark),
      showWord: (word: string) => latest.current.showWord(word),
      showEntry: (id: string) => latest.current.showEntry(id),
    }),
    [],
  );

  const chapterList = useMemo(() => withoutCredits(chapters ?? []), [chapters]);
  const marksSnapshot = useMemo(() => ({ types: marks.types, marks: marks.marks }), [marks.types, marks.marks]);

  useAsyncSearchSource(
    useMemo(() => bookSource({ search, locationOf, onFind: stable.openFind }), [search, locationOf, stable]),
    MANUSCRIPT_GROUP,
  );
  useSearchSource(useMemo(() => marksSource(() => marksSnapshot, stable.showMark), [marksSnapshot, stable]));

  useContextProvider(
    useMemo(
      () =>
        scriptContextProvider({
          lists: () => ({ ...marksSnapshot, entries: entries.entries, kinds, chapters: stops ?? chapterList, prepOf: prep.prepOf }),
          commands,
          handlers: () => latest.current,
        }),
      [marksSnapshot, entries.entries, kinds, stops, chapterList, prep.prepOf, commands],
    ),
  );

  // What the jump menu lists first while the Script is showing. Read each time the menu opens, so the selection and the search are the ones it opens on.
  usePageCommands({ id: 'script', label: 'Script', supersedes: ['Chapters'] }, () => {
    const items: PageItem[] = [];
    if (find.open) {
      const counted = findCount();
      const count = counted.steps;
      const none = counted.searching ? 'Still searching' : count === 0 ? 'No matches' : undefined;
      const where = findWhere(counted, find.i, find.q);
      items.push(
        { id: 'search.next', label: 'Next match', group: 'Search', hint: where, icon: 'next', disabledReason: none, run: () => updateView(stepFind(1, count)) },
        {
          id: 'search.prev',
          label: 'Previous match',
          group: 'Search',
          hint: where,
          icon: 'previous',
          disabledReason: none,
          run: () => updateView(stepFind(-1, count)),
        },
        { id: 'search.clear', label: 'Clear the search', group: 'Search', icon: 'close', run: () => updateView(closeFind) },
      );
    }
    for (const chapter of stops ?? chapterList) {
      items.push({
        id: `chapter.${chapter.id}`,
        label: headingName(chapter),
        group: 'Chapters',
        icon: 'goToChapter',
        run: () => latest.current.goToChapter(chapter.id),
      });
    }
    for (const entry of entries.entries) {
      items.push({
        id: `entry.${entry.id}`,
        label: entry.canonical_name,
        group: 'Story Bible',
        hint: entry.category,
        keywords: entry.aliases.map((alias) => alias.text),
        icon: 'locate',
        run: () => stable.showEntry(entry.id),
      });
    }
    const picked = latest.current.selectionAt(document.body);
    for (const type of marks.types) {
      items.push({
        id: `mark-type.${type.key}`,
        label: `Mark the selection as ${type.name}`,
        group: 'Mark types',
        icon: 'markText',
        disabledReason: picked ? undefined : 'Select some text in the reader first',
        run: () => picked && latest.current.composeMark(type.key, picked),
      });
    }
    return items;
  });

  // Alt+Down and Alt+Up carry a modifier, so the router lets them through a field; the check is repeated here.
  const step = (delta: 1 | -1, target: EventTarget | null) => {
    if (typing(target)) return;
    const order = stops ?? chapterList;
    const at = order.findIndex((row) => row.id === currentChapterId());
    const next = order[clamp(Math.max(0, at) + delta, 0, order.length - 1)];
    if (next) latest.current.goToChapter(next.id);
  };
  useCommand('editing.chapter.next', (e) => step(1, e.target));
  useCommand('editing.chapter.prev', (e) => step(-1, e.target));

  // F3 and Shift+F3 step the search the jump menu chose, only while one shows.
  useCommand('script.search.next', () => updateView(stepFind(1, findCount().steps)), find.open);
  useCommand('script.search.prev', () => updateView(stepFind(-1, findCount().steps)), find.open);

  // The chapter in view, or the first, as the reader's own key handling has it.
  const stepPrep = (delta: 1 | -1, target: EventTarget | null) => {
    // Never while words are highlighted, a triple click's or the chapter card's among them: an arrow then is about the words.
    if (!isReader(target) || window.getSelection()?.isCollapsed === false) return;
    const order = stops ?? chapterList;
    const chapter = order.find((row) => row.id === currentChapterId()) ?? order[0];
    if (chapter) void commands.stepPrep(chapter, delta);
  };
  // Words by keyboard (#4382): with words selected, Right and Left move the selection and no chapter's state changes.
  /** The words Escape last dropped: the next Shift+arrow starts there again. */
  const left = useRef<Words | null>(null);
  const stepSelection = (step: WordStep, target: EventTarget | null): boolean => {
    // With the keyboard on nothing they start where B would bookmark.
    if (!inReader(target) && !onNothing(target)) return false;
    const scroller = document.querySelector<HTMLElement>('[data-reader]')?.parentElement;
    // The line the keyboard is on, else the one B would bookmark.
    const line = lineAt(target as Element) ?? latest.current.startLine?.();
    const words = scroller && selectWords(step, scroller, line, left.current);
    if (!words) return false;
    left.current = null;
    overlay.announce(`“${isolatedIfRtl(words.text)}” selected`);
    return true;
  };
  useCommand('script.select.extend', (e) => stepSelection('extend', e.target));
  useCommand('script.select.shrink', (e) => stepSelection('shrink', e.target));
  useCommand('script.prep.prev', (e) => stepSelection('previous', e.target) || stepPrep(-1, e.target));
  useCommand('script.prep.next', (e) => stepSelection('next', e.target) || stepPrep(1, e.target));

  useCommand('script.escape', (e) => {
    // Words selected are dropped first; the next Escape closes what is open.
    const picked = inReader(e.target) ? getSelection() : null;
    if (picked) {
      left.current = picked.multi ? null : picked;
      window.getSelection()?.removeAllRanges();
      return overlay.announce('Selection cleared');
    }
    updateView(escapePatch(layerOpen(e.target)));
  });
}
