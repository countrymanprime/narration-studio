import { useGuardedAction } from '../../../studio/drafts/unsavedDrafts';
import { refreshUserKeymap } from '../../../input/useUserKeymap';
import { useReadAgain } from '../../layout/useReadAgain';
import { useCallback, useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react';
import { usePageCommands } from '../../../input/pageCommands';
import { useBrowserSettingsVersion } from '../../../browserSettings';
import { useProjectDaw } from '../data/useProjectDaw';
import type { Bootstrap } from '../../../types';
import { Button } from '../../primitives/Button';
import { IconButton } from '../../primitives/IconButton';
import { Heading } from '../../primitives/Heading';
import { HelpButton } from '../../primitives/HelpButton';
import { StatusBadge } from '../../primitives/StatusBadge';
import { Icon } from '../../primitives/Icon';
import { SearchField } from '../../primitives/SearchField';
import { LoadingRegion, Skeleton } from '../../primitives/Skeleton';
import { ToggleGroup } from '../../primitives/ToggleGroup';
import type { Notify } from '../../primitives/Toast';
import { SettingsFormsProvider } from '../data/settingsForms';
import { SettingsStoreProvider, useSettingsStore, type SettingChange } from '../data/SettingsStore';
import { isAnyChanged, isBrowserChanged, overrideValue } from '../data/values';
import { isResettable, useRowResets, type RowReset, panelClears, keymapClears } from '../data/rowResets';
import { AssetsStoreProvider } from '../models/AssetsStore';
import { AboutSection } from '../controls/AboutSection';
import { useLocation, useNavigate } from 'react-router-dom';
import { loadSettingsCategory, saveSettingsCategory } from './lastCategory';
import { DiagnosticsSection } from '../controls/DiagnosticsSection';
import { CATEGORIES, categoryLabel } from '../registry/categories';
import { ROWS } from '../registry/rows';
import { search, type Hit } from '../registry/search';
import { PAGE_LABEL, PAGE_PATH, type CategoryId, type SettingMeta, type UsedPage } from '../registry/types';
import { RowResetContext } from '../row/RowResetContext';
import { SettingsHostProvider, useHasProject, useSettingsHost, type SettingsHost } from '../row/SettingsHost';
import { SettingsNavProvider } from '../row/SettingsNav';
import { ANCHOR_TARGETS } from './anchors';
import { CategoryNav } from './CategoryNav';
import { CategoryPane } from './CategoryPane';
import { ModelsPane } from './ModelsPane';
import { PaneTitle } from './PaneTitle';
import { Results } from './Results';
import { settingsPageItems } from './pageItems';
import { useDeepLink } from './useDeepLink';
import { PANEL_ROWS } from '../registry/panelFields';
import { useDawStateToast } from '../../connection/useDawConnection';

export type SettingsPageProps = {
  data: Bootstrap;
  notify: Notify;
  onDirtyChange: (dirty: boolean) => void;
  registerActions: (actions: { save: () => Promise<boolean>; discard: () => Promise<void> }) => void;
  onProjectDataCleared: (stay?: boolean) => Promise<void>;
  /** The shared "link a REAPER project file" action. */
  onLinkDawFile: () => void;
  /** Navigates the app through its leave guard. */
  go: (path: string) => void;
  /** "Back to <page>": the same move as `go`, for returning to where the narrator came from (it chooses no chapter of that page). Falls back to `go`. */
  goBack?: (path: string) => void;
  /** Re-reads the shared application state after an import commits. */
  refreshBootstrap: () => Promise<void>;
  /** A deep link's name for where to open (App.tsx's `SETTINGS_ANCHORS`): the category, with the row lit. */
  initialCategory?: string;
  /** The page a link or Ctrl+, came from (a path); Settings offers Back to it. Absent when the narrator came by the navigation rail. */
  cameFrom?: string;
};

type Filter = 'all' | 'changed' | 'project';

// The loading rows take the settings row's two columns (row/SettingRowView.tsx), so the blocks sit where the labels and controls will.
const SKELETON_ROW = 'grid gap-x-8 gap-y-1.5 @min-[761px]:grid-cols-[12rem_minmax(0,1fr)] @min-[860px]:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]';

/** The name of the page a path leads to, longest path first so '/proof/ch1' is Proof and '/' is Production. */
function pageNameOf(path: string): string {
  const pathname = path.split(/[?#]/)[0] || '/';
  const pages = (Object.keys(PAGE_PATH) as UsedPage[]).sort((a, b) => PAGE_PATH[b].length - PAGE_PATH[a].length);
  const page = pages.find((candidate) =>
    PAGE_PATH[candidate] === '/' ? pathname === '/' : pathname === PAGE_PATH[candidate] || pathname.startsWith(`${PAGE_PATH[candidate]}/`),
  );
  return page ? PAGE_LABEL[page] : 'the previous page';
}

function Body({ initialCategory, cameFrom, goBack }: { initialCategory?: string; cameFrom?: string; goBack?: (path: string) => void }) {
  const store = useSettingsStore();
  // A window-kept setting is written outside the store: redraw the Changed counts when one is.
  const browserVersion = useBrowserSettingsVersion();
  const { data, go } = useSettingsHost();
  const hasProject = useHasProject();
  const target = initialCategory ? ANCHOR_TARGETS[initialCategory] : undefined;
  // A link's category wins; with none asked for, the one this project's Settings was last on, else the first.
  const [cat, setCat] = useState<CategoryId>(() => target?.cat ?? loadSettingsCategory(data.projectFolder) ?? 'recording');
  const [query, setQuery] = useState('');
  // Letters typed while the question is open, which has not let them apply yet. They show in the box only until it is answered: Cancel puts the applied query back (`onCancel`),
  // and every write of `query` clears them, so whenever no question is open the box reads exactly what the results are for (#3456).
  const [pending, setPending] = useState<string | null>(null);
  const typed = pending ?? query;
  const [filter, setFilter] = useState<Filter>('all');
  const [navOpen, setNavOpen] = useState(false);
  // Whether the category list stands beside the pane (the page's container query, 760 px): Back is at its top then, else in the header.
  const [page, setPage] = useState<HTMLDivElement | null>(null);
  const [beside, setBeside] = useState(false);
  useLayoutEffect(() => {
    if (!page) return;
    const measure = () => setBeside(page.clientWidth > 760);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(page);
    return () => observer.disconnect();
  }, [page]);
  const [advanced, setAdvanced] = useState<Partial<Record<CategoryId, boolean>>>({});
  const [focusRow, setFocusRow] = useState<string | null>(target?.row ?? null);
  const [lit, setLit] = useState<string | null>(null);
  const [headingAsks, setHeadingAsks] = useState(0);
  const heading = useRef(true);

  // A link from another page that arrives while Settings is open (the hash changed) asks again.
  const lastAnchor = useRef(initialCategory);
  useEffect(() => {
    if (initialCategory === lastAnchor.current) return;
    lastAnchor.current = initialCategory;
    const next = initialCategory ? ANCHOR_TARGETS[initialCategory] : undefined;
    if (!next) return;
    setCat(next.cat);
    setQuery('');
    setPending(null);
    setFilter('all');
    setFocusRow(next.row);
  }, [initialCategory]);

  // The tool this project records with, which can differ from the one the window was launched for: Record with changes it here.
  const daw = useProjectDaw(data.daw || 'REAPER');
  const loaded = Boolean(store.settings.global);
  const shown = useCallback(
    (row: SettingMeta): boolean => {
      if (row.needs === 'reaper' && daw !== 'REAPER') return false;
      if (row.needs === 'audacity' && daw !== 'Audacity') return false;
      if (row.needs === 'daw' && daw === 'Built-in') return false;
      return !row.field || !loaded || Boolean(store.fieldsOf(row).global);
    },
    [daw, loaded, store],
  );
  // The rows whose value is not in the host's fields: custom bodies (read from the host) and window-kept rows (read from storage again on
  // each write, so a row reset to its default leaves the Changed list at once).
  const flagged = useMemo(
    () => new Set([...store.customChanged, ...ROWS.filter(isBrowserChanged).map((row) => row.id)]),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `browserVersion` says storage was written; `isBrowserChanged` reads it.
    [store.customChanged, browserVersion],
  );
  const changed = useCallback(
    (row: SettingMeta): boolean => {
      const { global, project } = store.fieldsOf(row);
      return isAnyChanged(row, global, project, flagged);
    },
    [store, flagged],
  );
  const inProject = useCallback(
    (row: SettingMeta): boolean => {
      // A panel row has no field of its own: it is in this project when the project layer holds a value for one of the fields it draws.
      const panel = PANEL_ROWS[row.id];
      if (panel && store.settings.project?.[panel.tool]?.some((field) => field.isSet && panel.wanted(field.key))) return true;
      return (row.scope === 'project' && !row.field) || overrideValue(row, store.fieldsOf(row).project) !== undefined;
    },
    [store],
  );
  const passes = useCallback(
    (row: SettingMeta) => (filter === 'all' ? true : filter === 'changed' ? changed(row) : inProject(row)),
    [filter, changed, inProject],
  );

  const text = query.trim();
  const searching = text !== '' || filter !== 'all';
  const hits = useMemo<Hit[]>(() => {
    if (text) return search(text, shown).filter((hit) => !hit.row || passes(hit.row));
    if (filter === 'all') return [];
    return ROWS.filter((row) => shown(row) && passes(row)).map((row) => ({ row, cat: categoryLabel(row.cat) }));
  }, [text, filter, shown, passes]);

  const categoryRows = (id: CategoryId) => ROWS.filter((row) => row.cat === id && shown(row));
  const changedIn = (id: CategoryId) => categoryRows(id).filter(changed).length;
  const resets = useRowResets();
  // One reset at a time (a second press would write every row twice), and none after the page is gone.
  const resetting = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { notify } = useSettingsHost();
  // What the header's Reset to defaults puts back: the changed rows it knows how to reset (the others are undone in their own row).
  const resettableChangedIn = (id: CategoryId) => categoryRows(id).filter((row) => changed(row) && isResettable(row)).length;

  // Another category replaces the panel that holds a draft (the credits template), so it asks first like a move to another page.
  const guarded = useGuardedAction();
  // Each pick of a category, the one already chosen included (picked while the results show).
  const [picks, setPicks] = useState(0);
  // A hash that named a category (the jump menu's `#category-<id>`) says nothing once the narrator picks another: it is replaced away, so a reload or a Back onto this entry
  // opens the category they picked and not the one the link asked for (#4099).
  const navigate = useNavigate();
  const hash = useLocation().hash;
  const showCategory = useCallback(
    (id: CategoryId) =>
      guarded(() => {
        setCat(id);
        setPicks((n) => n + 1);
        saveSettingsCategory(data.projectFolder, id); // only a pick the narrator makes is kept, never a category an address asked for (#4099)
        setQuery('');
        setPending(null);
        setFilter('all');
        setNavOpen(false);
        if (hash !== '') navigate({ hash: '' }, { replace: true });
      }),
    [guarded, data.projectFolder, hash, navigate],
  );

  // A search, or a filter other than All, replaces the category's panel with the results, and the panel's editor (the credits template, the key being pasted)
  // goes with it. Asked on every change that shows, changes or clears the results. The question takes the focus, but what was typed stays in the box after Cancel (#3456).
  // Every change of the search or the filter that shows, replaces or clears the results swaps the pane under an editor held there (a key pasted into the
  // Merriam-Webster box among the results, a credits template opened from them), so it asks; a change that leaves the results as they are does not.
  const changeSearch = (nextQuery: string, nextFilter: Filter) => {
    setPending(nextQuery === '' ? null : nextQuery);
    const nextSearching = nextQuery.trim() !== '' || nextFilter !== 'all';
    const sameResults = nextQuery.trim() === text && nextFilter === filter;
    const apply = () => {
      setQuery(nextQuery);
      setPending(null);
      setFilter(nextFilter);
    };
    if (sameResults || !(searching || nextSearching)) apply();
    else guarded(apply, { settle: false, onCancel: () => setPending(null) });
  };
  // While an input method is composing (Japanese, Chinese, Korean), the box holds text that is not final: a question opened on it would take the focus mid-composition and
  // garble what ends up in the box. The ask waits for the composition to end (#3456).
  const composing = useRef(false);
  const changeQuery = (next: string) => {
    if (composing.current) setPending(next === '' ? null : next);
    else changeSearch(next, filter);
  };
  const changeFilter = (next: Filter) => changeSearch(typed, next);

  // A row another page asked for may sit under Advanced: open it, then the effect below finds it.
  const targetRow = focusRow ? ROWS.find((row) => row.id === focusRow) : undefined;
  useEffect(() => {
    if (targetRow?.advanced && !advanced[targetRow.cat]) setAdvanced((current) => ({ ...current, [targetRow.cat]: true }));
  }, [targetRow, advanced]);
  const settled = loaded || Boolean(store.readError.global);
  const clearFocus = useCallback(() => setFocusRow(null), []);
  useDeepLink(focusRow, settled && (!targetRow?.advanced || Boolean(advanced[targetRow.cat])) && cat === targetRow?.cat, clearFocus, setLit);

  // Choosing a category moves the reader to its heading (the list stays where it is for a keyboard user to continue); a row asked for keeps its
  // focus. Only a choice does: emptying the search or going back to All brings the panel back under a keyboard that stays where it is (#4766).
  const searchingNow = useRef(searching);
  searchingNow.current = searching;
  const rowAsked = useRef(focusRow);
  rowAsked.current = focusRow;
  useEffect(() => {
    if (heading.current) {
      heading.current = false;
      return;
    }
    if (!searchingNow.current && !rowAsked.current) document.getElementById('settings-heading')?.focus({ preventScroll: true });
  }, [cat, picks]);

  // The jump menu's category item brings the heading into view even when the category was already showing.
  useEffect(() => {
    if (headingAsks === 0) return;
    const title = document.getElementById('settings-heading');
    title?.scrollIntoView?.({ block: 'start' });
    title?.focus({ preventScroll: true });
  }, [headingAsks]);

  usePageCommands({ id: 'settings', label: 'Settings', supersedes: ['Settings'] }, () =>
    settingsPageItems({
      shown,
      daw,
      showCategory: (id) => {
        showCategory(id);
        setHeadingAsks((count) => count + 1);
      },
      // The same request a link from another page makes: the category, the filters cleared, the row found, lit and focused once it is drawn.
      showRow: (id, rowId) => {
        showCategory(id);
        setFocusRow(rowId);
      },
    }),
  );

  const category = CATEGORIES.find((candidate) => candidate.id === cat);
  const loading = !settled && cat !== 'models';
  const broken = Boolean(store.readError.global) && !loaded && cat !== 'models';
  const unreadable = broken ? `${store.readError.global}. Nothing can be changed until the file can be read.` : '';
  useReadAgain(broken, () => store.reload(), { name: 'your settings' });
  const crumb = searching ? (text ? 'Search results' : filter === 'changed' ? 'Changed from the default' : 'Set for this project') : categoryLabel(cat);

  let content;
  if (loading) {
    content = (
      <LoadingRegion label={`Loading ${crumb}`} status="Reading your settings…" className="flex flex-col gap-4">
        <PaneTitle title={crumb} blurb={searching ? undefined : category?.blurb} />
        {[3, 2].map((rows, section) => (
          <div key={section} className="flex flex-col">
            <Skeleton className="mb-1.5 w-32" />
            <div className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
              {Array.from({ length: rows }, (_, index) => (
                <div key={index} className={`${SKELETON_ROW} border-t border-[var(--border)] px-5 py-4 first:border-t-0`}>
                  <div className="flex flex-col gap-2">
                    <Skeleton className="w-40" />
                    <Skeleton className="w-full max-w-[24rem]" />
                  </div>
                  <div className="flex h-[var(--control-height)] items-center">
                    <Skeleton className="w-80 max-w-full" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </LoadingRegion>
    );
  } else if (searching) {
    content = (
      <fieldset disabled={broken} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <h2 id="settings-heading" tabIndex={-1} className="sr-only">
          Results
        </h2>
        <Results
          hits={hits}
          lit={lit}
          onShowCategory={showCategory}
          empty={text ? `No settings match “${text}”` : filter === 'changed' ? 'Nothing is changed from the defaults' : 'This project overrides nothing'}
          hint={text ? 'Try a word from the setting’s name, such as “whisper”, “voice” or “reaper”.' : undefined}
        />
      </fieldset>
    );
  } else if (cat === 'models') {
    content = <ModelsPane category={category!} lit={lit} />;
  } else {
    content = (
      <fieldset disabled={broken} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0 disabled:opacity-55">
        <CategoryPane
          category={category!}
          rows={categoryRows(cat)}
          changed={resettableChangedIn(cat)}
          advancedOpen={Boolean(advanced[cat])}
          // Collapsing Advanced unmounts the rows under it, and a key pasted into the Merriam-Webster box among them, so closing it asks (#3456).
          onToggleAdvanced={() => {
            const toggle = () => setAdvanced((current) => ({ ...current, [cat]: !current[cat] }));
            if (advanced[cat]) guarded(toggle);
            else toggle();
          }}
          onReset={() => {
            if (resetting.current) return;
            resetting.current = true;
            void resetCategory(categoryRows(cat).filter(changed), store, resets, notify, () => mounted.current).finally(() => {
              resetting.current = false;
            });
          }}
          lit={lit}
          extra={
            cat === 'app' ? (
              <>
                <AboutSection />
                <DiagnosticsSection />
              </>
            ) : undefined
          }
        />
      </fieldset>
    );
  }

  const back = cameFrom ? (
    <Button variant="secondary" size="sm" id="settings-back" onClick={() => (goBack ?? go)(cameFrom)}>
      <Icon name="back" /> Back to {hasProject ? pageNameOf(cameFrom) : 'project picker'}
    </Button>
  ) : null;

  return (
    <RowResetContext.Provider value={resets}>
      <SettingsNavProvider
        value={{
          go,
          showCategory,
          showRow: (id, rowId) => {
            if (searching || id !== cat) showCategory(id);
            setFocusRow(rowId);
          },
        }}
      >
        <div ref={setPage} className="@container flex w-full flex-col gap-4" data-testid="settings-page">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Heading title="Settings" />
            {!beside && back}
            <span className="flex-1" />
            {/* The toast goes after a while; what is wrong, why and the way to read again stay here. */}
            {broken && (
              <span className="flex items-center gap-2">
                <StatusBadge tone="danger" label="Settings not read" />
                <HelpButton label="Why your settings were not read">{unreadable}</HelpButton>
                <IconButton action="retry" size="sm" label="Read the settings again" onClick={() => void store.reload()} />
              </span>
            )}
            <div role="search" className="flex flex-wrap items-center gap-2.5 @max-[760px]:w-full">
              <div className="w-[260px] min-w-0 flex-[1_1_180px]">
                <div
                  className="w-full"
                  onCompositionStart={() => {
                    composing.current = true;
                  }}
                  onCompositionEnd={(event) => {
                    composing.current = false;
                    if (event.target instanceof HTMLInputElement) changeSearch(event.target.value, filter);
                  }}
                >
                  <SearchField
                    leadingIcon
                    label="Search settings"
                    placeholder="Search settings"
                    value={typed}
                    onChange={changeQuery}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape' && typed) {
                        event.stopPropagation();
                        changeQuery('');
                      }
                    }}
                  />
                </div>
              </div>
              <ToggleGroup
                label="Show"
                look="segmented"
                value={filter}
                onChange={(next) => changeFilter(next as Filter)}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'changed', label: 'Changed' },
                  { value: 'project', label: 'In this project', disabledReason: hasProject ? undefined : 'Open a project to see what it sets' },
                ]}
              />
            </div>
            <span className="sr-only" role="status" aria-live="polite">
              {store.announcement}
            </span>
          </div>
          <div className="grid items-start gap-5 @min-[761px]:grid-cols-[236px_minmax(0,1fr)]">
            <CategoryNav
              current={cat}
              browsing={searching}
              open={navOpen}
              onToggle={() => setNavOpen((current) => !current)}
              onPick={showCategory}
              changedIn={changedIn}
              back={beside ? back : undefined}
            />
            <section aria-labelledby="settings-heading" id="settings-pane" className="flex min-w-0 scroll-mt-3 flex-col gap-4">
              {content}
            </section>
          </div>
          <span className="sr-only" role="status" aria-live="polite">
            {store.announcement}
          </span>
        </div>
      </SettingsNavProvider>
    </RowResetContext.Provider>
  );
}

/**
 * Puts every changed row of a category back to its default: the computer's values and this project's overrides for a row with a host field,
 * and the setter the row's own Reset uses for a row with none (`useRowResets`). A row it cannot reset is left to its own control. Rows reset
 * one after another; the ones the host refused are named in one question; a row with no write of its own here is named in a message.
 */
async function resetCategory(
  rows: readonly SettingMeta[],
  store: ReturnType<typeof useSettingsStore>,
  resets: Readonly<Record<string, RowReset>>,
  notify: (message: string, tone?: 'error') => void,
  alive: () => boolean,
): Promise<void> {
  const failed = new Set<string>();
  const changes: SettingChange[] = [];
  let keymap = false;
  for (const row of rows) {
    // A page that was closed (or a project that was switched) stops the reset: the rest would be written to whatever is open by then.
    if (!alive()) return;
    if (row.field) {
      const { global, project } = store.fieldsOf(row);
      if (global?.isSet && global.value !== row.def) changes.push({ row, scope: 'global', value: null });
      if (row.scope === 'both' && project?.isSet) changes.push({ row, scope: 'project', value: null });
    } else if (row.id === 'keys.map') {
      keymap = true;
      changes.push(...keymapClears());
    } else if (row.id in PANEL_ROWS) {
      // A panel's values go with the rows', so that one press asks one question.
      changes.push(...panelClears(store, row.id));
    } else if (row.id in resets) {
      try {
        await resets[row.id]!();
      } catch {
        failed.add(row.label);
      }
    }
  }
  if (!alive()) return;
  // What the host refuses is asked about by name, so no message repeats it.
  await store.writeAll(changes, 'Some settings were not reset', alive);
  if (keymap) refreshUserKeymap();
  if (failed.size > 0 && alive()) notify(`Could not reset ${[...failed].join(', ')}.`, 'error');
}

/**
 * The Settings page, at `/settings`: eight categories in three groups, one category at a time, built from
 * the host's fields and the registry in `registry/`. A change applies at once. The panels of the settings one page reads edit with Save as before,
 * and join the app's leave guard through `SettingsFormsProvider`.
 */
export function SettingsPage({
  data,
  notify,
  onDirtyChange,
  registerActions,
  onProjectDataCleared,
  onLinkDawFile,
  go,
  goBack,
  refreshBootstrap,
  initialCategory,
  cameFrom,
}: SettingsPageProps) {
  // The DAW's drop and return are said here too, in the app's one toast (#4060); the Recording & DAW card is where the state is shown and fixed.
  useDawStateToast();
  const host = useMemo<SettingsHost>(
    () => ({ data, notify, onLinkDawFile, onProjectDataCleared, refreshBootstrap, go }),
    [data, notify, onLinkDawFile, onProjectDataCleared, refreshBootstrap, go],
  );
  return (
    <SettingsHostProvider value={host}>
      <SettingsFormsProvider onDirtyChange={onDirtyChange} registerActions={registerActions}>
        <SettingsStoreLoader>
          <AssetsStoreProvider>
            <Body initialCategory={initialCategory} cameFrom={cameFrom} goBack={goBack} />
          </AssetsStoreProvider>
        </SettingsStoreLoader>
      </SettingsFormsProvider>
    </SettingsHostProvider>
  );
}

/** Reads both scopes once the page opens. */
function SettingsStoreLoader({ children }: { children: React.ReactNode }) {
  return (
    <SettingsStoreProvider>
      <Loader />
      {children}
    </SettingsStoreProvider>
  );
}
function Loader() {
  const store = useSettingsStore();
  const { reload } = store;
  useEffect(() => {
    void reload();
  }, [reload]);
  return null;
}
