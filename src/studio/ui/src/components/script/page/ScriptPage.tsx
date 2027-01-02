import { ariaKeyShortcuts } from '../../../input/hints';
// The rebuilt Script page (SNB-7i; the mock's `pages/script/ScriptPage.tsx`): the chapter list, the continuous reader and the rail
// with its five tabs, drawers at narrower widths, the empty state, and the credits cards re-homed from the old page. It assembles the
// pieces of SN-B741..SN-B762 and the bookmarks of SN-B62 over the data layer of SN-B70; it holds no host data of its own. The selected
// mark, the tab, the word, the entry, Find and the drawer are the SN-B70 view module's; the bookmark gone to is the page's own, as the
// view module leaves bookmarks out. The `/script` route mounts it (App.tsx, SN-B8).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { folderKey } from '../../../projectFolder';
import { useOptionalStoreHandle } from '../../../studio/StudioProvider';
import { PROJECT_STILL_OPENING, READ_GIVES_UP_MS } from '../../../studio/store/createStudioStore';
import { useGuardedAction, useGuardedNavigate } from '../../../studio/drafts/unsavedDrafts';
import type { ScriptViewState } from './data/scriptView';
import { useShowInRail } from './data/useShowInRail';
import type { Bookmark } from '../../../api/contracts/bookmarks';
import type { ManuscriptChapter } from '../../../api/contracts/manuscript';
import type { Mark } from '../../../api/contracts/marks';
import { chapterName } from '../../../chapterName';
import { isNarrationChapter, withoutCredits } from '../../../chapterKinds';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { useLayoutClass } from '../../../hooks/useLayoutClass';
import { CommandScope } from '../../../input/router';
import { useUserKeymap } from '../../../input/useUserKeymap';
import { overlay } from '../../../overlay/overlayService';
import { isListableChapter } from '../../../state';
import { CreditsSetupDialog } from '../../credits/CreditsSetupDialog';
import { LoadError } from '../../layout/LoadError';
import { retailSampleRange } from '../../manuscript/retailSampleRange';
import { focusWhatCameIn } from '../../layout/focusWhatCameIn';
import { useBusyUntilAnswered } from '../../layout/useBusyUntilAnswered';
import { IconButton } from '../../primitives/IconButton';
import { KeysButton } from '../../keys/KeysButton';
import { KeysLayer } from '../../keys/KeysLayer';
import { useKeysShown, useKeysUnderAlt } from '../../../input/useKeysShown';
import { useCommand } from '../../../input/useCommand';
import { useCommandRegistry } from '../../../input/router';
import { ScriptSkeleton } from './layout/ScriptSkeleton';
import { ScriptTitle } from './layout/ScriptTitle';
import { PANEL_FRAME_CLASS } from '../../primitives/panelStyles';
import type { Notify } from '../../primitives/Toast';
import { outOfTabSight } from '../../primitives/tabbables';
import { BOOKMARK_STEP_TOPIC, useBookmarkCommands } from '../bookmarks/model/useBookmarkCommands';
import { useBookmarks } from '../bookmarks/model/useBookmarks';
import { focusIsLost, askFocus, type AskedFocus } from '../../../hooks/focusIsLost';
import type { LineText, Spot } from '../bookmarks/model/selectors';
import { useBookmarkContextMenu } from '../bookmarks/ui/bookmarkContextMenu';
import { dictionaryInstallPrompt } from '../dictionaryInstall';
import { useScriptCredits, useSaveMarkTypes, useWordsHost } from '../scriptPageHost';
import { ChapterCard, HeldChapterCard } from './chapters/ChapterCard';
import { useChosenWph } from '../../schedule/useEffectiveWph';
import { useFileLengthLimit } from '../../master/fileLength';
import { ChapterList } from './chapters/ChapterList';
import {
  useChapters,
  useEntries,
  useFailedReads,
  useManuscriptSearch,
  useMarks,
  useScriptCommands,
  useScriptPrep,
  useScriptView,
  useSpeakers,
} from './data/useScriptData';
import { BookmarkGutter, GutterContext, type GutterState } from './layout/BookmarkGutter';
import { NeedManuscript } from '../../layout/NeedManuscript';
import { FirstUseTip } from '../../../tips/FirstUseTip';
import { RAIL_LABEL, RailPanel, type RailTab } from './layout/RailPanel';
import { ScriptColumns } from './layout/ScriptColumns';
import { chapterIdOfPrepId, CREDITS_ID, creditsKindOfId } from '../../credits/creditsEntries';
import { CREDITS_STOP } from '../../credits/creditsRows';
import { CreditsSetupBanner } from '../../credits/CreditsSetupBanner';
import { CreditsSection } from './chapters/CreditsSection';
import { CREDITS_LABEL } from '../../booth/readerModel';
import type { BoothTarget } from '../../booth/page/boothQuery';
import { endedName, headingName } from '../../../chapterHeading';
import { SpeakerLayer } from './layout/SpeakerLayer';
import { useDeepLink } from './layout/useDeepLink';
import { scriptKeyHints, SCRIPT_FOOTER_SPEC, WORDS_FOOTER_SPEC } from './layout/scriptKeyHints';
import { SkipToRail } from './layout/SkipToRail';
import { useLoadedParagraphs } from './layout/useLoadedParagraphs';
import { Reader } from './reader/Reader';
import { readFindQuery } from './scriptQuery';
import { BibleTab } from './rail/bible/BibleTab';
import { useBibleKinds } from './rail/bible/kinds';
import { ThreadsTab } from './rail/threads/ThreadsTab';
import { WordsTab } from './rail/words/WordsTab';
import type { ReaderSelection } from './registry/contextProvider';
import { useScriptRegistry } from './registry/useScriptRegistry';
import { openFind } from './tools/find/findState';
import { useBookFind } from './tools/find/useBookFind';
import { findWhere, type FindCount } from './registry/useScriptRegistry';
import { getSelection, selectPlace, type ToolSelection } from './tools/select/getSelection';
import { lookupTarget } from './tools/select/lookupTarget';
import { MarkComposer } from './tools/select/MarkComposer';
import { MarksDialog } from './tools/select/MarksDialog';
import { SelectionTool } from './tools/select/SelectionTool';
import { cueValueOf, SpeakerPickList } from '../../booth/reading/SpeakerPickList';
import { suggestionReasonLine } from '../../manuscript/dialogueCues.selectors';
import { scriptSpeakers } from './tools/speaker/scriptSpeakers';
import { TextSettingsPopover } from './tools/text/TextSettings';
import { readerVars } from './tools/text/readerText';
import { useTextPrefs } from './tools/text/useTextPrefs';
import { useParagraphIds, withLines } from '../../../studio/useParagraphIds';
import { apiErrorMessage } from '../../../api/errorMessage';

