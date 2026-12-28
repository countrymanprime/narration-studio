import { READING_NOTES } from './readingWords';
import { LoadErrorPanel } from '../../layout/LoadError';
import { focusWhatCameIn } from '../../layout/focusWhatCameIn';
import type { ReadAgain } from '../../storybible/useToldRead';
import { focusIsLost } from '../../../hooks/focusIsLost';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject, useLayoutEffect } from 'react';
import type { Finding } from '../../../api/contracts/findings';
import { useSearchSource } from '../../../registries/search';
import { useSaidLate } from '../../../hooks/useSaidLate';
import { IconButton } from '../../primitives/IconButton';
import { Pill } from '../../primitives/Pill';
import { SearchField } from '../../primitives/SearchField';
import { Select } from '../../primitives/Select';
import { NotesTable } from './NotesTable';
import {
  NOTE_CHIPS,
  NOTE_SORTS,
  chipCounts,
  countDigits,
  inWindow,
  matchesChip,
  matchesFind,
  noteRow,
  notesSource,
  sourcesText,
  windowIsNarrow,
  type NoteChip,
  type NoteRow,
  type NoteSort,
  type NoteWindow,
} from './noteRows';

const FIGURE_SPACE = ' ';

/** "Sources: <analyzer> <n> · ..." from every note in scope, before the filters (the mock's `#psources`, `sourcesOf(base)`). Nothing is drawn while there are no rows. `retry` stands at its end. */
function SourcesLine({ rows, retry }: { rows: readonly NoteRow[]; retry: ReactNode }) {
  if (rows.length === 0) return null;
  return (
    // The Retry is as tall as the line, whose end is kept clear of the words, so it comes and goes without moving the rows.
    <div className="relative">
      <p className="py-1.5 pr-14 pl-4 text-xs text-[var(--text-muted)]">Sources: {sourcesText(rows)}</p>
      <div className="absolute top-0 right-4">{retry}</div>
    </div>
  );
}

/** After a Retry that worked the keyboard is on the list's frame, where a second Enter opens nothing. */
const focusList = focusWhatCameIn({ within: '[data-after-retry]' });

/** How long typing in Find in notes must pause before the selection follows the list. */
const FIND_PAUSE_MS = 300;

/**
 * The queue panel of the rebuilt Proof page: "Notes · N of M", the chips with their counts, "In view" while the waveform window
 * is narrower than the chapter, the sort, find in notes, the Sources line and the table. It takes the host's page of findings,
 * already in the order `sort` asked for; the sort choice is reported up so the container puts it in `FindingsQuery.sort`.
 * Selection is the caller's (SN-Q42 and the Inspector read it).
 */
