import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useContextProvider, type ContextProvider } from '../../../registries/context';
import type { DeliveryProfile, MeasureFileResult } from '../../../types';
import { IconButton } from '../../primitives/IconButton';
import { Panel } from '../../primitives/Panel';
import { PANEL_HEADER_CLASS } from '../../primitives/panelStyles';
import { statusTone } from '../../../kinds/statusTone';
import { StatusBadge } from '../../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../primitives/Table';
import type { FileActions } from './FileActions';
import { buildChapterRows, buildRows, sharedWaiting, type Cell, type ChapterSlot, type FileRow, type TextMatches } from './rows';
import type { DawGates, Gate } from './useDawGates';
import { useMasterSelection } from './useMasterSelection';

/** The file a right-click landed on: the marker in the row's first cell. */
const fileIdOf = (target: Element): string | null => target.closest('tr')?.querySelector('[data-file]')?.getAttribute('data-file') ?? null;

const DANGER = { color: 'var(--danger-text)' };
const MUTED = { color: 'var(--text-muted)' };

/**
 * The column widths (`Table columns`): File takes what is left, every other column is fixed, so a long message or a long name wraps in its
 * own column and never moves the others between states (XMS-3, R4MS1-2). Each holds its heading and its longest value on one line ("Not
 * measured", "✕ 0.4 / ✕ 6.1"), the outer ones with the card's 16 px inset.
 * The table's own floor (`TABLE_FLOOR`) keeps File at least about 10rem: under it the table scrolls in its box rather than breaking a
 * chapter name a letter a line (XMS-1).
 */
const COLUMNS = ['auto', '3.75rem', '4rem', '4rem', '5.75rem', '6.25rem', '5.75rem', '6.75rem'] as const;
const TABLE_FLOOR = 'min-w-[44rem]';
/**
 * Under the floor (a card narrower than 44 rem: the tablet width and the 390 reflow) a row is a block, not a clipped table row (#2635): the
 * file's name with its Result at the right, the measurements under them, each named by a label drawn from the heading that goes. The
 * body is the grid and each row a subgrid of it, so a measurement is as wide as its widest cell down the list (the Pickups table's way).
 */
const NARROW_TABLE =
  '@max-[44rem]:block @max-[44rem]:min-w-0 @max-[44rem]:[&>colgroup]:hidden @max-[44rem]:[&>thead]:sr-only @max-[44rem]:[&>tbody]:grid @max-[44rem]:[&>tbody]:grid-cols-[auto_auto_auto_auto_minmax(0,1fr)] @max-[44rem]:[&>tbody]:gap-x-3 @max-[44rem]:[&_td]:h-auto! @max-[44rem]:[&_td]:border-b-0';
const NARROW_ROW =
  '@max-[44rem]:grid! @max-[44rem]:col-span-full @max-[44rem]:grid-cols-subgrid @max-[44rem]:border-b @max-[44rem]:border-[var(--border)] @max-[44rem]:px-4 @max-[44rem]:py-2 @max-[44rem]:last:border-b-0 @max-[44rem]:[&>td]:px-0! @max-[44rem]:[&>td]:py-0!';
const NARROW_FILE = '@max-[44rem]:col-[1/-1] @max-[44rem]:row-1 @max-[44rem]:mr-[6.5rem] @max-[44rem]:pb-1!';
const NARROW_RESULT = '@max-[44rem]:col-[1/-1] @max-[44rem]:row-1 @max-[44rem]:justify-self-end @max-[44rem]:pb-1!';
/** A measurement's cell in a narrow row: left-aligned under the name, its heading (`StackedHeading`) above it. */
const STAT = {
  length: '@max-[44rem]:row-2 @max-[44rem]:col-1 @max-[44rem]:text-left!',
  rms: '@max-[44rem]:row-2 @max-[44rem]:col-2 @max-[44rem]:text-left!',
  peak: '@max-[44rem]:row-2 @max-[44rem]:col-3 @max-[44rem]:text-left!',
  noise: '@max-[44rem]:row-2 @max-[44rem]:col-4 @max-[44rem]:text-left!',
  headTail: '@max-[44rem]:row-2 @max-[44rem]:col-[5/-1] @max-[44rem]:text-left!',
  text: '@max-[44rem]:row-3 @max-[44rem]:col-[1/-1] @max-[44rem]:text-left!',
} as const;
/** The message of a row with no measurements: under the name, from the second column on; empty when the card says it once. */
const NARROW_MESSAGE = '@max-[44rem]:col-[1/-1] @max-[44rem]:row-2 @max-[44rem]:empty:hidden';
/** The sticky header row is 36 px (2.25rem): a row scrolled into view stops below it, not under it (`scrollIntoView` honours `scroll-padding-top` of the scrolling box). */
export const HEADER_CLEARANCE = '[scroll-padding-top:2.25rem]';
/** Brings a row into `box` below its sticky header, scrolling the box and nothing around it. */
function scrollWithin(box: HTMLElement, row: Element): void {
  const outer = box.getBoundingClientRect();
  const inner = row.getBoundingClientRect();
  const header = box.querySelector('thead')?.getBoundingClientRect().height ?? 0;
  if (inner.top < outer.top + header) box.scrollTop -= outer.top + header - inner.top;
  else if (inner.bottom > outer.bottom) box.scrollTop += inner.bottom - outer.bottom;
}
/** More chapters than this scroll inside the card, which shows about ten rows (rule 6, #2639). */
const SCROLL_AFTER = 9;
const NOWRAP = 'whitespace-nowrap';

