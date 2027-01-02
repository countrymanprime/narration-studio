import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { providedCommands } from '../../input/commandProviders';
import { COMMAND_CATALOG, type CommandDescriptor, type CommandId } from '../../input/commands.catalog';
import { gestureKeys } from '../../input/hints';
import type { Keymap } from '../../input/keymap';
import { currentPageContext, type PageItem } from '../../input/pageCommands';
import { commandsFor } from '../../input/surfaces';
import { overlay, type OverlayService } from '../../overlay/overlayService';
import { Highlight } from '../primitives/Highlight';
import { Icon } from '../primitives/Icon';
import { KeyChord } from '../primitives/KeyCap';
import { Listbox, listboxOptionId, type ListboxOption } from '../primitives/Listbox';
import { TextField } from '../primitives/TextField';
import { useJumpSearch, type SearchFailure } from './useJumpSearch';
import { COMMANDS_HEADING, PAGE_HEADING, hitEntries, pageEntries, pageGroupRows, pageHeading, rankEntries, type Entry, type GroupRef } from './jumpMenuModel';
import { plural } from '../../plural';
import { notePick } from '../../input/pickHold';
import { pressAgeMs } from '../primitives/echoGuard';

type JumpMenuProps = {
  /** The narrator's gestures, so a catalogue row draws the key it is really bound to. */
  keymap: Keymap;
  /** Runs a catalogue command by id; the shell routes it to the handler a page registered with `useCommand`. */
  runCommand: (id: CommandId) => void;
  close: () => void;
  initialTerm?: string;
  /** Opens with this command group already chosen (the zoom chip opens at "Zoom"); Backspace or the back row returns to the groups. */
  initialGroup?: string;
  /**
   * `page` opens the menu searching only what the page offers (Ctrl+F): its items and its search hits, no global commands. Backspace on an empty
   * field widens it to everything. With no page registered the whole menu opens.
   */
  scope?: 'page';
  /**
   * Why a catalogue command cannot run now (Back with no earlier page, Undo with nothing to undo), read once as the menu opens. Such a row stays
   * listed, off, with the reason, as a provided command does.
   */
  disabledReasons?: () => Partial<Record<CommandId, string>>;
  catalog?: readonly CommandDescriptor[];
  /** Where a search source's failure is said. */
  service: OverlayService;
};

/** What a result row draws as its label: the title, with the matched part marked when the source split it. */
function labelOf(entry: Entry): ReactNode {
  const { snippet } = entry;
  if (!snippet) return entry.title;
  return (
    <>
      {snippet.pre}
      <Highlight kind="Search">{snippet.hit}</Highlight>
      {snippet.post}
    </>
  );
}

/** The row's sub-line, unless it only repeats a word the row already says ("Set zoom to 110%" over "zoom", "Settings: Audio" over "settings"). */
function shownHint(entry: Entry): string | undefined {
  const hint = entry.hint?.trim().toLowerCase();
  if (!hint) return undefined;
  return entry.title.toLowerCase().includes(hint) || entry.groupName.toLowerCase() === hint ? undefined : entry.hint;
}

/** The most rows the menu draws; the rest are reached by typing. */
export const JUMP_MENU_MAX_ROWS = 100;

const resultCount = (count: number) => (count === 0 ? 'No results' : `${plural(count, 'result')}`);

/** What a screen reader hears as the list changes: the result count, and that more may come while a source is still searching. */
const searchStatus = (entries: readonly Entry[], drawn: number) => {
  const total = entries.filter((entry) => !entry.waiting).length;
  const count = total > drawn ? `${resultCount(total)}, showing the first ${drawn}` : resultCount(total);
  return entries.some((entry) => entry.waiting) ? `${count} so far. Still searching.` : count;
};

/** A search source that did not answer is said in a toast; the rest of the menu stays. */
const failureText = (failure: SearchFailure) =>
  failure.kind === 'slow'
    ? `Searching “${failure.group}” took too long. Type the search again to retry.`
    : `Couldn't search “${failure.group}”: ${failure.reason}`;