export type ScriptPageProps = {
  notify: Notify;
  focusStoryBibleEntity: (id: string) => void;
  /** The old page's "Open in Proof". The mock's chapter card has no such button, so this page draws none; kept so the swap is one line. */
  goToEditing?: (chapterId: string) => void;
  /** Record in Booth on a chapter or the credits, or Record from here at a selection. Omitted, nothing offers it. */
  goToBooth?: (target: BoothTarget) => void;
  /** The open project's folder; the reader's remembered place is kept per project under it. */
  projectFolder?: string;
  /** Asks the app for the open project again (its bootstrap): Retry on the page that waited too long for the project's folder. */
  refreshProject?: () => void;
};

/** How long the paragraph of a bookmark just gone to stays lit, as the mock's. */
const BOOKMARK_FLASH_MS = 1600;

/**
 * Whether the store's chapter list was read for the page's own project: 'agrees' (or either is unknown, or there is no store), 'waiting' while it names another one, and
 * 'gave-up' once that has lasted the store's own give-up time (the bootstrap that names the new folder failed), so the page can say so with Retry. `again` starts the wait over.
 */
function useListProject(projectFolder: string | undefined): { state: 'agrees' | 'waiting' | 'gave-up'; again: () => void } {
  const store = useOptionalStoreHandle();
  const readFor = useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.projectOf('chapters'),
    () => undefined,
  );
  const wanted = projectFolder ? folderKey(projectFolder) : '';
  const agrees = !projectFolder || readFor === undefined || readFor === wanted;
  const [attempt, setAttempt] = useState(0);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    setGaveUp(false);
    if (agrees) return;
    const timer = setTimeout(() => setGaveUp(true), READ_GIVES_UP_MS);
    return () => clearTimeout(timer);
    // A folder that changes while the lists still disagree starts the countdown over, and a give-up for the old folder is not carried to the new one.
  }, [agrees, attempt, wanted]);
  const again = () => {
    setGaveUp(false);
    setAttempt((n) => n + 1);
  };
  return { state: agrees ? 'agrees' : gaveUp ? 'gave-up' : 'waiting', again };
}
const noSubscribe = () => () => undefined;

const SCRIPT_KEY_PLACES = { text: '[data-keys-text]', current: '[data-keys-current]', line: 'p', keepClear: '[data-keys-keep]', selection: true };

/** The page: the empty state with no manuscript, the host's sentence when the chapters cannot be read, else the three columns. */
export function ScriptPage(props: ScriptPageProps) {
  const chapters = useChapters();
  const listProject = useListProject(props.projectFolder);
  const navigate = useNavigate();
  const listable = useMemo(() => (chapters.value ?? []).filter(isListableChapter), [chapters.value]);
  // The credits are in the list, but the reader's text, Find, bookmarks and the empty check are about the manuscript's own chapters.
  const manuscript = useMemo(() => withoutCredits(listable), [listable]);
  if (chapters.status === 'error' && chapters.value === undefined) return <LoadError title="Script" message={chapters.message} retry={chapters.retry} />;
  // After a switch the store can hold the new project's list before the page is told the new folder: the reader keeps its place per folder, so it waits for both to agree (#4091).
  if (listProject.state === 'gave-up')
    return (
      <LoadError
        title="Script"
        message={PROJECT_STILL_OPENING}
        retry={() => {
          listProject.again();
          props.refreshProject?.();
        }}
      />
    );
  if (chapters.value === undefined || listProject.state === 'waiting') return <ScriptSkeleton />;
  if (manuscript.length === 0) return <NeedManuscript title="Script" onImport={() => navigate('/')} />;
  return (
    <CommandScope kind="page">
      <ScriptWorkspace {...props} chapters={manuscript} allChapters={chapters.value} />
    </CommandScope>
  );
}

type BookmarkPlace = {
  /** The bookmark last gone to; stepping goes on from it while it is in view. */
  at: string | null;
  /** A bookmark the reader is asked to scroll to, once. */
  pending: { chapterId: string; paragraphId: string; offset: number } | null;
  /** The bookmark whose ribbon pulses. */
  flash: string | null;
};
/** Whether a selection shows in the reader: its own words, not just some of a tall paragraph around them. */
function onScreen({ paragraphId, rect }: { paragraphId: string; rect: DOMRect }): boolean {
  const row = Array.from(document.querySelectorAll<HTMLElement>('[data-para]')).find((item) => item.dataset.para === paragraphId);
  const view = row?.closest('[role="region"]')?.getBoundingClientRect();
  // A reader of no height is one not measured.
  return Boolean(view) && (!view!.height || (rect.bottom >= view!.top && rect.top <= view!.bottom));
}

/** Long enough after the page draws for the reader's restored place to be on screen. */
const ARRIVAL_FOCUS_MS = 300;

/** The paragraph a selection is in and its row, made focusable by script: where the keyboard goes back to. */
function lineOfWords({ paragraphId }: { paragraphId: string }): { paragraph: HTMLElement; row: HTMLElement } | null {
  const paragraph = Array.from(document.querySelectorAll<HTMLElement>('p[data-pid]')).find((item) => item.dataset.pid === paragraphId);
  const row = paragraph?.closest<HTMLElement>('[data-para]');
  if (!paragraph || !row) return null;
  row.tabIndex = -1;
  return { paragraph, row };
}

const NO_PLACE: BookmarkPlace = { at: null, pending: null, flash: null };
const NO_BOOKMARKS: readonly Bookmark[] = [];