/** The column headings: the header row draws them, and a stacked row draws each over its value (`StackedHeading`), so the two cannot differ. */
const HEADING = {
  file: 'File',
  length: 'Length',
  rms: 'RMS',
  peak: 'Peak',
  noise: 'Noise floor',
  headTail: 'Head / tail',
  text: 'Text',
  result: 'Result',
} as const;

/** A measurement's heading over its value in a stacked row. The header row is read by a screen reader there (`sr-only`), so this is hidden from it. */
function StackedHeading({ children }: { children: string }) {
  return (
    <span aria-hidden="true" className="hidden font-sans text-[0.6875rem] font-normal text-[var(--text-muted)] uppercase @max-[44rem]:block">
      {children}
    </span>
  );
}

const NOTHING_MEASURED = 'Nothing measured yet.';

/** A measured value; one the profile's rule did not meet is red, bold, marked with a cross and said in words for a screen reader. */
function Value({ cell }: { cell: Cell | undefined }) {
  if (!cell) return null;
  // "Not checked" is a plain neutral state (no recording check backs this file), not a miss.
  if (cell.unchecked) return <span style={MUTED}>{cell.text}</span>;
  return (
    <span className={cell.missed ? 'font-semibold' : undefined} style={cell.missed ? DANGER : undefined}>
      {cell.missed && <span aria-hidden="true">✕ </span>}
      {cell.text}
      {cell.missed && <span className="sr-only"> (not met)</span>}
    </span>
  );
}

function Result({ row }: { row: FileRow }) {
  if (row.waiting) return <StatusBadge tone={statusTone(row.waitingPill === 'Measuring' ? 'checking' : 'waiting')} label={row.waitingPill ?? 'Waiting'} />;
  if (row.verdict === 'fail') return <StatusBadge tone={statusTone('fail')} label="Fail" icon="✕" />;
  if (row.verdict === 'pass') return <StatusBadge tone={statusTone('pass')} label="Pass" />;
  return <StatusBadge tone={statusTone('not_checked')} label="Not judged" />;
}

/**
 * The table panel's header row (the mock's `.ph`): `heading` (the page title, the chapter bar and the profile pill) at the left; at the
 * right "Check the files again", with the icon the run button has for it (the round arrows mean "read again"). The page's run controls (`controls`, which the mock lacks) sit in a strip under it,
 * and under that the card's notices (`notices`: a run's progress, what could not be read, the lines rows share), each at the card's inset.
 */
function FilesHeader({
  heading,
  controls,
  notices,
  actions,
  gates,
}: {
  heading?: ReactNode;
  controls?: ReactNode;
  notices: readonly ReactNode[];
  actions: Pick<FileActions, 'onRecheck'>;
  gates: DawGates;
}) {
  const gate: Gate = gates.recheck;
  return (
    <>
      <div className={PANEL_HEADER_CLASS}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">{heading}</div>
        <IconButton action="recheckFiles" disabledReason={gate.ok ? undefined : gate.reason} onClick={actions.onRecheck} />
      </div>
      {controls && <div className="flex flex-wrap items-center justify-end gap-2 border-b border-[var(--border)] px-4 py-2 last:border-b-0">{controls}</div>}
      {notices.length > 0 && <div className="flex flex-col gap-2 border-b border-[var(--border)] px-4 py-3 text-sm last:border-b-0">{notices}</div>}
    </>
  );
}

/**
 * Master & QC's per-file checks (the research mock's Master page): one row per file, each level red when the profile's rule on
 * it was not met, the Result column in words, and a row with no measurements saying what it waits on ("<reason> · not mastered").
 * The caller owns which file is selected (it is the shared chapter). Right-click on a row offers its checks through the context
 * provider; the actions themselves are the page's (`FileActions`).
 */
