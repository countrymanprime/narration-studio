import { withoutCredits } from '../../chapterKinds';
import { subscribePronunciationChanged } from '../../studio/commands/pronounce';
import { LoadError } from '../layout/LoadError';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { historyEntryKey, recordShownBible, shownBible } from './chosenEntry';
import { noteBoxes, startAtTop } from '../layout/PageScroll';
import { useGuardedAction, useGuardedNavigate, useUnsavedDrafts } from '../../studio/drafts/unsavedDrafts';
import type { ChapterWithLines } from '../../api/contracts/manuscript';
import type { GuideEntity, GuideType } from '../../types';
import { CommandScope } from '../../input/router';
import { usePageCommands } from '../../input/pageCommands';
import { useApi } from '../../api/ApiContext';
import { useRequestOut } from '../../hooks/useRequestOut';
import { holdFocusOnSecondButtonClick, pressIsClickThrough } from '../primitives/echoGuard';
import { Button } from '../primitives/Button';
import { IconButton } from '../primitives/IconButton';
import { Heading } from '../primitives/Heading';
import { Panel } from '../primitives/Panel';
import { NeedManuscript } from '../layout/NeedManuscript';
import { PANEL_FRAME_CLASS } from '../primitives/panelStyles';
import { chapterCount, entryFlagged, reviewCount } from './entryList';
import {
  DEFAULT_KINDS,
  chooseSort,
  filterCount,
  filterEntries,
  hasPronunciation,
  kindCounts,
  loadEntrySort,
  pickSort,
  saveEntrySort,
  searchWords,
  sortRows,
  type ColumnKey,
  type EntrySort,
} from './entryTableModel';
import { evidenceLinks } from './evidenceLinks';
import { useHearEntry } from './useHearEntry';
import { PreviewVoicePrompt, type PreviewAssetRequired } from './PreviewVoicePrompt';
import { ActionsMenu } from './ActionsMenu';
import { EntryTable, type EntryTableHandle } from './EntryTable';
import { useBulkDelete } from './useBulkDelete';
import { useEntrySelection } from './useEntrySelection';
import { SortMenu } from './SortMenu';
import { useQueueFocus } from './useQueueFocus';
import { useRowRemoval } from '../../hooks/useRowRemoval';
import { FilterChips, FilterMenu, NO_FILTER, type FilterChoice, type FilterCounts } from './FilterMenu';
import { ScanStatus } from './suggested/panel/ScanStatus';
import { useSuggestions } from './suggested/panel/useSuggestions';
import { moreActionsButton } from './moreActionsButton';
import { openImportDialog } from './suggested/import/openImportDialog';
import { AcceptedClaims } from './suggested/row/AcceptedClaims';
import { SuggestionList } from './suggested/row/SuggestionList';
import { kindLabel as suggestionKind, reviewable, unattached, verifyCount, verifyOf } from './suggested/row/selectors';
import { useStartScan } from './suggested/scan/useStartScan';
import { GuideDetail, type EntryCommand } from './GuideDetail';
import { ReadNotice } from './ReadNotice';
import { useReadsMessage, useToldRead } from './useToldRead';
import { useContextProvider, type ContextProvider } from '../../registries/context';
import { addressPath, readAddress } from '../../navigation/address';
import { SamplePlayerAnnouncement } from '../voicesamples/SamplePlayButton';
import { useSamplePlayer } from '../voicesamples/useSamplePlayer';
import { VoiceDataPanel } from './VoiceDataPanel';
import { Icon } from '../primitives/Icon';
import { SearchField } from '../primitives/SearchField';
import type { Notify } from '../primitives/Toast';
import { useJustChanged } from '../primitives/changeHighlight';
import { GuideDetailSkeleton, GuideListSkeleton } from './GuideSkeleton';
import { plural } from '../../plural';
import { useReadChaptersWithLines } from '../../studio/useParagraphIds';

/** After a Retry that worked the keyboard is on the first row's own control. */
const focusEntries = focusWhatCameIn({ within: 'tbody' });

// A brand-new entity has no backend record at all until a category is chosen
// (see GuideDetail's isNewDraft handling) - this is a purely local stand-in
// for the form to render against, never sent anywhere.
const emptyGuideEntity = (name: string): GuideEntity => ({
  id: '',
  canonical_name: name,
  aliases: [],
  category: 'Draft',
  occurrences: [],
  occurrence_count: 0,
  pronunciation: { ipa: '', source: '', confidence: '' },
  description: { text: '', evidence: {} },
  personality_notes: [],
  relationships: [],
  properties: [],
  locked: false,
  review_state: 'reviewed',
});