export function NotesPanel({
  findings,
  allChapters,
  sort,
  onSortChange,
  selectedId,
  onSelect,
  onShownChange,
  onFiltered,
  window: win,
  badge,
  linked,
  view = '',
  lead,
  actions,
  pinned,
  keyMoved,
  reading,
  onRetry,
  again,
}: {
  findings: readonly Finding[];
  allChapters: boolean;
  sort: NoteSort;
  onSortChange: (sort: NoteSort) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** The ids the list shows right now, in order, so the page's own keys step through the same rows. */
  onShownChange?: (ids: readonly string[]) => void;
  /** The ids the chips and Find in notes leave listed ("In view" apart), or null when neither filters. Told once typing pauses. */
  onFiltered?: (ids: readonly string[] | null) => void;
  /** The waveform window (SN-Q42 owns it): the "In view" chip appears only when it is narrower than the chapter. */
  window?: NoteWindow;
  badge?: (row: NoteRow) => ReactNode;
  /** The note a link or the jump menu asked for: it is shown even if the page has to move. */
  linked?: string | null;
  /** The chapter whose notes are listed, or All chapters: a change of it never moves the page. */
  view?: string;
  /** The page's icon between the sort and find in notes (mock: Check recordings). */
  lead?: ReactNode;
  /** The page's icons after find in notes (mock: Import proofer sheet, Export for proofer). */
  actions?: ReactNode;
  /** The note whose waveform pin was just pressed (`NotesTable`). */
  pinned?: RefObject<string | null>;
  /** Set by the page when one of its note keys moved the selection with the keyboard in this list: the focus then goes with it. */
  keyMoved?: RefObject<boolean>;
  /** The notes of what is on screen are not in: being read, or the read failed. The list keeps its frame and names no note. */
  reading?: 'reading' | 'failed';
  /** Reads again what could not be read. */
  onRetry?: () => void;
  /** The read of the notes: while it has failed a Retry stands here, in the list's place when it has none to show, else beside its controls. */
  again?: ReadAgain;
}) {
  const [chip, setChip] = useState<NoteChip>('all');
  // On from the start, as in the mock (`winFilter: true`): the list follows the stretch the waveform shows once it is narrower than the chapter.
  const [inView, setInView] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const root = useRef<HTMLElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  // Whether a note row last held focus: a selection the page moves (the step after a decision) then brings focus along, and one made while
  // focus is on the Inspector, the sort box or the find field leaves it there.
  const rowFocused = useRef(false);

  const base = useMemo(() => findings.map(noteRow), [findings]);
  const counts = useMemo(() => chipCounts(base), [base]);
  const digits = countDigits(counts);
  const narrow = windowIsNarrow(win);
  // The keyboard stays with the notes while others are read (#4822): from a row (or Retry) it waits on the list's frame and comes back to the
  // selected row, unless the narrator has moved it meanwhile. Looked at while rendering, before the rows leave the page and drop it.
  const held = useRef(false);
  const wasReading = useRef(reading);
  if (reading && !wasReading.current) {
    const at = typeof document === 'undefined' ? null : document.activeElement;
    held.current = !!at && at !== frame.current && !!frame.current?.contains(at);
  }
  // Retry worked: it is about to go with the keyboard on it, which stays with the notes.
  const retried = useRef(false);
  if (!reading && wasReading.current === 'failed') retried.current = held.current = !!frame.current?.contains(document.activeElement);
  wasReading.current = reading;
  useLayoutEffect(() => {
    if (!held.current) return;
    const at = document.activeElement;
    const fromRetry = retried.current;
    retried.current = false;
    if (!fromRetry && !focusIsLost() && at !== frame.current && !frame.current?.contains(at)) {
      held.current = false;
      return;
    }
    if (reading) {
      if (!frame.current?.contains(at)) frame.current?.focus({ preventScroll: true });
      return;
    }
    // After Retry the list itself takes it, on its way to the selected row, and keeps it over All chapters, where Enter on a row opens its chapter.
    if (fromRetry) {
      frame.current?.focus({ preventScroll: true });
      if (allChapters) {
        held.current = false;
        return;
      }
    }
    const row = frame.current?.querySelector<HTMLElement>('tr[aria-current="true"]');
    if (!row) return;
    held.current = false;
    row.focus({ preventScroll: true });
  });
  // The card keeps the height it had while the next notes are read, so nothing below it moves (#4822).
  const height = useRef(0);
  useLayoutEffect(() => {
    if (!reading) height.current = root.current?.offsetHeight ?? 0;
  });
  const late = useSaidLate(reading === 'reading', view);
  // "In view" keeps the selected note listed when a zoom takes the window past it (#4683): the Note panel still shows it, and a decision key must mark
  // the note the narrator sees there.
  const rows = useMemo(
    () => base.filter((r) => matchesChip(r, chip) && (!inView || !narrow || r.id === selectedId || inWindow(r, win)) && matchesFind(r, query)),
    [base, chip, inView, narrow, win, query, selectedId],
  );

  // A note with no time has no place in the waveform window, so from it "In view" cannot say which notes are its neighbours: the steps go along the
  // list without it. The rows drawn stay as they are, so nothing moves under the pointer (#4799).
  const adrift = base.find((r) => r.id === selectedId)?.seconds === null;
  const walk = useMemo(() => (adrift ? base.filter((r) => matchesChip(r, chip) && matchesFind(r, query)) : rows), [adrift, base, chip, query, rows]);

  // The page's own keys (J/K, the arrows, the step after a decision) walk these rows, not every note the chapter holds.
  // `rows` is rebuilt whenever the waveform window object is, so the ids are compared by value before the page is told.
  const shownIds = useMemo(() => walk.map((r) => r.id), [walk]);
  const shownKey = shownIds.join('\u0000');
  const reported = useRef<string | null>(null);
  useEffect(() => {
    if (reported.current === shownKey) return;
    reported.current = shownKey;
    onShownChange?.(shownIds);
  }, [shownKey, shownIds, onShownChange]);

  // What the chips and the find box list, for the selection to follow (#4672). "In view" is left out: it moves with the waveform, which moves with
  // the selection.
  const filtering = chip !== 'all' || query.trim() !== '';
  const listedKey = filtering
    ? base
        .filter((r) => matchesChip(r, chip) && matchesFind(r, query))
        .map((r) => r.id)
        .join('\u0000')
    : null;
  const tellFiltered = useRef(onFiltered);
  tellFiltered.current = onFiltered;
  useEffect(() => {
    const tell = () => tellFiltered.current?.(listedKey === null ? null : listedKey === '' ? [] : listedKey.split('\u0000'));
    // A find waits for the typing to pause, so the Note panel does not jump at every letter.
    if (query === '') return tell();
    const wait = setTimeout(tell, FIND_PAUSE_MS);
    return () => clearTimeout(wait);
  }, [listedKey, query]);

  // What had focus when find opened, so Escape hands it back; the Find button when that is gone or was the field itself.
  const findOpener = useRef<HTMLElement | null>(null);
  const openFind = useCallback(() => {
    const active = document.activeElement;
    findOpener.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setFindOpen(true);
  }, []);
  const closeFind = () => {
    setFindOpen(false);
    setQuery('');
  };
  const closeFindToOpener = () => {
    const back = findOpener.current?.isConnected ? findOpener.current : root.current?.querySelector<HTMLElement>('button[aria-label="Find in notes"]');
    back?.focus();
    closeFind();
  };
  const clearFilters = () => {
    setChip('all');
    setInView(false);
    closeFind();
  };

  // Ctrl+F is the shell's jump menu here as on every page (#2251 item 23); the notes are one of its search sources. Choosing a note finds its
  // term in the list, with the chips and "In view" cleared so the note shows, and selects it.
  const latest = useRef({ base, onSelect });
  latest.current = { base, onSelect };
  const findFromMenu = useCallback((term: string, id?: string) => {
    setChip('all');
    setInView(false);
    setQuery(term);
    setFindOpen(true);
    if (id) latest.current.onSelect(id);
  }, []);
  useSearchSource(useMemo(() => notesSource(() => latest.current.base, findFromMenu), [findFromMenu]));

  // A key move brings the selected row's focus with it, so the tab-order row and the focus never disagree.
  useEffect(() => {
    const keyMove = keyMoved?.current && root.current?.contains(document.activeElement);
    if (keyMoved) keyMoved.current = false;
    // The row is followed from a message too (its Undo selects the note again), never from anywhere else the narrator has gone meanwhile.
    const at = document.activeElement;
    const followed = rowFocused.current && (focusIsLost() || at?.closest('[data-toast-region]') || root.current?.contains(at));
    if (!keyMove && !followed) return;
    root.current?.querySelector<HTMLElement>('tr[aria-current="true"]')?.focus();
  }, [selectedId, keyMoved]);

  // In the Sources line, where it moves nothing; with no notes there is no such line, and the bar has room.
  const readAgain = again?.unread && !reading && (
    <IconButton ref={focusList} action="retry" size="xs" label="Read the notes again" pending={again.busy} onClick={() => onRetry?.()} />
  );
  return (
    <section
      ref={root}
      aria-label="Notes"
      style={reading ? { minHeight: height.current || undefined } : undefined}
      onFocus={(event) => (rowFocused.current = event.target instanceof HTMLTableRowElement)}
      onBlur={(event) => {
        // Focus going to another row keeps it, and so does a visit to a message, which gives it back; going anywhere else (or out of the window) lets it go.
        const to = event.relatedTarget;
        const keeps = to instanceof Element && (to.closest('[data-toast-region]') || (to instanceof HTMLTableRowElement && root.current?.contains(to)));
        if (!keeps) rowFocused.current = false;
      }}
      // Clipped to its rounded corners, so the selected and last rows' fills and rules end on the card's curve (XPF-25).
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]"
    >
      <div className="flex flex-wrap items-center gap-3 px-4 py-2">
        <h2 className="text-base font-semibold">
          Notes
          {reading ? '' : ` · ${rows.length}${rows.length !== base.length ? ` of ${base.length}` : ''}`}
        </h2>
        <div role="group" aria-label="Filter notes" className="flex flex-wrap gap-1.5">
          {NOTE_CHIPS.map(({ key, label }) => (
            <Pill
              key={key}
              label={`${label} ${(reading ? '' : String(counts[key])).padStart(digits, FIGURE_SPACE)}`}
              active={chip === key}
              look="filter"
              onClick={() => setChip(key)}
            />
          ))}
        </div>
        {/* "In view" follows the waveform window: a toggle of its own, set off from the chips, which pick one filter (R3PF-12). */}
        {narrow && (
          <div className="border-l border-[var(--border)] pl-3">
            <Pill label="In view" look="filter" active={inView} onClick={() => setInView((on) => !on)} />
          </div>
        )}
        {/* One place at every width: the right end of the chips row, or the right of its own row once it no longer fits there
            (alignment audit XPF-13). It wraps inside itself before it would run out of the card (XPF-1). */}
        <div className="ml-auto flex max-w-full min-w-0 flex-wrap items-center justify-end gap-1.5">
          {base.length === 0 && readAgain}
          {(base.length > 0 || reading) && (
            <Select label="Sort notes" value={sort} onChange={(value) => onSortChange(value as NoteSort)} options={NOTE_SORTS} />
          )}
          {lead}
          {findOpen && (
            <div className="w-44 max-w-full min-w-0 flex-[0_1_11rem]">
              <SearchField
                label="Find in notes"
                placeholder="Find in notes"
                value={query}
                onChange={setQuery}
                autoFocus
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation();
                    closeFindToOpener();
                  }
                }}
              />
            </div>
          )}
          {(base.length > 0 || reading) && <IconButton action="find" label="Find in notes" onClick={() => (findOpen ? closeFind() : openFind())} />}
          {actions}
        </div>
      </div>
      <SourcesLine rows={base} retry={readAgain} />
      {/* The table runs to the card's edges, its outer cells 16 px in like the card's own text (`--panel-pad` 0, the Table's flush-card
          edges, XPF-22), and the box shows when there is more to the side (XPF-12). It keeps no gutter for a bar it does not have: the
          side shadow would be drawn in it. */}
      <div
        ref={frame}
        className="scroll-x-edges min-h-0 flex-1 [scrollbar-gutter:auto] overflow-auto"
        style={{ '--panel-pad': '0px' } as CSSProperties}
        tabIndex={0}
        role="group"
        aria-label="Notes scroll area"
        data-notes-scroll=""
        data-after-retry=""
      >
        {reading === 'failed' ? (
          <LoadErrorPanel
            title="The notes could not be read"
            framed={false}
            message={again?.failure?.why ?? ''}
            busy={again?.busy ?? false}
            retry={() => onRetry?.()}
          />
        ) : reading ? (
          late ? (
            <p className="p-8 text-center text-sm text-[var(--text-muted)]" role="status">
              {READING_NOTES}
            </p>
          ) : null
        ) : (
          <NotesTable
            rows={rows}
            total={base.length}
            allChapters={allChapters}
            selectedId={selectedId}
            onSelect={onSelect}
            onClearFilters={clearFilters}
            badge={badge}
            linked={linked}
            view={view}
            pinned={pinned}
          />
        )}
      </div>
    </section>
  );
}