function ScriptWorkspace({
  chapters,
  allChapters,
  notify,
  focusStoryBibleEntity,
  goToBooth,
  projectFolder,
}: ScriptPageProps & { chapters: readonly ManuscriptChapter[]; allChapters: readonly ManuscriptChapter[] }) {
  const navigate = useNavigate();
  const leave = useGuardedNavigate();
  const guarded = useGuardedAction();
  const layout = useLayoutClass();
  const marks = useMarks();
  const prep = useScriptPrep();
  const entries = useEntries();
  const kinds = useBibleKinds();
  const speakers = useSpeakers();
  // The text is drawn without what a failed read would add (speaker chips, marks, names, prep), so the page says the failure and offers Retry.
  const failedReads = useFailedReads();
  // The chapter list carries no paragraph ids (#3811): the retail marker, "Go to line" links and a search hit's line number read them apart.
  const lines = useParagraphIds();
  const retryFailed = useCallback(() => Promise.all([failedReads.retry(), lines.retry()]), [failedReads, lines]);
  const unreadAgain = useBusyUntilAnswered(retryFailed);
  const unread = failedReads.message !== '' || Boolean(lines.error);
  const sayUnread = useErrorToast(
    failedReads.message || (lines.error ? `The line numbers could not be read: ${apiErrorMessage(lines.error)}` : ''),
    () => void retryFailed(),
  );
  const [retryFocus] = useState(() => focusWhatCameIn({ fromStart: true }));
  const commands = useScriptCommands();
  const bookmarks = useBookmarks();
  const credits = useScriptCredits();
  const host = useWordsHost();
  // The Words tab asks about the dictionary where it is missing, in place (G17); the prompt reads the asset registry, not this page.
  const wordsHost = useMemo(() => ({ ...host, installPrompt: dictionaryInstallPrompt }), [host]);
  const keymap = useUserKeymap();

  const saveMarkTypes = useSaveMarkTypes(marks.retry);
  const [prefs, setPrefs] = useTextPrefs();
  // The reader's custom properties (`--rs`, `--rl`, `--rw`, `--rf`), which React sets as written.
  const vars = useMemo(() => readerVars(prefs) as CSSProperties, [prefs]);

  const [drawer, update] = useScriptView((state) => state.drawer);
  const [selectedMark] = useScriptView((state) => state.sel);
  const [spyAt] = useScriptView((state) => state.spyAt);
  const [pendingJump] = useScriptView((state) => state.pendingJump);
  const [storedPid] = useScriptView((state) => state.pendingPid);
  // A line asked for on an earlier visit and never reached does not move the reader on this one (#4405): the reader is not handed it, even on
  // the first draw, and it is cleared.
  const [leftover, setLeftover] = useState(storedPid);
  const pendingPid = storedPid === leftover ? null : storedPid;
  useLayoutEffect(() => {
    if (!leftover) return;
    update({ pendingPid: null });
    setLeftover(null);
  }, [leftover, update]);

  // Only the line link decides from these, so it takes no ids older than the manuscript.
  const ownChapters = useMemo(() => withLines(withoutCredits(allChapters), lines.upToDate), [allChapters, lines.upToDate]);
  const order = useMemo(() => chapters.map((chapter) => chapter.id), [chapters]);
  const paragraphs = useLoadedParagraphs(order);
  const inView = spyAt ?? chapters[0]!.id;
  const inViewRef = useRef(inView);
  inViewRef.current = inView;

  const [selection, setSelection] = useState<ToolSelection | null>(null);
  // With words selected the footer says what the keys do with them.
  const words = selection !== null && !selection.multi;
  const hints = useMemo(() => scriptKeyHints(keymap, words), [keymap, words]);
  // #5144: the keys where they act, in the key strip's old place.
  const readerBox = useRef<HTMLDivElement>(null);
  const keys = useKeysShown(false);
  useCommand('keys.toggle', keys.toggle);
  const registry = useCommandRegistry();
  useKeysUnderAlt(keys.shown, [...[...SCRIPT_FOOTER_SPEC, ...WORDS_FOOTER_SPEC].flatMap((spec) => [spec.id, ...(spec.with ?? [])]), 'keys.toggle'], keymap);
  const [composing, setComposing] = useState<{ type: string; selection: ReaderSelection } | null>(null);
  const [definingMarks, setDefiningMarks] = useState(false);
  const [picking, setPicking] = useState<{ cueId: string; anchor: DOMRect; returnTo?: Element | null } | null>(null);
  const [fillingIn, setFillingIn] = useState(false);
  const [place, setPlace] = useState<BookmarkPlace>(NO_PLACE);
  const [editAfterAdd, setEditAfterAdd] = useState<string | null>(null);

  /* ---------- Where things are ---------- */

  const chapterById = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  const lineOf = useCallback(
    (spot: { chapterId: string; paragraphId: string }): string => {
      const chapter = chapterById.get(spot.chapterId);
      // A chapter not read yet (a whole-book search finds text there) still lists its paragraph ids.
      const ids = paragraphs.paragraphsOf(spot.chapterId) ?? lines.ids?.[spot.chapterId] ?? [];
      const n = ids.findIndex((row) => row.id === spot.paragraphId);
      return [chapter ? chapterName(chapter, 'short') : '', n >= 0 ? `¶ ${n + 1}` : ''].filter(Boolean).join(' · ');
    },
    [chapterById, paragraphs, lines.ids],
  );
  const lineText = useCallback<LineText>((b) => paragraphs.paragraphsOf(b.chapterId)?.find((row) => row.id === b.paragraphId)?.text, [paragraphs]);
  const named = useMemo(() => chapters.map((chapter) => ({ id: chapter.id, name: headingName(chapter) })), [chapters]);

  /** Puts the keyboard on the line of some words and selects them again. */
  const backToWords = useCallback((picked: ReaderSelection) => {
    const found = lineOfWords(picked);
    if (!found) return;
    found.row.focus({ preventScroll: true });
    selectPlace(found.paragraph, picked.start, picked.end);
    setSelection(getSelection());
  }, []);

  /* ---------- Showing things ---------- */

  const openRailIfDrawer = useCallback(() => {
    if (layout.medium) update({ drawer: 'rail' });
  }, [layout.medium, update]);
  // A lookup that shows another tab, word or entry replaces the card that holds a typed pronunciation or reply, so it asks first (#3404).
  const showInRailNow = useShowInRail();
  const showInRail = useCallback((patch: Partial<ScriptViewState>) => showInRailNow(patch, openRailIfDrawer), [showInRailNow, openRailIfDrawer]);
  const showMark = useCallback(
    (mark: Mark, scroll = true) => showInRail({ sel: mark.id, tab: 'marks', ...(scroll ? { pendingPid: mark } : {}) }),
    [showInRail],
  );
  const showWord = useCallback((word: string) => showInRail({ tab: 'pron', word }), [showInRail]);
  const showEntry = useCallback((entryId: string) => showInRail({ tab: 'bible', entryId, miss: null, missSel: null }), [showInRail]);
  const toggleDrawer = (which: 'ch' | 'rail') => update((state) => ({ drawer: state.drawer === which ? null : which }));
  // Every jump of the reader to another place (the chapter list, the jump menu's chapters, a deep link, the credits hash) changes the chapter in view and with it what the
  // rail shows, so with a reply, an edit or a pronunciation held it asks first like any other move (#3400, qa-breaker on #3458).
  const goToChapter = useCallback((chapterId: string) => guarded(() => update({ pendingJump: chapterId, drawer: null })), [guarded, update]);
  const goToLink = useCallback(
    ({ chapterId, paragraphId }: { chapterId: string; paragraphId?: string }) =>
      guarded(() => update(paragraphId ? { pendingPid: { chapterId, paragraphId }, drawer: null } : { pendingJump: chapterId, drawer: null })),
    [guarded, update],
  );
  useDeepLink({ chapters: ownChapters, goTo: goToLink, notify });

  // `/script?find=<text>` opens Find on that text once (the Story Bible's Find button), then leaves the address as `/script`.
  const { search, hash } = useLocation();
  useEffect(() => {
    const text = readFindQuery(new URLSearchParams(search));
    if (text === null) return;
    update(openFind(text));
    navigate({ pathname: '/script', search: '' }, { replace: true });
  }, [search, update, navigate]);

  /* ---------- Bookmarks ---------- */

  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);
  const goToBookmark = useCallback(
    (bookmark: Bookmark) => {
      if (bookmark.stale) return void overlay.toast('The text this bookmark marked is no longer in the script.');
      setPlace({ at: bookmark.id, pending: bookmark, flash: bookmark.id });
      update({ drawer: null });
      clearTimeout(flashTimer.current);
    },
    [update],
  );
  const { add: addBookmark } = bookmarks;
  const bookmarkAt = useCallback(
    async (spot: { chapterId: string; paragraphId: string; offset: number }) => {
      // The credits' text is a template, with no line the host can keep a bookmark on.
      if (creditsKindOfId(chapterIdOfPrepId(spot.chapterId))) return void overlay.toast('The credits cannot be bookmarked.');
      // The editor opens on the new bookmark, so its toast carries no Undo (a later Undo would undo what was typed in the editor).
      const added = await addBookmark(spot, { undo: false });
      if (added) setEditAfterAdd(added.id);
    },
    [addBookmark],
  );
  /** The line the reader's header names. */
  const lineInView = useRef<{ chapterId: string; paragraphId: string } | null>(null);
  /** A line of the text, or the reader where there is none, ready to take the keyboard. */
  const lineTarget = useCallback((line: { paragraphId: string } | null): HTMLElement | null | undefined => {
    const reader = document.getElementById('reader')?.querySelector<HTMLElement>('[role="region"]');
    let row = (line && lineOfWords(line)?.row) ?? null;
    // A very short text area (strong zoom) may hold none of that line: the first line in sight takes the keyboard, else the reader (#4678).
    if (row && outOfTabSight(row)) {
      row = Array.from(reader?.querySelectorAll<HTMLElement>('[data-para]') ?? []).find((other) => !outOfTabSight(other)) ?? null;
      if (row) row.tabIndex = -1;
    }
    return row ?? reader;
  }, []);
  /** Puts the keyboard there, without scrolling. */
  const focusLine = useCallback((line: { paragraphId: string } | null) => lineTarget(line)?.focus({ preventScroll: true }), [lineTarget]);
  // Arriving with the keyboard on the page as a whole, as back from the Booth, puts it on the line in view once the reader has drawn its restored place
  // (#4625), or on the reader where no line is in view (a credits card). Once, soon after arriving: never at a later scroll.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (document.activeElement?.tagName === 'MAIN') focusLine(lineInView.current);
    }, ARRIVAL_FOCUS_MS);
    return () => window.clearTimeout(timer);
  }, [focusLine]);
  const onLineInView = useCallback((line: { chapterId: string; paragraphId: string }) => {
    lineInView.current = line;
  }, []);
  /** The selection's start while it is on screen, else the line the header names, else the first line of the chapter in view. */
  const here = useCallback((): { chapterId: string; paragraphId: string; offset: number } | null => {
    const picked = getSelection();
    // A selection scrolled out of sight would put the bookmark where the narrator cannot see it go.
    if (picked && !picked.multi && onScreen(picked)) return { chapterId: picked.chapterId, paragraphId: picked.paragraphId, offset: picked.start };
    if (lineInView.current) return { ...lineInView.current, offset: 0 };
    const first = paragraphs.paragraphsOf(inViewRef.current)?.[0];
    return first ? { chapterId: first.chapterId, paragraphId: first.id, offset: 0 } : null;
  }, [paragraphs]);
  const list = bookmarks.bookmarks ?? NO_BOOKMARKS;
  // A bookmark is named after its line's words, so its chapter is read even when the reader is far from it (#4405).
  const { want } = paragraphs;
  useEffect(() => list.forEach((bookmark) => want(bookmark.chapterId)), [list, want]);
  const stepFrom = useCallback((): Spot | null => {
    const line = lineInView.current;
    // The last bookmark gone to counts only while the header still names its line: it tells two bookmarks on one line apart.
    const last = list.find((bookmark) => bookmark.id === place.at);
    if (last && (!line || last.paragraphId === line.paragraphId)) return { chapterId: last.chapterId, paragraph: last.paragraph, offset: last.offset };
    const picked = getSelection();
    const index = (chapterId: string, paragraphId: string) => paragraphs.paragraphsOf(chapterId)?.find((row) => row.id === paragraphId)?.index ?? null;
    // A selection scrolled away from the header's line is not where the narrator is.
    if (picked && !picked.multi && (!line || picked.paragraphId === line.paragraphId))
      return { chapterId: picked.chapterId, paragraph: index(picked.chapterId, picked.paragraphId), offset: picked.start };
    // From the line's start, a bookmark further along it counts as ahead.
    const chapterId = line?.chapterId ?? inViewRef.current;
    const at = line ? index(line.chapterId, line.paragraphId) : (paragraphs.paragraphsOf(chapterId)?.[0]?.index ?? null);
    return at === null ? null : { chapterId, paragraph: at, offset: -1 };
  }, [list, place.at, paragraphs]);
  useBookmarkCommands({
    bookmarks: bookmarks.bookmarks,
    failure: bookmarks.failure,
    chapters: named,
    lineText,
    onGoTo: goToBookmark,
    onHere: () => {
      const spot = here();
      // The bookmark's editor takes the keyboard, so the words and their toolbar go.
      window.getSelection()?.removeAllRanges();
      setSelection(null);
      if (spot) void bookmarkAt(spot);
    },
    stepFrom,
    onNone: (sentence) => overlay.toast(sentence, { topic: BOOKMARK_STEP_TOPIC }),
  });
  // Deleted from its editor or its menu, a bookmark takes its mark with it, and the keyboard with that: it goes to the line (#4640).
  // Read when a delete runs, so the handler stays one: the menu registered with it is not registered again at every draw.
  const bookmarksNow = useRef({ list, remove: bookmarks.remove });
  bookmarksNow.current = { list, remove: bookmarks.remove };
  const removeBookmark = useCallback(
    async (id: string, ask: AskedFocus = askFocus()) => {
      const line = bookmarksNow.current.list.find((bookmark) => bookmark.id === id);
      // Only from nowhere, or from what is closing: a narrator who has gone on to something else (the jump menu, while the host answers) keeps it.
      // A keyboard left on nothing (the ribbon it was on has gone) is given the line whatever was pressed meanwhile.
      const keep = (asked: AskedFocus) => asked.give(() => lineTarget(line ?? null), { whenLost: true });
      // Its message's Undo leaves the keyboard on the line too, once the toast has gone.
      await bookmarksNow.current.remove(id, (undo) =>
        window.setTimeout(() => {
          keep(undo);
          undo.cancel();
        }),
      );
      // At once, so a Tab pressed straight after Delete goes on from the line; and again once the popup has gone, in case its closing took the keyboard.
      window.setTimeout(() => keep(ask));
      window.setTimeout(() => {
        keep(ask);
        ask.cancel();
      }, ARRIVAL_FOCUS_MS);
    },
    [lineTarget],
  );
  useBookmarkContextMenu(removeBookmark);
  // The bookmark (its ribbon, or the editor opened from it) or the mark (its card in the rail) that has the keyboard: an undo can take it away
  // from under it, and the keyboard goes to its line (#4694).
  const keyboardOn = useRef<string | null>(null);
  const noteKeyboardOn = useCallback((at: Element) => {
    if (at.closest('[data-popover-popup]')) return;
    const holder = at.closest('[data-bm], [data-mark]');
    keyboardOn.current = holder?.getAttribute('data-bm') ?? holder?.getAttribute('data-mark') ?? null;
  }, []);
  useEffect(() => {
    const note = (event: FocusEvent) => noteKeyboardOn(event.target as Element);
    document.addEventListener('focusin', note);
    return () => document.removeEventListener('focusin', note);
  }, [noteKeyboardOn]);
  const heldBefore = useRef<readonly { id: string; paragraphId: string }[]>([]);
  useEffect(() => {
    const now = [...list, ...marks.marks];
    const gone = heldBefore.current.find((held) => held.id === keyboardOn.current);
    heldBefore.current = now;
    if (!focusIsLost()) noteKeyboardOn(document.activeElement!);
    // Taken away from under the keyboard (deleted, or an add undone): the keyboard goes to its line.
    else if (gone && !now.some((held) => held.id === gone.id)) focusLine(gone);
  }, [list, marks.marks, focusLine, noteKeyboardOn]);
  // A bookmark made with B or the menu opens its editor, once its ribbon is drawn.
  useEffect(() => {
    if (!editAfterAdd) return;
    const ribbon = document.querySelector<HTMLElement>(`[data-para] [data-bm="${editAfterAdd}"]`);
    if (!ribbon) return;
    setEditAfterAdd(null);
    // The line can start above the reader (a tall paragraph, a long selection): the editor opens where the narrator sees it, not off the window.
    // Focus first: focus moving into the reader ends its hold on a restored place, which would otherwise undo the scroll.
    ribbon.focus({ preventScroll: true });
    ribbon.scrollIntoView?.({ block: 'nearest' });
    ribbon.click();
  }, [editAfterAdd, list]);

  const byParagraph = useMemo(() => {
    const map = new Map<string, Bookmark[]>();
    for (const bookmark of list) {
      if (bookmark.stale) continue;
      map.set(bookmark.paragraphId, [...(map.get(bookmark.paragraphId) ?? []), bookmark]);
    }
    return map;
  }, [list]);
  const sample = useMemo(() => retailSampleRange(withLines(chapters, lines.ids), credits.retailSample), [chapters, lines.ids, credits.retailSample]);
  const gutter = useMemo<GutterState>(
    () => ({
      bookmarksIn: (paragraphId) => byParagraph.get(paragraphId) ?? NO_BOOKMARKS,
      lineText,
      flashId: place.flash,
      sample,
      zoom: 1,
      onUpdate: bookmarks.update,
      onRemove: removeBookmark,
    }),
    [byParagraph, lineText, place.flash, sample, bookmarks.update, removeBookmark],
  );

  /* ---------- The chapter list's credits rows ---------- */

  // The credits are chapters of the host's list (opening first, closing last; an imported "Opening Credits" chapter replaces the opening one).
  // The chapter list and the reader still draw them as a row and a card of their own, in the same places (`chapters/CreditsSection.tsx`),
  // because they have no paragraphs: their text is the template's preview. Whether they are drawn, and their words, are the list's.
  const openingChapter = useMemo(() => allChapters.find((chapter) => chapter.id === CREDITS_ID.opening), [allChapters]);
  const closingChapter = useMemo(() => allChapters.find((chapter) => chapter.id === CREDITS_ID.closing), [allChapters]);
  const openingRow = openingChapter !== undefined;
  const closingRow = closingChapter !== undefined;
  const openingCredits = useMemo(
    () => (openingRow ? { state: prep.prepOf(CREDITS_STOP.opening), onJump: () => goToChapter(CREDITS_STOP.opening) } : undefined),
    [openingRow, prep, goToChapter],
  );
  const closingCredits = useMemo(
    () => (closingRow ? { state: prep.prepOf(CREDITS_STOP.closing), onJump: () => goToChapter(CREDITS_STOP.closing) } : undefined),
    [closingRow, prep, goToChapter],
  );
  const sectionNames = useMemo(() => new Map(Object.entries(CREDITS_STOP).map(([kind, id]) => [id, CREDITS_LABEL[kind as keyof typeof CREDITS_STOP]])), []);
  const stops = useMemo(
    () => [
      ...(openingRow ? [{ id: CREDITS_STOP.opening, title: CREDITS_LABEL.opening }] : []),
      ...chapters,
      ...(closingRow ? [{ id: CREDITS_STOP.closing, title: CREDITS_LABEL.closing }] : []),
    ],
    [openingRow, closingRow, chapters],
  );

  // `#credits-opening` and `#credits-closing` (Production's credits rows) go to that section once the templates are read and it is drawn,
  // then leave the address as `/script`.
  useEffect(() => {
    const kind = hash === '#credits-opening' ? 'opening' : hash === '#credits-closing' ? 'closing' : null;
    if (!kind || !(kind === 'opening' ? openingRow : closingRow)) return;
    goToChapter(CREDITS_STOP[kind]);
    navigate('/script', { replace: true });
  }, [hash, openingRow, closingRow, goToChapter, navigate]);
  /** Record from here: the Booth on the selection's chapter, starting at its first character. */
  const recordFromHere = useMemo(
    () => goToBooth && ((picked: ReaderSelection) => goToBooth({ chapter: picked.chapterId, from: { paragraphId: picked.paragraphId, offset: picked.start } })),
    [goToBooth],
  );

  /* ---------- Registrations ---------- */

  /** The words last looked up, while the panel that shows them is open: Escape or Close goes back to them. */
  const lookedUp = useRef<ReaderSelection | null>(null);
  const backToText = useCallback(() => {
    const spot = lookedUp.current;
    lookedUp.current = null;
    // From the panel, or from the reader, where a closing drawer hands focus back to what had it. A press or a key in the text has forgotten the words already.
    const at = document.activeElement;
    if (!spot || (at && at !== document.body && !at.closest('[data-panel], #reader'))) return;
    const found = lineOfWords(spot);
    if (!found) return;
    const { paragraph, row } = found;
    row.focus({ preventScroll: true });
    // Scrolled only if the narrator has wheeled the words out of sight meanwhile.
    row.scrollIntoView?.({ block: 'nearest' });
    selectPlace(paragraph, spot.start, spot.end);
  }, []);
  const wasDrawer = useRef(drawer);
  useEffect(() => {
    if (wasDrawer.current === 'rail' && !drawer) backToText();
    wasDrawer.current = drawer;
  }, [drawer, backToText]);
  const lookUp = useCallback(
    (text: string, picked: ReaderSelection) => {
      // Kept only once the panel shows it: a narrator who answers Cancel to the unsaved question has looked nothing up.
      const ask = () => {
        lookedUp.current = picked;
        openRailIfDrawer();
        update((state) => ({ headingAsked: state.headingAsked + 1 }));
      };
      const target = lookupTarget(text, entries.entries);
      // A single word opens its card on the Words tab, with what the dictionaries say (#2595).
      if (target.tab === 'pron') showInRailNow({ tab: 'pron', word: target.word, missSel: picked }, ask);
      else if ('entryId' in target) showInRailNow({ tab: 'bible', entryId: target.entryId, miss: null, missSel: null }, ask);
      else showInRailNow({ tab: 'bible', entryId: null, miss: target.miss, missSel: picked }, ask);
    },
    [entries.entries, showInRailNow, openRailIfDrawer, update],
  );
  // The registry reads the match count when the menu opens or F3 is pressed, so it is a ref, not a dependency that registers the page again.
  const findCountRef = useRef<FindCount>({ steps: 0, total: 0, searching: false });
  const searchBook = useManuscriptSearch();
  useScriptRegistry({
    search: searchBook,
    locationOf: lineOf,
    findCount: () => findCountRef.current,
    kinds,
    currentChapterId: () => inViewRef.current,
    startLine: () => here()?.paragraphId,
    stops,
    selectionAt: () => {
      const picked = getSelection();
      return picked && !picked.multi ? picked : null;
    },
    openFind: (term, index) => update(openFind(term, index)),
    showMark,
    showWord,
    showEntry,
    lookUp,
    copy: (text) => void navigator.clipboard?.writeText(text),
    goToChapter,
    composeMark: (type, picked) => setComposing({ type, selection: picked }),
    recordFromHere,
    pickSpeaker: (cueId, anchor, returnTo) => setPicking({ cueId, anchor, returnTo }),
    bookmarkHere: (picked) => void bookmarkAt({ chapterId: picked.chapterId, paragraphId: picked.paragraphId, offset: picked.start }),
    recordChapter:
      goToBooth &&
      ((chapterId) =>
        goToBooth(
          chapterId === CREDITS_STOP.opening ? { credits: 'opening' } : chapterId === CREDITS_STOP.closing ? { credits: 'closing' } : { chapter: chapterId },
        )),
  });

  /* ---------- Find ---------- */

  const [findState] = useScriptView((state) => state.find);
  // The whole book's matches from the host (#2775): the answer the jump menu's rows came from, so a row opens Find at its own match.
  const bookFind = useBookFind(findState.open, findState.q, searchBook);
  const matches = bookFind.matches;
  findCountRef.current = { steps: matches.length, total: bookFind.total, searching: bookFind.status === 'searching' };
  // Asked to go somewhere else (a chapter, a link, a note, a bookmark, a match): what was looked up is no longer the place to return to, and the drawer
  // that closes with the jump must not take the keyboard back there.
  useLayoutEffect(() => {
    if (pendingJump || pendingPid || place.pending) lookedUp.current = null;
  }, [pendingJump, pendingPid, place.pending]);
  useLayoutEffect(() => {
    lookedUp.current = null;
  }, [findState.asked]);
  // A screen reader hears where the search stands when its answer arrives and at each step.
  const findSaid = findState.open && bookFind.status !== 'searching' ? findWhere(findCountRef.current, findState.i, findState.q) : '';
  const lastSaid = useRef('');
  useEffect(() => {
    if (findSaid) overlay.announce(findSaid);
    // Closing the search takes back what was said about it, unless something else has been said since.
    else if (lastSaid.current && overlay.getSnapshot().announcement === lastSaid.current) overlay.announce('');
    lastSaid.current = findSaid;
  }, [findSaid]);
  const readerFind = useMemo(
    () => (findState.open ? { matches, current: Math.min(findState.i, matches.length - 1), request: findState.asked ?? 0 } : null),
    [findState.open, findState.i, findState.asked, matches],
  );

  /* ---------- The reader's slots ---------- */

  const firstId = chapters[0]!.id;
  const openingWords = openingChapter?.wordCount ?? 0;
  // One read of the pace for every card, not one per card.
  const wph = useChosenWph();
  const lengthLimit = useFileLengthLimit();
  const renderChapterCard = useCallback(
    (chapter: ManuscriptChapter, near: boolean) => {
      if (!near) return <HeldChapterCard chapter={chapter} />;
      const at = order.indexOf(chapter.id);
      return (
        <>
          {sample?.chapterIds.has(chapter.id) && (
            <span className="mb-3 inline-flex w-fit items-center rounded-[var(--radius-tag)] border border-[var(--accent)] px-1.5 py-0.5 font-sans text-xs font-semibold text-[var(--accent-strong)]">
              Retail sample
            </span>
          )}
          <ChapterCard
            chapter={chapter}
            wph={wph}
            lengthLimit={lengthLimit}
            previous={at > 0 ? chapters[at - 1] : undefined}
            ended={
              chapter.id === firstId && openingRow
                ? { name: endedName({ title: CREDITS_LABEL.opening, contentKind: 'opening' }), words: openingWords }
                : undefined
            }
            onRecord={goToBooth && isNarrationChapter(chapter) ? (chapterId) => goToBooth({ chapter: chapterId }) : undefined}
          />
        </>
      );
    },
    [order, firstId, chapters, openingRow, openingWords, goToBooth, sample, wph, lengthLimit],
  );
  const onFillIn = credits.setup ? () => setFillingIn(true) : undefined;
  // "Not now" and Save take away the banner whose button opened the dialog, which leaves the keyboard on the page as a whole (#4625): it goes to the
  // Fill in that is left, or to the reader.
  const backFromFillIn = () => {
    const at = document.activeElement;
    if (at && at !== document.body && at.tagName !== 'MAIN') return;
    const reader = document.getElementById('reader')?.querySelector<HTMLElement>('[role="region"]');
    const fill = Array.from(reader?.querySelectorAll('button') ?? []).find((button) => button.textContent === 'Fill in');
    (fill ?? reader)?.focus({ preventScroll: true });
  };
  const banner = credits.setup?.banner && !fillingIn && (
    // The reader's 8 px top padding and this 4 px put the banner 12 px under the header, the gap the card keeps under it (XSC-15).
    <div className="pt-1 font-sans">
      <CreditsSetupBanner
        state={credits.setup}
        notify={notify}
        onDone={(next) => {
          credits.setSetup(next);
          window.setTimeout(backFromFillIn, ARRIVAL_FOCUS_MS);
        }}
        onFillIn={() => setFillingIn(true)}
      />
    </div>
  );
  const openingSection = (
    <>
      {banner}
      {openingRow && (
        <CreditsSection
          kind="opening"
          wph={wph}
          preview={credits.previews.opening}
          bannerShown={Boolean(banner)}
          onRecord={goToBooth && (() => goToBooth({ credits: 'opening' }))}
          onFillIn={onFillIn}
        />
      )}
    </>
  );
  const last = chapters[chapters.length - 1]!;
  const closingCard = closingRow && (
    <CreditsSection
      kind="closing"
      wph={wph}
      preview={credits.previews.closing}
      ended={{ name: endedName(last), words: last.wordCount }}
      onRecord={goToBooth && (() => goToBooth({ credits: 'closing' }))}
      onFillIn={onFillIn}
    />
  );
  const renderGutter = useCallback((paragraph: Parameters<typeof BookmarkGutter>[0]['paragraph']) => <BookmarkGutter paragraph={paragraph} />, []);

  const onPickSpeaker = useCallback((cueId: string, anchor: DOMRect) => setPicking({ cueId, anchor }), []);
  const picker = useMemo(() => {
    if (!picking) return null;
    const cue = speakers.value?.find((row) => row.id === picking.cueId);
    if (!cue) return null;
    const phrase = speakers.phrasesOf({ id: cue.paragraphId, chapterId: cue.chapterId }).find((row) => row.cueId === cue.id);
    if (!phrase) return null;
    return {
      phrase,
      ...scriptSpeakers(
        entries.entries,
        entries.types,
        speakers.value ?? [],
        paragraphs.paragraphsOf(cue.chapterId) ?? [],
        cue.chapterId,
        chapterById.get(cue.chapterId),
      ),
    };
  }, [picking, speakers, entries.entries, entries.types, paragraphs, chapterById]);

  const [attributing, setAttributing] = useState(false);
  const attributeSpeakers = useCallback(async () => {
    setAttributing(true);
    try {
      await commands.attributeSpeakers();
    } finally {
      setAttributing(false);
    }
  }, [commands]);

  const toolbar: ReactNode = (
    <>
      {/* On a phone-sized page it gives its room to the chapter's name: Alt and its key still work. */}
      <span className="inline-flex max-sm:hidden">
        <KeysButton shown={keys.shown} onToggle={keys.toggle} ariaKeys={ariaKeyShortcuts(keymap['keys.toggle'] ?? [])} />
      </span>
      {/* The message goes after a while; the way to read again stays, first in the group so no other button moves (#3850). */}
      {(unread || unreadAgain.busy) && (
        // Once everything is read the button goes: the keyboard goes to the group's next control.
        <span data-unread-line className="contents">
          <IconButton
            ref={retryFocus}
            action="retry"
            label="Read again what could not be read"
            pending={unreadAgain.busy}
            onClick={() => {
              unreadAgain.run();
              sayUnread();
            }}
          />
        </span>
      )}
      {/* Hidden by a box of its own: a hidden button in its tooltip's box still takes a gap of the row. */}
      <span className="inline-flex min-[1180px]:hidden">
        <IconButton action="chapters" label="Chapters" aria-expanded={drawer === 'ch'} onClick={() => toggleDrawer('ch')} />
      </span>
      <span className="inline-flex min-[1281px]:hidden">
        <IconButton action="sidePanel" label={RAIL_LABEL} aria-expanded={drawer === 'rail'} onClick={() => toggleDrawer('rail')} />
      </span>
      <IconButton action="attributeSpeakers" pending={attributing} onClick={attributeSpeakers} />
      <TextSettingsPopover prefs={prefs} onChange={setPrefs} />
    </>
  );

  /* ---------- The rail ---------- */

  const body = (current: RailTab): ReactNode => {
    switch (current) {
      case 'pron':
        return <WordsTab chapterId={inView} host={wordsHost} />;
      case 'bible':
        return <BibleTab chapterId={inView} host={wordsHost} onOpenStoryBible={focusStoryBibleEntity} />;
      case 'marks':
        return (
          <ThreadsTab
            chapterId={inView}
            lineOf={lineOf}
            onShowInText={(id, shownChapter) => {
              const mark = marks.marks.find((row) => row.id === id);
              if (!mark) return;
              const move = () => update({ pendingPid: mark, drawer: null });
              // Showing a note of the chapter the list is on asks nothing (the card stays, even while a typed reply keeps the list behind the reader); another chapter moves the reader away and asks.
              if (mark.chapterId === shownChapter) move();
              else guarded(move);
            }}
          />
        );
    }
  };

  return (
    <GutterContext.Provider value={gutter}>
      {paragraphs.readers}
      <ScriptColumns
        drawer={drawer}
        onClose={() => update({ drawer: null })}
        chapters={
          <ChapterList
            chapters={chapters}
            currentId={inView}
            onJump={goToChapter}
            onClose={layout.narrow ? () => update({ drawer: null }) : undefined}
            openingCredits={openingCredits}
            closingCredits={closingCredits}
          />
        }
        reader={
          // A selection is read when the pointer or a key lets go, as the mock's reader does.
          <div
            ref={readerBox}
            id="reader"
            className={`relative flex h-full min-h-0 flex-col overflow-hidden ${PANEL_FRAME_CLASS}`}
            // The narrator is back in the text: what was looked up is no longer the place to return to.
            onPointerDownCapture={() => (lookedUp.current = null)}
            onKeyDownCapture={() => (lookedUp.current = null)}
            onMouseUp={() => setSelection(getSelection())}
            onKeyUp={(event) => (event.shiftKey || event.key.startsWith('Arrow') || event.key === 'Escape') && setSelection(getSelection())}
          >
            {/* The mock draws no page title: the reader is the page, so the title is for screen readers only, as the Booth's. */}
            {/* First in the page's order, so a keyboard narrator reaches Got it before the whole book; it is drawn over the reader's top edge. */}
            <FirstUseTip id="script.select-text" used={selection !== null} onGotIt={() => focusLine(lineInView.current)} />
            <ScriptTitle />
            <div className="min-h-0 flex-1">
              <Reader
                chapters={chapters}
                paragraphsOf={paragraphs.paragraphsOf}
                failureOf={paragraphs.failureOf}
                onNeedParagraphs={paragraphs.want}
                sources={{
                  marks: marks.marks,
                  markTypes: marks.types,
                  entries: entries.entries,
                  cues: speakers.value ?? [],
                  types: entries.types,
                }}
                vars={vars}
                onChapterInView={(chapterId) => update({ spyAt: chapterId })}
                pendingJump={pendingJump}
                pendingPid={pendingPid}
                pendingBm={place.pending}
                onHandled={(request) => {
                  if (request === 'chapter') update({ pendingJump: null });
                  else if (request === 'paragraph') update({ pendingPid: null });
                  else {
                    setPlace((current) => ({ ...current, pending: null }));
                    // The pulse is timed from arrival, so a chapter that is slow to read does not use it up.
                    clearTimeout(flashTimer.current);
                    flashTimer.current = setTimeout(() => setPlace((current) => ({ ...current, flash: null })), BOOKMARK_FLASH_MS);
                  }
                }}
                onLineInView={onLineInView}
                chapterListBeside={!layout.narrow}
                find={readerFind}
                activeMarkId={selectedMark}
                renderGutter={renderGutter}
                renderChapterCard={renderChapterCard}
                before={openingSection}
                after={closingCard}
                sectionNames={sectionNames}
                toolbar={toolbar}
                underHeader={<SkipToRail onOpenRail={() => update({ drawer: 'rail' })} />}
                projectFolder={projectFolder}
                onPickSpeaker={onPickSpeaker}
                onShowAnnotation={(id) => {
                  const mark = marks.marks.find((row) => row.id === id);
                  if (mark) showMark(mark, false);
                }}
                onShowEntry={showEntry}
                onTextClick={() => setPlace((current) => (current.at ? { ...current, at: null } : current))}
              />
            </div>
            <KeysLayer
              page={readerBox}
              places={SCRIPT_KEY_PLACES}
              shown={keys.shown}
              onClose={keys.close}
              hints={hints}
              onShowAll={() => registry.run('help.shortcuts')}
            />
          </div>
        }
        onLeaveRail={backToText}
        rail={<RailPanel body={body} onClose={() => update({ drawer: null })} />}
      />
      <SelectionTool
        selection={selection}
        onDismiss={() => setSelection(null)}
        // Escape in the toolbar goes back to the words, still selected.
        onLeave={backToWords}
        onCompose={(type, picked) => setComposing({ type, selection: picked })}
        onDefineMarks={() => setDefiningMarks(true)}
        onRecordHere={recordFromHere}
        onLookUp={lookUp}
      />
      {composing && (
        <MarkComposer
          type={composing.type}
          selection={composing.selection}
          onClose={() => {
            setComposing(null);
            // Saved, or put away: the keyboard is back on the words either way, once the dialog has gone.
            setTimeout(() => backToWords(composing.selection));
          }}
          returnFocus={() => lineOfWords(composing.selection)?.row ?? null}
        />
      )}
      {definingMarks && <MarksDialog saveMarkTypes={saveMarkTypes} onClose={() => setDefiningMarks(false)} />}
      {picking && picker && (
        <SpeakerLayer anchor={picking.anchor} returnTo={picking.returnTo} onClose={() => setPicking(null)}>
          <SpeakerPickList
            id="script-speakers"
            speakers={picker.names}
            speaker={picker.phrase.speaker?.canonical_name ?? ''}
            confirmed={picker.phrase.state === 'confirmed'}
            unknown={picker.phrase.state === 'unknown'}
            narration={picker.phrase.state === 'narration'}
            inChapter={picker.inChapter}
            aliases={picker.aliases}
            reason={picker.phrase.reason?.trim() ? suggestionReasonLine(picker.phrase.reason.trim()) : undefined}
            onPick={(choice) => {
              const entryId =
                typeof choice !== 'string'
                  ? cueValueOf(choice)
                  : choice === picker.phrase.speaker?.canonical_name
                    ? picker.phrase.speaker.id
                    : picker.entryOf.get(choice);
              if (entryId) void commands.confirmSpeaker(picking.cueId, entryId);
              setPicking(null);
            }}
          />
        </SpeakerLayer>
      )}
      {fillingIn && credits.setup && (
        <CreditsSetupDialog
          state={credits.setup}
          notify={notify}
          onDone={(next) => {
            credits.setSetup(next);
            setFillingIn(false);
            window.setTimeout(backFromFillIn, ARRIVAL_FOCUS_MS);
          }}
          onMoreFields={() => leave('/settings#credits')}
        />
      )}
    </GutterContext.Provider>
  );
}