export function FilesTable({
  files,
  profile,
  slots,
  openPickups,
  texts,
  heading,
  controls,
  notices = [],
  selected,
  onSelect,
  onOpening,
  actions,
  gates,
  linked,
}: {
  files: readonly MeasureFileResult[];
  /** Without one (still being read) the panel holds its header only. */
  profile: DeliveryProfile | undefined;
  /** The chapters, credits and retail sample that each get a row; without them there is a row per file only. */
  slots?: readonly ChapterSlot[];
  /** Open pickups by chapter id (the Pickups page's list); a row with no file says how many it waits on. */
  openPickups?: Readonly<Record<string, number>>;
  /** The current Recording Check of each measured file's chapter by file path, for the Text column; a file without one says "Not checked", one that could not be read "Not read". */
  texts?: TextMatches;
  /** The page title, chapter bar and profile pill, drawn in the panel's header. */
  heading?: ReactNode;
  /** The page's run controls, drawn beside "Check the files again". */
  controls?: ReactNode;
  /** The page's notices for this card (a run's progress, a read that failed), drawn under the controls; a falsy one is skipped. */
  notices?: readonly ReactNode[];
  selected: string | undefined;
  onSelect: (fileId: string) => void;
  /** The opening pick the table makes when nothing is selected, apart from the narrator's own (see `useMasterSelection`). */
  onOpening?: (fileId: string) => void;
  actions: FileActions;
  /** What the DAW lets the files do, the page's one read of it. */
  gates: DawGates;
  /** The row a link asked for: it is shown even if the page has to move. */
  linked?: string;
}) {
  const rows = useMemo(() => {
    if (!profile) return [];
    return slots ? buildChapterRows(files, profile, slots, openPickups, texts) : buildRows(files, profile);
  }, [files, profile, slots, openPickups, texts]);
  const { current, bind, onKeyDown } = useMasterSelection({ rows, selected, onSelect, onOpening });
  // The selected row is brought into the capped, scrolling box: a chapter restored far down the list, a `#file=` link, or one reached by the arrow keys. The chapter can be selected before
  // the box and its rows exist (the kept chapter is set first, the profile and files come later), so this also runs when the box mounts and when the rows arrive.
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const bindBox = useCallback(
    (node: HTMLDivElement | null) => {
      setScroller(node);
      bind(node);
    },
    [bind],
  );
  const rowCount = rows.length;
  // The link already shown: coming back to its chapter later is a step like any other.
  const shownLink = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!current || !scroller || rowCount === 0) return;
    const mark = [...scroller.querySelectorAll('[data-file]')].find((node) => node.getAttribute('data-file') === current);
    const row = mark?.closest('tr');
    if (!row) return;
    // Stepping to a chapter scrolls the table's own box only: moving the page would take the chapter arrows from under the pointer (#4631).
    if (current === linked && shownLink.current !== linked) {
      shownLink.current = linked;
      // Not returned: newer engines answer with a promise, which React would call as the effect's cleanup.
      row.scrollIntoView?.({ block: 'nearest' });
    } else scrollWithin(scroller, row);
  }, [current, scroller, rowCount, linked]);
  // A message rows share is said once, in the card, and no row repeats it; with no file measured at all one line says so for every row.
  const shared = useMemo(() => sharedWaiting(rows), [rows]);
  const sharedTexts = useMemo(() => new Set(shared.map((group) => group.text)), [shared]);
  const notes = !profile
    ? []
    : files.length === 0
      ? [NOTHING_MEASURED, ...shared.filter((group) => !rows.some((row) => row.noFile && row.waiting === group.text)).map((group) => group.line)]
      : shared.map((group) => group.line);

  const provider = useMemo<ContextProvider>(
    () => ({
      match: (target) => fileIdOf(target) !== null,
      items: (target) => {
        const row = rows.find((candidate) => candidate.id === fileIdOf(target));
        if (!row) return [];
        return [
          { key: 'show', label: 'Show the checks', onSelect: () => onSelect(row.id) },
          {
            key: 'play',
            label: 'Play the quietest 5 s',
            unavailable: row.noFile
              ? 'This chapter has no file yet.'
              : row.waiting
                ? 'This file is not mastered yet.'
                : gates.play.ok
                  ? undefined
                  : gates.play.reason,
            onSelect: () => actions.onPlayQuietest(row.id),
          },
          {
            key: 'open',
            label: `Open in ${gates.dawName}`,
            unavailable: row.noFile ? 'This chapter has no file yet.' : gates.open.ok ? undefined : gates.open.reason,
            onSelect: () => actions.onOpenInDaw(row.id),
          },
          { key: 'recheck', label: 'Check the files again', unavailable: gates.recheck.ok ? undefined : gates.recheck.reason, onSelect: actions.onRecheck },
        ];
      },
    }),
    [rows, gates, actions, onSelect],
  );
  useContextProvider(provider);

  return (
    <Panel flush label="Per-file checks">
      <FilesHeader
        heading={heading}
        controls={controls}
        notices={[
          ...notices.filter(Boolean),
          ...notes.map((note) => (
            <p key={note} style={MUTED}>
              {note}
            </p>
          )),
        ]}
        actions={actions}
        gates={gates}
      />
      {/* The keys sit on the wrapper: a row's own Enter and Space come from `TableRow`, the arrows from here. It is the containing block of
          the cells' screen-reader text (`sr-only`, absolute), so that text scrolls with the table instead of widening the page. */}
      {profile && (
        <div
          ref={bindBox}
          onKeyDown={onKeyDown}
          className={`scroll-x-edges @container relative max-h-[26rem] [scrollbar-gutter:auto] overflow-auto ${HEADER_CLEARANCE}`}
          tabIndex={rows.length > SCROLL_AFTER ? 0 : undefined}
          role="group"
          aria-label="Per-file checks scroll area"
        >
          <Table grid label="Per-file checks" columns={COLUMNS} className={`${TABLE_FLOOR} ${NARROW_TABLE}`}>
            <TableHead sticky>
              <TableRow>
                <TableHeader className={NOWRAP}>{HEADING.file}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.length}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.rms}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.peak}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.noise}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.headTail}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.text}</TableHeader>
                <TableHeader className={NOWRAP}>{HEADING.result}</TableHeader>
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <FileTableRow
                  key={row.id}
                  row={row}
                  said={row.waiting !== undefined && sharedTexts.has(row.waiting)}
                  selected={row.id === current}
                  onSelect={onSelect}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </Panel>
  );
}

