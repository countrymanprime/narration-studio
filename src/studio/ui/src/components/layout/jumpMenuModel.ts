import type { PageContext } from '../../input/pageCommands';
import type { SearchHit } from '../../registries/search';
import type { SearchSlot } from './useJumpSearch';
import type { IconName } from '../../icons.catalog';
import { stripBidi } from '../../visibleText';

// What the jump menu lists, as data: one `Entry` per row from the three places a row comes from, and the pure functions that order
// and filter them. The component holds only the typed term, the group and the active row.

/** Where a row came from, which is also its rank: the page's own items, then the page's search hits, then the global commands. */
type Source = 'page' | 'hit' | 'command';

/** A group a row opens: a page group or a global command group. */
export type GroupRef = { source: 'page' | 'command'; name: string };

export type Entry = {
  id: string;
  /** The list heading. */
  group: string;
  title: string;
  /** Matched against the typed term and shown in the muted line. */
  hint?: string;
  /** Matched against the typed term, not drawn. */
  keywords?: readonly string[];
  sub?: string;
  keys?: string[];
  icon?: IconName;
  snippet?: SearchHit['snippet'];
  pageOnly?: SearchHit['pageOnly'];
  source: Source;
  /** The page or command group the row belongs to, for the group views. */
  groupName: string;
  /** A group row or the back row: choosing it changes the list and leaves the menu open. */
  opens?: GroupRef | 'back';
  /** Set on the row that opens a page: the page's name, and its place in the side navigation. */
  page?: { name: string; order: number };
  /** Why the command cannot run now: it stays listed, off, with this reason. */
  disabledReason?: string;
  /** Running it keeps the menu open and asks the providers again when it settles (`ProvidedCommand.staysOpen`). */
  staysOpen?: string;
  /** A search source's row while its answer is awaited: listed, off, and not counted as a result. */
  waiting?: true;
  run: () => void | Promise<unknown>;
};

/** The title of a search source's row while its answer is awaited. */
const WAITING_TITLE = 'Searching…';

export const PAGE_HEADING = 'On this page';
export const COMMANDS_HEADING = 'Commands';
/** The group of a page item that names none. */
const DEFAULT_PAGE_GROUP = 'Actions';

export const pageHeading = (group: string) => `${PAGE_HEADING} · ${group}`;

/** Every page item as a row. A loaded item with the id of one already there is dropped. */
export function pageEntries(page: PageContext | null, loaded: PageContext['items'] = []): Entry[] {
  if (!page) return [];
  const seen = new Set(page.items.map((row) => row.id));
  return [...page.items, ...loaded.filter((row) => !seen.has(row.id))].map((row) => ({
    id: `page-${row.id}`,
    group: pageHeading(row.group ?? DEFAULT_PAGE_GROUP),
    groupName: row.group ?? DEFAULT_PAGE_GROUP,
    title: row.label,
    hint: row.hint,
    keywords: row.keywords,
    icon: row.icon,
    source: 'page',
    disabledReason: row.disabledReason,
    run: row.run,
  }));
}

/** The rows a page contributes when nothing is typed: one per group, under the page heading. */
export function pageGroupRows(entries: readonly Entry[]): Entry[] {
  const names = [...new Set(entries.map((entry) => entry.groupName))];
  return names.map((name) => ({
    id: `page-group-${name}`,
    group: PAGE_HEADING,
    groupName: name,
    title: name,
    sub: `${entries.filter((entry) => entry.groupName === name).length} ›`,
    source: 'page',
    opens: { source: 'page', name },
    run: () => {},
  }));
}

// The isolates round a narrator's name in an Undo row's title (#4129) draw nothing, so a typed term matches across them.
const textOf = (entry: Entry) =>
  `${stripBidi(entry.title)} ${entry.source === 'page' ? entry.groupName : ''} ${entry.hint ?? ''} ${entry.keywords?.join(' ') ?? ''}`.toLowerCase();

const matches = (entry: Entry, tokens: readonly string[]) => {
  const text = textOf(entry);
  return tokens.every((token) => text.includes(token));
};

/** A title that starts with the term before one that only holds it; the order inside each stays the source's. */
function startsFirst<T extends { title: string }>(rows: readonly T[], term: string): T[] {
  const lead = (row: T) => (stripBidi(row.title).toLowerCase().startsWith(term) ? 0 : 1);
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => lead(a.row) - lead(b.row) || a.index - b.index)
    .map(({ row }) => row);
}

/** Search hits as rows, each source's in its place, and a waiting row for a source that has not answered yet. */
export function hitEntries(slots: readonly SearchSlot[]): Entry[] {
  return slots.flatMap((slot): Entry[] =>
    'waiting' in slot
      ? [{ id: `hit-${slot.order}-waiting`, group: slot.waiting, groupName: slot.waiting, title: WAITING_TITLE, source: 'hit', waiting: true, run: () => {} }]
      : slot.hits.map((hit, index) => ({
          id: `hit-${slot.order}-${index}`,
          group: hit.group,
          groupName: hit.group,
          title: hit.title,
          sub: hit.sub,
          snippet: hit.snippet,
          source: 'hit',
          pageOnly: hit.pageOnly,
          run: hit.run,
        })),
  );
}

/** A page asked for by name: a word of its name starts with what was typed, from three letters on, or is what was typed. */
const named = (entry: Entry, term: string) => {
  const name = entry.page?.name.toLowerCase();
  if (!name) return false;
  return term.length >= 3 ? ` ${name}`.includes(` ${term}`) : name.split(' ').includes(term);
};

/**
 * The rows for a typed term, ranked (council on #4642): the pages asked for by name, in the side navigation's order, then a command whose whole name was typed,
 * then the page's matching items, the page's search hits and the other commands. A row is listed once. `commandsOnly` leaves the hits out; `pageOnly` (Ctrl+F,
 * which searches this page) leaves the commands out.
 */
export function rankEntries({
  page,
  hits,
  commands,
  term,
  pageOnly,
  commandsOnly,
}: {
  page: readonly Entry[];
  hits: readonly Entry[];
  commands: readonly Entry[];
  term: string;
  pageOnly: boolean;
  commandsOnly: boolean;
}): Entry[] {
  // A term pasted from a History row keeps its isolate marks, and one typed with a direction mark holds them too: they draw nothing, so they are not matched.
  const plain = stripBidi(term);
  const tokens = plain.split(/\s+/).filter(Boolean);
  const own = startsFirst(
    page.filter((entry) => matches(entry, tokens)),
    plain,
  );
  const found = commandsOnly ? [] : hits.filter((entry) => pageOnly || !entry.pageOnly);
  const global = pageOnly
    ? []
    : startsFirst(
        commands.filter((entry) => matches(entry, tokens)),
        plain,
      );
  const pages = pageOnly ? [] : commands.filter((entry) => named(entry, plain)).sort((a, b) => a.page!.order - b.page!.order);
  const exact = global.filter((entry) => !pages.includes(entry) && stripBidi(entry.title).toLowerCase() === plain);
  return [...pages, ...exact, ...own, ...found, ...global.filter((entry) => !pages.includes(entry) && !exact.includes(entry))];
}