/**
 * The jump menu's content (docs/architecture/studio-shell-and-registries.md#command-providers-and-go-to): the page's own items under "On this page"
 * (`input/pageCommands.ts`), the catalogue rows for the `jumpMenu` surface, the commands providers return, then search-source hits, filtered by the
 * typed term. With nothing typed it shows one row per group, the page's first, and a group opens to its rows. A leading `>` lists commands only.
 * The field keeps focus and names the active option. A page's host items join the list when they arrive, and an asynchronous search source's
 * hits replace its waiting row when it answers (`useJumpSearch`); the active row stays on the row it was on.
 */
function JumpMenu({
  keymap,
  runCommand,
  close,
  initialTerm = '',
  initialGroup,
  scope: initialScope,
  disabledReasons,
  catalog = COMMAND_CATALOG,
  service,
}: JumpMenuProps) {
  const listId = useId();
  const noteId = useId();
  const [query, setQuery] = useState(initialTerm);
  const [group, setGroup] = useState<GroupRef | null>(initialGroup ? { source: 'command', name: initialGroup } : null);
  // The active row by id, so a source's answer arriving above it does not move it; null is the first row that can run.
  const [active, setActiveRow] = useState<{ id: string | null; index: number }>({ id: null, index: 0 });

  // The page, its items and the providers are asked once per open, not per keystroke.
  const page = useMemo(() => currentPageContext(), []);
  const [pageOnly, setPageOnly] = useState(initialScope === 'page' && page !== null);
  const [loaded, setLoaded] = useState<readonly PageItem[]>([]);
  useEffect(() => {
    if (!page?.load) return;
    let live = true;
    page
      .load()
      .then((rows) => live && setLoaded(rows))
      .catch((error: unknown) => console.warn('A page could not load its jump menu items; the rest are listed.', error));
    return () => {
      live = false;
    };
  }, [page]);

  const pageRows = useMemo(() => pageEntries(page, loaded), [page, loaded]);
  // Counts the rows that ran and stayed (`staysOpen`): the providers are asked again for each.
  const [asked, setAsked] = useState(0);
  // The row that stays and has not finished yet.
  const [running, setRunning] = useState<string | null>(null);
  const commands = useMemo<Entry[]>(() => {
    const off = disabledReasons?.() ?? {};
    const replaced = new Set(page?.supersedes ?? []);
    return [
      ...commandsFor('jumpMenu', catalog).map<Entry>((row) => ({
        id: `static-${row.id}`,
        group: row.group ?? 'Commands',
        groupName: row.group ?? 'Commands',
        title: row.label,
        hint: row.hint,
        keys: keymap[row.id]?.[0] && gestureKeys(keymap[row.id]![0]!),
        source: 'command',
        // Settings has its own command beside "Go to Settings"; it is the one a typed "settings" means. It is last in the side navigation.
        page: row.id === 'nav.settings' ? { name: 'Settings', order: Number.MAX_SAFE_INTEGER } : undefined,
        disabledReason: off[row.id],
        run: () => runCommand(row.id),
      })),
      ...providedCommands(catalog).map<Entry>((row, order) => ({
        page: row.pageName === undefined ? undefined : { name: row.pageName, order },
        id: `provided-${row.id}`,
        group: row.group,
        groupName: row.group,
        title: row.label,
        hint: row.hint,
        keys: row.keys,
        source: 'command',
        disabledReason: row.disabledReason,
        sub: row.sub,
        staysOpen: row.staysOpen,
        run: row.run,
      })),
    ].filter((entry) => !replaced.has(entry.groupName));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the reasons are read once per open, like the providers.
  }, [catalog, keymap, runCommand, page, asked]);

  const raw = query.trim();
  const commandsOnly = raw.startsWith('>');
  const term = (commandsOnly ? raw.slice(1) : raw).trim().toLowerCase();
  const sayFailure = useCallback(
    (failure: SearchFailure) => service.toast(failureText(failure), { tone: 'error', topic: `jump-search-${failure.group}` }),
    [service],
  );
  const slots = useJumpSearch(term, !commandsOnly, sayFailure);

  const allEntries = useMemo<Entry[]>(() => {
    if (!term && !commandsOnly) {
      if (group) {
        const inGroup = (group.source === 'page' ? pageRows : commands).filter((entry) => entry.groupName === group.name);
        const heading = group.source === 'page' ? pageHeading(group.name) : group.name;
        const back: Entry = {
          id: 'back',
          group: heading,
          groupName: group.name,
          title: group.source === 'page' ? `‹ ${PAGE_HEADING}` : '‹ All commands',
          source: group.source,
          opens: 'back',
          run: () => {},
        };
        return [back, ...inGroup.map((entry) => ({ ...entry, group: heading }))];
      }
      const pageGroups = pageGroupRows(pageRows);
      if (pageOnly) return pageGroups;
      const names = [...new Set(commands.map((entry) => entry.groupName))];
      const commandGroups = names.map<Entry>((name) => ({
        id: `group-${name}`,
        group: COMMANDS_HEADING,
        groupName: name,
        title: name,
        sub: `${commands.filter((entry) => entry.groupName === name).length} ›`,
        source: 'command',
        opens: { source: 'command', name },
        run: () => {},
      }));
      return [...pageGroups, ...commandGroups];
    }
    return rankEntries({ page: pageRows, hits: hitEntries(slots), commands, term, pageOnly, commandsOnly });
  }, [commands, commandsOnly, group, pageOnly, pageRows, slots, term]);

  // A long book lists thousands of chapters; drawing them all took seconds (#2961). Only the first rows are drawn and reachable by arrow;
  // typing narrows the list, and the footer says how many are left out.
  const entries = allEntries.slice(0, JUMP_MENU_MAX_ROWS);
  // The highlight starts on the first row that is not off, so Enter does something; the arrows still reach an off row, to read why (#4995). It
  // passes an off row only to a command, page, chapter or group, never to a line found in the text: Enter there would take the narrator from
  // their place. A row still waiting for its answer is not off: Enter waits with it.
  const runs = entries.findIndex((entry) => !entry.disabledReason);
  const first = runs > 0 && entries[runs]!.source !== 'hit' ? runs : 0;
  const found = active.id === null ? first : entries.findIndex((entry) => entry.id === active.id);
  const activeIndex = Math.min(found >= 0 ? found : active.index, Math.max(0, entries.length - 1));
  const setActive = (index: number) => setActiveRow({ id: index === 0 && first === 0 ? null : (entries[index]?.id ?? null), index });
  const toStart = () => setActiveRow({ id: null, index: 0 });
  const activeEntry = entries[activeIndex];
  const activeOptionId = activeEntry ? listboxOptionId(listId, activeEntry.id) : undefined;
  useEffect(() => {
    if (activeOptionId) document.getElementById(activeOptionId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeOptionId]);

  const choose = (entry: Entry | undefined) => {
    // An off command stays listed with its reason; running it does nothing and the menu stays open.
    if (!entry || entry.disabledReason || entry.waiting) return;
    if (entry.opens === 'back') {
      setGroup(null);
      toStart();
    } else if (entry.opens) {
      setGroup(entry.opens);
      toStart();
    } else if (entry.staysOpen) {
      if (running === entry.id) return;
      setRunning(entry.id);
      // After the page has drawn what came of it, so the providers registered then are the ones asked.
      void Promise.resolve(entry.run())
        .catch((error: unknown) => console.warn('A jump menu row that stays open failed.', error))
        .then(() =>
          setTimeout(() => {
            setRunning(null);
            setAsked((n) => n + 1);
          }),
        );
    } else {
      close();
      void entry.run();
    }
  };

  const options = entries.map<ListboxOption>((entry, index) => {
    const trailing: ReactNode = entry.keys ? <KeyChord keys={entry.keys} /> : running === entry.id ? entry.staysOpen : entry.sub;
    // A reason the row above in the same group already showed is not drawn again ("Import a manuscript to unlock this page." nine times):
    // the first row of the run shows it, and every row keeps it for a screen reader (alignment audit XSL-6).
    const before = entries[index - 1];
    const repeated = entry.disabledReason !== undefined && before?.group === entry.group && before.disabledReason === entry.disabledReason;
    return {
      id: entry.id,
      label:
        entry.opens === 'back' ? (
          <span className="font-normal text-[var(--text-muted)]">{entry.title}</span>
        ) : (
          // A name wider than the row is cut with an ellipsis; the title keeps the whole name readable (#2961).
          <span className="block truncate" title={entry.title}>
            {labelOf(entry)}
          </span>
        ),
      description: repeated ? undefined : (entry.disabledReason ?? shownHint(entry)),
      hint: repeated ? entry.disabledReason : undefined,
      leading: entry.icon ? <Icon name={entry.icon} /> : undefined,
      trailing,
      group: entry.group,
      disabled: Boolean(entry.disabledReason) || entry.waiting === true,
    };
  });

  const searching = raw.length > 0;
  const widen = () => {
    setPageOnly(false);
    toStart();
  };

  return (
    <>
      {/* The typed text starts 12 px in, where the group headings and the rows' labels do (alignment audit XSL-15): 4 px to the box,
          its 1 px border and 7 px inside it. */}
      <div className="sticky top-0 z-10 border-b border-[var(--border)] bg-[var(--surface)] px-1 py-2">
        <TextField
          className="pl-[0.4375rem]!"
          label="Jump menu"
          autoFocus
          autoComplete="off"
          role="combobox"
          aria-expanded
          aria-autocomplete="list"
          aria-controls={listId}
          aria-activedescendant={activeOptionId}
          aria-describedby={page ? noteId : undefined}
          placeholder={pageOnly ? 'Search this page. Backspace searches everything.' : 'Search, or jump to a page or chapter. Type > for commands.'}
          value={query}
          onChange={(value) => {
            setQuery(value);
            toStart();
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive(Math.min(entries.length - 1, activeIndex + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive(Math.max(0, activeIndex - 1));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              // A row that closes the menu may open the Booth, where the second press of a double Enter must not start a take (#4400). Only the take keys
              // read the hold, so a row that goes elsewhere arms nothing anyone sees. A row that stays, goes back or is off keeps the menu, and holds nothing.
              if (activeEntry && !activeEntry.disabledReason && !activeEntry.waiting && !activeEntry.opens && !activeEntry.staysOpen)
                notePick(performance.now() - pressAgeMs());
              choose(activeEntry);
            } else if (event.key === 'Backspace' && !query && group) {
              event.preventDefault();
              setGroup(null);
              toStart();
            } else if (event.key === 'Backspace' && !query && pageOnly) {
              event.preventDefault();
              widen();
            }
          }}
        />
        {page ? (
          <span id={noteId} className="sr-only">
            {`On the ${page.label} page. ${pageOnly ? 'Searching this page only.' : 'Type > for commands.'}`}
          </span>
        ) : null}
        <span role="status" className="sr-only">
          {searching ? searchStatus(allEntries, entries.length) : ''}
        </span>
      </div>
      {/* The dialog scrolls, not the list, so the search field stays pinned and the arrow keys scroll a row to just below it (not under it). */}
      <div className="[&_[role=option]]:scroll-mt-16">
        <Listbox
          id={listId}
          label="Jump menu results"
          options={options}
          activeIndex={activeIndex}
          onActive={setActive}
          onPick={(id) => choose(entries.find((entry) => entry.id === id))}
          empty="Nothing matches"
          footer={
            allEntries.length > entries.length ? (
              <p className="px-3 py-2 text-xs text-[var(--text-muted)]">{`Showing ${entries.length} of ${allEntries.length}`}</p>
            ) : undefined
          }
          flush
          replacesPressed
        />
      </div>
      {/* The last row keeps an inset above the dialog's edge when the list scrolls (alignment audit XSL-16, R3SL-7). */}
      <div aria-hidden="true" data-jump-end className="h-2 flex-none" />
    </>
  );
}

export type JumpMenuOptions = Omit<JumpMenuProps, 'close' | 'service'> & { service?: OverlayService };

/** Opens the jump menu in a dialog and returns the function that closes it. The first list is drawn in the same call. */
export function openJumpMenu({ service = overlay, ...props }: JumpMenuOptions): () => void {
  return service.open({
    kind: 'dialog',
    title: 'Jump menu',
    headerless: true,
    size: 'palette',
    dismissOnOutsidePress: true,
    render: ({ close }) => <JumpMenu {...props} service={service} close={close} />,
  });
}