type GuideProps = {
  notify: Notify;
  goToManuscript: (chapter: string, paragraph: number) => void;
  /** False until a manuscript is imported: the page asks for one instead of reading the Story Bible (the mock's `NeedManuscript`). */
  hasManuscript?: boolean;
  /** Opens the import flow, from the ask for a manuscript. */
  onImport?: () => void;
  /** The ask for a manuscript when the page draws it itself (with the import in place); else `onImport` goes to the import. */
  needManuscript?: ReactNode;
};

export function Guide({ hasManuscript = true, onImport, needManuscript, ...rest }: GuideProps) {
  return hasManuscript ? <GuideLoaded {...rest} /> : (needManuscript ?? <NeedManuscript title="Story Bible" onImport={onImport} />);
}

function GuideLoaded({ notify, goToManuscript }: Pick<GuideProps, 'notify' | 'goToManuscript'>) {
  const api = useApi();
  const readChapters = useReadChaptersWithLines();
  const location = useLocation();
  const routerNavigate = useGuardedNavigate();
  const guarded = useGuardedAction();
  const unsaved = useUnsavedDrafts();
  // The registry's identity changes with what it holds; `load` must not.
  const keptNow = useRef(unsaved);
  keptNow.current = unsaved;
  // The entry a hand-off asked for (`#<entity id>`), read by the typed address module. A malformed address is the route gate's to show;
  // here it asks for nothing.
  const asked = useMemo(() => readAddress('story-bible', { search: location.search, hash: location.hash }), [location.search, location.hash]);
  const entityId = asked.kind === 'address' && asked.address.page === 'story-bible' ? asked.address.entity : undefined;
  // An entry the address named that the list does not have: said with a way out instead of opening a different entry unannounced.
  const [unknownEntity, setUnknownEntity] = useState<string>();
  const [rows, setRows] = useState<GuideEntity[]>([]);
  // False until the entries have been read once, so "No entries match" is told apart from "still reading".
  const [entriesRead, setEntriesRead] = useState(false);
  // Back and Forward open what the page showed there; a link or the menu starts as ever.
  const navigationType = useNavigationType();
  const [before] = useState(() => (navigationType === 'POP' ? shownBible(historyEntryKey(location.key)) : undefined));
  const [selectedId, setSelectedId] = useState(before?.entry);
  // The entry that was open there, until the first read says whether it still exists.
  const putBack = useRef(before?.entry);
  const [query, setQuery] = useState(before?.query ?? '');
  // What the Filter menu keeps (SNB-D3): kinds (several at once), Pronunciation and Show. The search text is `query`.
  const [filter, setFilter] = useState<FilterChoice>(before?.filter ?? NO_FILTER);
  useEffect(() => {
    recordShownBible(historyEntryKey(location.key), { entry: selectedId, query, filter });
  }, [selectedId, query, filter, location.key]);
  // Another entry is a new box at its top, though one of its name may have been left further down.
  useEffect(() => noteBoxes(detailRef.current), [selectedId]);
  // The host's list of types: the Filter menu's kinds, and the colour each row is drawn in (SN-B95). Until it is read the menu has no kinds.
  const [types, setTypes] = useState<GuideType[]>([]);
  const detailRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<EntryTableHandle>(null);
  const [voiceDataOpen, setVoiceDataOpen] = useState(false);
  // The page's one voice-sample player: every entry's Voice samples section and the Voice data panel share it, so only one sample plays.
  const samplePlayer = useSamplePlayer();
  const [sort, setSort] = useState<EntrySort>(loadEntrySort);
  // The suggestions the host lists (SN-X42): an entry with one still to verify needs review, and cannot be marked reviewed (SNB-3b).
  const found = useSuggestions();
  const { suggestions } = found;
  // A suggestion with no entry yet, chosen from the loose rows above the entries: the detail shows its row instead of an entry.
  const [looseId, setLooseId] = useState<string | null>(null);
  const [chapters, setChapters] = useState<ChapterWithLines[]>([]);
  const [pendingNewEntity, setPendingNewEntity] = useState<{ name: string; n: number; keptKey?: string }>();
  // Each new entry gets its own panel, so a late answer for the one before finds it gone (#4522).
  const drafts = useRef(0);
  // Memoized so the object identity only changes when a draft opens/closes,
  // not on every Guide re-render - GuideDetail resets its local form state
  // whenever the `entity` prop identity changes, so a fresh object per
  // render would silently discard whatever the user just typed.
  const newEntityDraft = useMemo(() => (pendingNewEntity ? emptyGuideEntity(pendingNewEntity.name) : undefined), [pendingNewEntity]);

  // The entry to open once the entries are read: it outlasts a read that fails, so any Retry opens it, until the narrator opens a row or works in the open entry.
  const wanted = useRef<string>(undefined);
  // It is a new entry whose panel is closing: the panel's own text, still held while it does, is saved and is not in the way.
  const justCreated = useRef(false);
  // The first read failing leaves the page with nothing to show, so it gets an inline error and Retry; a later one keeps the rows on screen,
  // says so in a message and leaves a Retry in the list panel (#3850).
  const forget = () => {
    wanted.current = undefined;
    justCreated.current = false;
  };
  const entries = useToldRead({
    what: 'The Story Bible entries',
    ask: async () => {
      const want = wanted.current;
      try {
        return { want, next: await api.guideEntities() };
      } catch (error) {
        justCreated.current = false;
        throw error;
      }
    },
    show: ({ want, next }) => {
      // Asked for before this read began and not answered since: only then does the read decide which entry is open.
      const asked = want === wanted.current ? want : undefined;
      // Text being typed in the open entry is worth more: a read, which may be nobody's press, neither drops it nor asks about it.
      const selectId = asked !== selectedId && !justCreated.current && keptNow.current.heldNow().length > 0 ? undefined : asked;
      if (want === wanted.current) forget();
      setEntriesRead(true);
      setRows(next);
      // The entry Back was to open has been deleted: the places are another entry's, so the page starts at the top.
      if (putBack.current !== undefined && !next.some((row) => row.id === putBack.current)) startAtTop(detailRef.current);
      putBack.current = undefined;
      // Text kept for an entry that has gone (deleted, merged away, removed by a scan) has nowhere to go back to (#4540).
      const prefix = keptNow.current.keyFor('story-bible-entry:');
      for (const key of keptNow.current.keptKeys()) if (key.startsWith(prefix) && !next.some((row) => prefix + row.id === key)) keptNow.current.forget(key);
      // Only a load that was asked for an entry decides this: the reload that follows the hash being dropped must not clear it.
      if (selectId !== undefined) setUnknownEntity(next.some((row) => row.id === selectId) ? undefined : selectId);
      setSelectedId((current) => (next.find((row) => row.id === (selectId ?? current)) || next.find((row) => row.category !== 'Draft'))?.id);
    },
  });
  const { read: readEntries } = entries;
  const load = useCallback(
    (selectId?: string): Promise<void> => {
      if (selectId !== undefined) wanted.current = selectId;
      return readEntries();
    },
    [readEntries],
  );
  useEffect(() => {
    void load(entityId);
    if (entityId) routerNavigate('/story-bible', { replace: true });
  }, [entityId, load, routerNavigate]);
  // The chapters, for Appears in and for where a suggestion's quote is; without them those sections stay empty. A read of them or of the types that
  // failed is said in the list panel, never dropped (the page works on without them).
  const chaptersMissed = useRef(false);
  const chaptersRead = useToldRead({
    what: 'The chapters',
    ask: () => readChapters(chaptersMissed.current),
    show: (list) => setChapters(withoutCredits(list)),
  });
  const chaptersFailed = chaptersRead.again.unread;
  chaptersMissed.current = chaptersFailed;
  const typesRead = useToldRead({ what: 'The entry types', ask: () => api.guideTypes(), show: setTypes });
  const { read: readTheChapters } = chaptersRead;
  const { read: readTheTypes } = typesRead;
  const typesFailed = typesRead.again.unread;
  useEffect(() => void readTheChapters(), [readTheChapters]);
  useEffect(() => void readTheTypes(), [readTheTypes]);
  // One Retry for everything the list panel misses, and one message for what no notice in the panel says (#3850).
  const unread = [entries.again, found.again.list, found.again.sources, found.again.scan, typesRead.again, chaptersRead.again].filter((read) => read.unread);
  // Before the entries were read once, their failure is the page's own.
  const readAgain = useReadsMessage([...(entriesRead ? [entries.again] : []), found.again.list, found.again.sources, found.again.scan], 'the Story Bible', [
    typesRead.again,
    chaptersRead.again,
  ]);
  // A decision changes the list here at once, and an accepted suggestion can change an entry, so the entries are read again.
  const { changed } = found;
  // The entry a decision (or its Undo) changed is highlighted once in the list (changeHighlight.ts).
  const { changed: justChanged, mark: markChanged } = useJustChanged();
  const decided = useCallback(
    (decision: Parameters<typeof changed>[0]) => {
      changed(decision);
      const [entryId] = decision.entryIds;
      if (entryId) markChanged(entryId);
      void load();
    },
    [changed, load, markChanged],
  );
  // The scan's toast sends the narrator here with `{ show: 'review' }` (jobEnded.ts), so the suggestions it added are what the list shows.
  // The state is spent once read, so a reload or a later visit opens the list as the narrator left it.
  const askedShow = (location.state as { show?: unknown } | null)?.show;
  useEffect(() => {
    if (askedShow !== 'review') return;
    setFilter((current) => ({ ...current, show: 'review' }));
    routerNavigate(location.pathname, { replace: true, state: null });
  }, [askedShow, location.key, location.pathname, routerNavigate]);
  const scanStart = useStartScan({ scan: found.scan.start, onImported: () => void load() });
  const links = useMemo(() => evidenceLinks(chapters, goToManuscript), [chapters, goToManuscript]);
  // Each chapter's place in the book, for the Sort menu's Book order.
  const chapterOrder = useMemo(() => new Map(chapters.map((chapter, place) => [chapter.id, place])), [chapters]);
  // A build that ends while the narrator is elsewhere on this page still refreshes the entries.
  useEffect(() => api.subscribeJobEnded((event) => event.kind === 'story_bible' && void load()), [api, load]);
  // A pronunciation changed on another page (Script's Words) or undone from History is read again: the entries are its one store (#2595).
  useEffect(() => subscribePronunciationChanged(() => void load()), [load]);

  // A Draft entry (a brand new, not-yet-categorized entity) is hidden from
  // every tab/search except while it's the one open in the detail pane - it
  // isn't a "real" browsable entry until it has a category.
  const visible = rows.filter((row) => row.category !== 'Draft' || row.id === selectedId);
  const toReview = reviewCount(visible, suggestions);
  const kinds = useMemo(() => types.map((type) => type.name), [types]);
  // A kind the narrator renamed or removed in Settings leaves the filter with it, so the list never keeps a kind nobody can untick.
  const chosen: FilterChoice = { ...filter, kinds: filter.kinds.filter((name) => kinds.includes(name)) };
  const verifyOnly = chosen.show === 'verify';
  const tableKinds = kinds.length > 0 ? kinds : DEFAULT_KINDS;
  const filters = { ...chosen, query, suggestions };
  const filtered = filterEntries(visible, filters);
  const sorted = sortRows(filtered, sort, { kinds: tableKinds, suggestions, chapterOrder });
  const counts = kindCounts(visible);
  const selected = rows.find((row) => row.id === selectedId);
  // The entry the pane is about: none while a new one is being added, or its suggestions would be decided from the draft (#4616).
  const shown = pendingNewEntity ? undefined : selected;
  const toVerifyAll = verifyCount(suggestions);
  const loose = verifyOnly ? unattached(suggestions) : [];
  const looseChosen = loose.find((suggestion) => suggestion.id === looseId);
  const orderedIds = useMemo(() => sorted.map((row) => row.id), [sorted]);
  const ticks = useEntrySelection(orderedIds);
  // A delete sent by an earlier visit ends with nobody to read the entries again, so the page does (#4972).
  const requests = useRequestOut(api);
  const [earlier] = useState(() => requests.countOut('entry-delete') > 0);
  const deletesOut = requests.countOut('entry-delete');
  const readAfterEarlier = useRef(false);
  useEffect(() => {
    if (!earlier || readAfterEarlier.current || deletesOut > 0) return;
    readAfterEarlier.current = true;
    void load();
  }, [earlier, deletesOut, load]);
  const bulk = useBulkDelete({ entries: sorted, selection: ticks, openId: selected?.id, reload: () => load(), notify, guarded });
  const openHidden = selected !== undefined && !pendingNewEntity && !looseChosen && !sorted.some((row) => row.id === selected.id);
  const filtering = query.trim() !== '' || filterCount(filters) > 0;
  const verifying = chosen.show === 'verify';
  const queue = useQueueFocus({
    queue: verifying ? [...loose.map(({ id }) => ({ id, loose: true })), ...sorted.map(({ id }) => ({ id, loose: false }))] : null,
    current: looseChosen ? { id: looseChosen.id, loose: true } : shown ? { id: shown.id, loose: false } : undefined,
    version: suggestions,
    open: (row) => {
      // The row takes the keyboard once it is the one open, after the question about held text when there is one (#4727).
      if (!row.loose) return selectRow(row.id, () => setRowToFocus(row.id));
      guarded(() => {
        setPendingNewEntity(undefined);
        setLooseId(row.id);
        setRowToFocus(row.id);
      });
    },
    detail: detailRef,
    held: () => unsaved.heldNow().length > 0,
  });
  // A chip removed hands the keyboard to the next one, else the one before, else Filter (#4727).
  const filterBar = useRef<HTMLDivElement>(null);
  const removingFilter = useRowRemoval(filterBar, 'filter-chip', undefined, (bar) => bar.querySelector<HTMLElement>('button[aria-label^="Filter"]'));
  const clearFilters = () => {
    setQuery('');
    setFilter(NO_FILTER);
  };
  const filterCounts: FilterCounts = {
    kinds: counts,
    all: visible.length,
    withPron: visible.filter(hasPronunciation).length,
    toReview,
    toVerify: toVerifyAll,
  };
  const keepSort = (next: EntrySort) => {
    setSort(next);
    saveEntrySort(next);
  };
  const chooseColumn = (column: ColumnKey) => keepSort(chooseSort(sort, column));

  // No backend record is created here - see GuideDetail's isNewDraft prop.
  // Navigating away or picking a different row just discards this, matching
  // a "doesn't exist until saved" model instead of create-then-delete.
  // It replaces the entry being edited, so it asks first when that holds text (#3404).
  const openNewEntry = (keptKey?: string) =>
    guarded(() => {
      const base = 'New entity';
      const taken = (text: string) => rows.some((row) => row.canonical_name.toLowerCase() === text.toLowerCase());
      // The first number nobody has used, not one past the row count (which skipped numbers once entries had been deleted).
      let next = 2;
      while (taken(`${base} ${next}`)) next += 1;
      const name = taken(base) ? `${base} ${next}` : base;
      // A loose suggestion on screen gives way, or the new entry would open hidden behind it (#4616).
      setLooseId(null);
      setPendingNewEntity({ name, n: (drafts.current += 1), keptKey });
    });
  // A new entry that was not created comes back with its name (#4540), from its message or from Add entry itself.
  const openNewEntryNow = useRef(openNewEntry);
  openNewEntryNow.current = openNewEntry;
  const addEntity = () => openNewEntry(unsaved.keptKeys().find((key) => key.startsWith(unsaved.keyFor('story-bible-new:'))));
  const newFromMessage = (key: string) => {
    if (pageOpen.current) openNewEntryNow.current(key);
    else routerNavigate('/story-bible', { state: { newEntry: key } });
  };
  const askedNew = (location.state as { newEntry?: string } | null)?.newEntry;
  useEffect(() => {
    if (!askedNew) return;
    openNewEntryNow.current(askedNew);
    routerNavigate(location.pathname, { replace: true, state: null });
  }, [askedNew, location.key, location.pathname, routerNavigate]);
  // Another row replaces the entry being edited (or the new one being named), so it asks first when that holds text.
  // `after` runs only once the move goes ahead (a command for the entry it opens): a Cancel must not leave it queued for the next time the entry is opened (#3457).
  const selectRow = (id?: string, after?: () => void) => {
    // The entry already open, with no new entry or loose suggestion in front of it, goes nowhere: nothing to ask about (a press on its own row, or its own Hear).
    if (id !== undefined && id === selectedId && !pendingNewEntity && !looseId) {
      forget();
      after?.();
      return;
    }
    guarded(() => {
      forget();
      setPendingNewEntity(undefined);
      setLooseId(null);
      setSelectedId(id);
      after?.();
    });
  };
  // Open on a message that outlives the panel that raised it (#4522): the row is chosen as the page stands when pressed, not as it stood then,
  // and focus goes to the row as a press on it would put it. Pressed after the narrator has left the page, it goes there by the entry's address.
  const selectRowNow = useRef(selectRow);
  selectRowNow.current = selectRow;
  const pageOpen = useRef(true);
  useEffect(() => {
    pageOpen.current = true;
    return () => {
      pageOpen.current = false;
    };
  }, []);
  const [rowToFocus, setRowToFocus] = useState<string>();
  useEffect(() => {
    if (!rowToFocus || !(rows.some((row) => row.id === rowToFocus) || suggestions.some((suggestion) => suggestion.id === rowToFocus))) return;
    // After the message has gone and handed focus back.
    const timer = window.setTimeout(() => {
      tableRef.current?.focusRow(rowToFocus);
      setRowToFocus(undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [rowToFocus, rows, suggestions]);
  const openFromMessage = (id: string) => {
    if (pageOpen.current) selectRowNow.current(id, () => setRowToFocus(id));
    // Not by the entry's address: the page may have been opened again since, with text typed in another entry, and only its own move asks about that.
    else routerNavigate('/story-bible', { state: { openEntry: id } });
  };
  const askedOpen = (location.state as { openEntry?: string } | null)?.openEntry;
  useEffect(() => {
    if (!askedOpen) return;
    selectRowNow.current(askedOpen, () => setRowToFocus(askedOpen));
    routerNavigate(location.pathname, { replace: true, state: null });
  }, [askedOpen, location.key, location.pathname, routerNavigate]);
  // The list's Hear: the host's preview of an entry's name, as the entry's own play button plays it. One plays at a time; a voice that
  // is not installed is asked about over the list, and the open entry stays as it is (#3495).
  const [voiceAsk, setVoiceAsk] = useState<{ id: string; preview: PreviewAssetRequired }>();
  const listHear = useHearEntry({
    requestPreview: (id) => api.guidePreview(id),
    onAssetRequired: (id, preview) => setVoiceAsk({ id, preview }),
    notify,
  });
  const { hear } = listHear;

  // The right-click menu of an entry row (the mock's registerContext for the Bible page): Open, Find in the manuscript, Mark reviewed and
  // Delete entry. The last two go to the open entry, which does what its own buttons do (its pending and its Undo included).
  const [command, setCommand] = useState<EntryCommand>();
  const liveNow = {
    rows,
    suggestions,
    selectRow,
    find: (name: string) => routerNavigate(addressPath({ page: 'script', find: name })),
    // The entry already open takes its own command with no move to ask about (one question, not two); another one is opened first, and the command follows the answer.
    ask: (id: string, kind: EntryCommand['kind']) => {
      const send = () => setCommand({ id, kind, nonce: Math.random() });
      // `selectRow` knows when the move goes nowhere (the entry already open) and when it does not (a new entry or a loose suggestion stands in front of it).
      selectRow(id, send);
    },
  };
  const live = useRef(liveNow);
  live.current = liveNow;
  const entryMenu = useMemo<ContextProvider>(() => {
    const rowOf = (target: Element) => live.current.rows.find((row) => row.id === target.closest<HTMLElement>('[data-entry-id]')?.dataset.entryId);
    return {
      match: (target) => rowOf(target) !== undefined,
      items: (target) => {
        const row = rowOf(target)!;
        const { suggestions: found, selectRow: open, find, ask } = live.current;
        const flagged = entryFlagged(row);
        return [
          { key: 'entry-open', label: 'Open', onSelect: () => open(row.id) },
          { key: 'entry-find', label: 'Find in the manuscript', onSelect: () => find(row.canonical_name) },
          ...(flagged
            ? [
                {
                  key: 'entry-reviewed',
                  label: 'Mark reviewed',
                  unavailable: verifyOf(found, row.id) > 0 ? 'Verify or reject its suggestions first.' : undefined,
                  onSelect: () => ask(row.id, 'review'),
                },
              ]
            : []),
          {
            key: 'entry-delete',
            label: 'Delete entry',
            unavailable: row.locked ? 'A locked entry cannot be deleted. Unlock it first.' : undefined,
            onSelect: () => ask(row.id, 'delete'),
          },
        ];
      },
    };
  }, []);
  useContextProvider(entryMenu);

  // Ctrl+F (the page-scoped jump menu) lists the entries, found by any of their names. Choosing one opens it, and clears a search or filter
  // that would hide its row, so the list shows what is open.
  usePageCommands({ id: 'story-bible', label: 'Story Bible' }, () =>
    visible
      .filter((row) => row.category !== 'Draft')
      .map((row) => ({
        id: `entry.${row.id}`,
        label: row.canonical_name,
        group: 'Entries',
        hint: row.category,
        keywords: row.aliases.map((alias) => alias.text),
        icon: 'locate' as const,
        run: () => {
          if (!filtered.some((shown) => shown.id === row.id)) clearFilters();
          selectRow(row.id);
        },
      })),
  );

  if (!entriesRead && entries.again.failure) return <LoadError title="Story Bible" message={entries.again.failure.why} retry={entries.again.run} />;

  const scanWithStart = { ...found.scan, start: scanStart.startScan };
  // Nothing is said to be missing on the word of a list that was not read.
  const nothing =
    visible.length === 0 && entries.again.unread
      ? 'The Story Bible entries could not be read.'
      : chosen.show !== 'all' && found.again.list.unread
        ? 'The suggestions could not be read.'
        : visible.length === 0
          ? 'No entries yet. Add one, or scan the manuscript from More actions.'
          : 'No entries match.';
  const empty = (
    <>
      <span>{nothing}</span>{' '}
      {visible.length > 0 && filtering && (
        <Button variant="link" data-queue-clear onClick={(event) => removingFilter.remove(event, clearFilters)}>
          Clear filters
        </Button>
      )}
    </>
  );

  return (
    <CommandScope kind="page">
      {/* The 4 px of margin and padding give the focus ring of the header's buttons (a 2 px outline 2 px off) room inside the clip, so it is not cut on the top and right
            where the More actions button stands at the corner; content does not move (#3416). */}
      <div className="-m-1 flex h-[calc(100%+0.5rem)] flex-col gap-4 overflow-hidden p-1 max-lg:m-0 max-lg:h-auto max-lg:overflow-visible max-lg:p-0">
        <div className="flex flex-none items-center justify-between gap-2">
          <Heading title="Story Bible" />
          <div className="flex items-center gap-2">
            <Button onClick={addEntity}>
              <Icon name="add" /> Add entry
            </Button>
            <ActionsMenu scan={scanWithStart} onImport={() => openImportDialog({ onChanged: () => void load() })} onVoiceData={() => setVoiceDataOpen(true)} />
          </div>
        </div>
        <div className="grid min-h-0 flex-1 gap-4 max-lg:h-auto lg:grid-cols-[minmax(16rem,30%)_minmax(0,1fr)] [&>*]:max-lg:min-h-96">
          <section aria-label="Entries" className={`${PANEL_FRAME_CLASS} @container flex min-h-0 flex-col overflow-hidden max-lg:max-h-[20rem]`}>
            <div className="flex flex-col gap-2 border-b border-[var(--border)] p-4">
              <div ref={filterBar} className="contents">
                <div className="flex items-center gap-2">
                  <SearchField
                    label="Search entries"
                    value={query}
                    onChange={setQuery}
                    placeholder={`Search ${plural(visible.length, 'entry', 'entries')}`}
                    onKeyDown={(event) => {
                      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        tableRef.current?.focusFirst();
                      } else if (event.key === 'Escape') {
                        // The first Esc clears the box, the next leaves it; neither reaches the page's own Esc.
                        event.preventDefault();
                        event.stopPropagation();
                        if (query) setQuery('');
                        else event.currentTarget.blur();
                      }
                    }}
                  />
                  {/* First in its group, so no other button moves for it (#3850). */}
                  {unread.length > 0 && (
                    <IconButton
                      ref={focusEntries}
                      action="retry"
                      label="Read again what could not be read"
                      // Not while one of several is out: a press still reads the others.
                      pending={unread.every((read) => read.busy)}
                      onClick={() => void readAgain()}
                    />
                  )}
                  <FilterMenu types={types} counts={filterCounts} value={chosen} onChange={setFilter} />
                  <SortMenu sort={sort} onPick={(column) => keepSort(pickSort(sort, column))} />
                </div>
                <FilterChips value={chosen} onChange={setFilter} onRemove={removingFilter.remove} />
              </div>
              {/* The open entry is not among the rows the search and filters leave: say so, so the entry beside the list does not look
                  like one of them (R3SB1-2, R3SB2-12). */}
              {openHidden && (
                <p role="status" className="m-0 text-xs text-[var(--text-muted)]">
                  {selected.canonical_name} is open but not in this list.
                </p>
              )}
              {/* Under the filters, so a scan starting or ending moves the table, never the buttons and chips the pointer is on. */}
              <ScanStatus scan={scanWithStart} />
            </div>
            {unknownEntity !== undefined && (
              <div role="alert" aria-label="Link not opened" className="mx-4 mt-2 flex flex-col gap-2 rounded border border-[var(--border)] p-3 text-sm">
                <p className="m-0">This link points to an entry that is not in the Story Bible. It may have been deleted or merged since the link was made.</p>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => setUnknownEntity(undefined)}>Dismiss</Button>
                  <Button onClick={() => routerNavigate('/', { replace: true })}>Go to Production</Button>
                </div>
              </div>
            )}
            {(typesFailed || chaptersFailed) && (
              <div className="flex flex-col gap-1 px-4 pt-2">
                {typesFailed && <ReadNotice what="the entry types" effect="The Filter menu has no kinds to choose and every entry is drawn in one colour." />}
                {chaptersFailed && <ReadNotice what="the chapters" effect="Appears in is empty and a quote cannot open its line." />}
              </div>
            )}
            {entriesRead ? (
              <EntryTable
                rows={sorted}
                loose={loose}
                types={types}
                sort={sort}
                onSort={chooseColumn}
                openId={pendingNewEntity || looseChosen ? undefined : selectedId}
                looseId={looseChosen?.id ?? null}
                changedId={justChanged}
                unsavedIds={new Set(sorted.filter((row) => unsaved.kept(unsaved.keyFor(`story-bible-entry:${row.id}`))).map((row) => row.id))}
                onOpen={(id) => {
                  selectRow(id);
                  // Below the two-pane width the entry opens under the table: bring it into view so the press visibly does something.
                  if (window.matchMedia?.('(max-width: 1023px)').matches) detailRef.current?.scrollIntoView?.({ block: 'start' });
                }}
                onOpenLoose={(id) => guarded(() => setLooseId(id))}
                empty={empty}
                words={searchWords(query)}
                handle={tableRef}
                onHear={hear}
                playingId={listHear.playingId}
                loadingId={listHear.loadingId}
                selection={{
                  ticked: new Set(ticks.ids),
                  onToggle: ticks.toggle,
                  onToggleAll: () => ticks.setAll(ticks.ids.length < sorted.length),
                  bar: bulk.bar,
                }}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-hidden">
                <GuideListSkeleton />
              </div>
            )}
          </section>
          {bulk.dialog}
          {/* A suggestion decided here gives way to an entry: the second click of that double click presses nothing on it (#4523). */}
          <div
            ref={detailRef}
            className="flex min-h-0 min-w-0"
            onInputCapture={queue.typed}
            onClickCapture={(event) => {
              if (!pressIsClickThrough()) {
                // At work in the open entry since a read failed or a new entry was made: the read that works next does not take it away.
                if (entries.again.unread || justCreated.current) forget();
                return queue.pressed(event);
              }
              event.preventDefault();
              event.stopPropagation();
            }}
            // Nor moves focus there. Buttons only: a double click on text still selects the word.
            onMouseDown={holdFocusOnSecondButtonClick}
          >
            {!entriesRead ? (
              <GuideDetailSkeleton />
            ) : looseChosen ? (
              // Titled by the kind of suggestion, not its sentence, which the card below says once; the entry's header size, so the card
              // does not change shape between an entry and a suggestion (R3SB1-4, SBX-22).
              <Panel title={`Suggested ${suggestionKind(looseChosen.payload).toLowerCase()}`} titleStyle="entry" scroll className="min-h-0 flex-1">
                <SuggestionList title="Suggested" suggestions={[looseChosen]} sources={found.sources} onChanged={decided} {...links} />
              </Panel>
            ) : (
              <GuideDetail
                // One detail per entry, so what an action left pending on one entry never shows on the next.
                key={newEntityDraft ? `new-draft-${pendingNewEntity?.n}` : (selected?.id ?? 'none')}
                entity={newEntityDraft ?? selected}
                isNewDraft={Boolean(newEntityDraft)}
                command={command}
                onCommandTaken={() => setCommand(undefined)}
                keptNewKey={pendingNewEntity?.keptKey}
                onOpenNewEntry={newFromMessage}
                onDiscardNewDraft={() => setPendingNewEntity(undefined)}
                onOpenEntry={openFromMessage}
                onCreatedNewDraft={(id) => {
                  setPendingNewEntity(undefined);
                  justCreated.current = true;
                  void load(id);
                }}
                entities={rows}
                pageTypes={types}
                reload={load}
                notify={notify}
                goToManuscript={goToManuscript}
                samplePlayer={samplePlayer}
                toVerify={shown ? verifyOf(suggestions, shown.id) : 0}
                chapters={chapters}
                suggested={
                  shown && (
                    <>
                      <AcceptedClaims entryId={shown.id} suggestions={suggestions} {...links} />
                      <SuggestionList
                        title="Suggested"
                        whenEmpty={found.again.list.unread ? 'The suggestions for this entry could not be read.' : undefined}
                        suggestions={reviewable(suggestions, shown.id)}
                        sources={found.sources}
                        onChanged={decided}
                        contextOf={() => ({ entryName: shown.canonical_name, chapters: chapterCount(shown) })}
                        {...links}
                      />
                    </>
                  )
                }
              />
            )}
          </div>
        </div>
        {scanStart.dialogs}
        {voiceAsk && (
          <PreviewVoicePrompt
            preview={voiceAsk.preview}
            name={rows.find((row) => row.id === voiceAsk.id)?.canonical_name ?? 'this name'}
            onInstalled={() => {
              setVoiceAsk(undefined);
              notify('Preview voice installed.');
              hear(voiceAsk.id);
            }}
            dismiss={() => setVoiceAsk(undefined)}
          />
        )}
        <VoiceDataPanel
          open={voiceDataOpen}
          onClose={() => setVoiceDataOpen(false)}
          notify={notify}
          entities={rows}
          types={types}
          player={samplePlayer}
          // Opened from a menu item, which closed with its menu: the More actions button is where the narrator was (#3416).
          returnFocus={moreActionsButton}
        />
        <SamplePlayerAnnouncement text={samplePlayer.announcement} />
      </div>
    </CommandScope>
  );
}