/** `said`: the row's message is one the card already says for several rows, so the row leaves it out. */
function FileTableRow({ row, said, selected, onSelect }: { row: FileRow; said: boolean; selected: boolean; onSelect: (id: string) => void }) {
  return (
    // `data-no-file` marks a chapter nothing was rendered for, for the visual suite's drivers: since a shared message is said once in
    // the card, such a row no longer carries text that tells it apart.
    <TableRow onActivate={() => onSelect(row.id)} selected={selected} className={NARROW_ROW} data={row.noFile ? { 'data-no-file': '' } : undefined}>
      <TableCell className={`break-words ${NARROW_FILE}`}>
        {/* The marker the right-click provider reads: a row's own attributes are the primitive's. */}
        <span data-file={row.id} className="contents" />
        {/* `dir="auto"`: a right-to-left name reads from its own side, and its wrap stays inside the cell beside Result. */}
        <span dir="auto">{row.name}</span>
      </TableCell>
      {row.waiting ? (
        <>
          <TableCell numeric className="@max-[44rem]:hidden">
            —
          </TableCell>
          <TableCell colSpan={5} muted className={NARROW_MESSAGE}>
            {said ? null : `${row.waiting} · not mastered`}
          </TableCell>
        </>
      ) : (
        <>
          <TableCell numeric className={STAT.length}>
            <StackedHeading>{HEADING.length}</StackedHeading>
            {row.length}
          </TableCell>
          <TableCell numeric className={STAT.rms}>
            <StackedHeading>{HEADING.rms}</StackedHeading>
            <Value cell={row.rms} />
          </TableCell>
          <TableCell numeric className={STAT.peak}>
            <StackedHeading>{HEADING.peak}</StackedHeading>
            <Value cell={row.peak} />
          </TableCell>
          <TableCell numeric className={STAT.noise}>
            <StackedHeading>{HEADING.noise}</StackedHeading>
            <Value cell={row.noiseFloor} />
          </TableCell>
          <TableCell numeric className={STAT.headTail}>
            <StackedHeading>{HEADING.headTail}</StackedHeading>
            <Value cell={row.head} /> / <Value cell={row.tail} />
          </TableCell>
          <TableCell numeric className={`${NOWRAP} ${STAT.text}`}>
            <StackedHeading>{HEADING.text}</StackedHeading>
            <Value cell={row.text} />
          </TableCell>
        </>
      )}
      <TableCell align="right" className={`${NOWRAP} ${NARROW_RESULT}`}>
        <Result row={row} />
      </TableCell>
    </TableRow>
  );
}
