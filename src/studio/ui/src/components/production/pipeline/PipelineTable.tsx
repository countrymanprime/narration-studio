import { Skeleton } from '../../primitives/Skeleton';
import { useEffect, useState } from 'react';
import type { StageChapterRecommendation } from '../../../types';
import type { ChapterStatus } from '../../../api/contracts/manuscript';
import { statusTone, type StatusId } from '../../../kinds/statusTone';
import { badgeClass, badgeStyle, toneColors } from '../../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSpacer } from '../../primitives/Table';
import { SpokenFigure } from '../../primitives/SpokenFigure';
import { TitleSubtitle } from '../../primitives/TitleSubtitle';
import { TooltipTarget } from '../../primitives/Tooltip';
import type { Notify } from '../../primitives/Toast';
import { openReadiness } from '../readiness/openReadiness';
import { ReadinessChip } from '../readiness/ReadinessChip';
import { VERDICT_LABEL, verdictOf } from '../readiness/verdict';
import { stageLabel } from '../../stages/stageText';
import {
  cellName,
  nameTip,
  COLUMN_LABEL,
  UNDER_WAY,
  READING,
  type CellKind,
  type GoTarget,
  type PipelineCell,
  type PipelineColumn,
  type PipelineRow,
  type RecordedFigure,
} from './pipelineRows';
import { CHANGE_HIGHLIGHT_CLASSES } from '../../primitives/changeHighlight';
import { ROW_PX, useRowWindow } from '../../../hooks/rowWindow';
import { useRovingCells } from './useRovingCells';

/** What a cell says, as a registry status: open pickups are a thing still to do (D10); the other open cell is a failed delivery check. */
const cellStatus = (cell: PipelineCell): StatusId => {
  const byKind: Record<Exclude<CellKind, 'open'>, StatusId> = { done: 'done', progress: 'in_progress', none: 'not_started' };
  return cell.kind === 'open' ? (cell.column === 'pickups' ? 'open_pickup' : 'fail') : byKind[cell.kind];
};
/**
 * The columns (Table `columns`): every stage column holds a 52 px cell and 4 px either side, the last also the card's 16 px edge. Rec.
 * holds "1h 12m" (or "<0h 01m", or "Not linked") on one line, a longer state word on two and Est. its "0h 13m" or "<0h 01m" (owner report, #2251: two columns, not one stacked), each with its
 * info mark under a centred header. The mock's 80 px stage columns left 28 px of air around each cell and squeezed the chapter names to
 * two to five lines (alignment audit XPR2-10). Chapter takes the rest, and the table never goes below a 10 rem name column: under that
 * it scrolls inside its card with the names pinned at the left (R4TA-1).
 */
const STAGE_WIDTH = '3.75rem';
const COLUMNS = ['auto', '4.5rem', '4rem', ...Array<string>(6).fill(STAGE_WIDTH), '4.5rem'];
// The Rec. and Est. headers hold a label and its info mark on one line (never clipped by the cell): 4 px of padding either side, not 10.
const FIGURE_HEAD = 'px-1!';
const STAGE_COLUMNS: readonly PipelineColumn[] = ['prep', 'record', 'edit', 'proof', 'pickups', 'master', 'qc'];
// Important: the cell's own 10 px padding is the same specificity and comes later in the stylesheet. The last column keeps its 16 px card edge.
const STAGE_CELL = 'px-1! last:pr-4!';
/**
 * The names stay in view while the stages scroll under them, on the card's own colour. The table keeps separate borders (`border-separate`, below):
 * with collapsed ones a pinned cell, being its own layer, covers the half of the row rule inside its box at a fractional scroll offset, and the rule
 * vanished under the names for that one row. In the separate model each cell draws its own rule, once, with the cell.
 */
const STICKY_NAME = 'sticky start-0 z-[1] bg-[var(--surface)]';

/** A disc half filled, drawn with CSS so it reads the same in every font. */
const underWayMark = (
  <span
    data-under-way=""
    aria-hidden="true"
    className="inline-block size-2.5 rounded-full border border-current [background:linear-gradient(90deg,currentColor_50%,transparent_50%)]"
  />
);
const textOf = (cell: PipelineCell) => {
  if (cell.state === READING) return <Skeleton className="h-3! w-5" />;
  return cell.text === UNDER_WAY ? underWayMark : cell.text;
};

function StageCell({
  row,
  cell,
  onGo,
  beside = false,
  verdict,
}: {
  row: PipelineRow;
  cell: PipelineCell;
  onGo: (target: GoTarget, chapterId: string) => void;
  /** The readiness chip shares the cell: the stage cell gives up its 52 px minimum and takes what the chip leaves. */
  beside?: boolean;
  /** The readiness verdict the cell carries in its tip and description instead of a chip (the Prep column draws none). */
  verdict?: string;
}) {
  const tip = verdict ? `${cell.tip} · ${verdict}` : cell.tip;
  const colors = toneColors(statusTone(cellStatus(cell)));
  // The mock fills an empty cell (`.cell`, --raised) rather than outlining it.
  const look = 'soft';
  // The mock's `.cell` is `width: 100%` of its column; the shape itself is only a minimum.
  const classes = `${badgeClass('cell')} w-full ${beside ? 'min-w-0! px-0!' : ''}`;
  if (!cell.go) {
    return (
      <TooltipTarget text={tip} className={beside ? 'min-w-0' : 'w-full'}>
        <span className={classes} style={badgeStyle(colors, look)} aria-label={cellName(row.name, cell)} role="img">
          {textOf(cell)}
        </span>
      </TooltipTarget>
    );
  }
  return (
    <TooltipTarget text={tip} className={beside ? 'min-w-0' : 'w-full'}>
      {/* native-control-ok: a flat cell-shaped badge that is a button; Button's padded uppercase chrome and IconButton's square do not draw the mock's cell. */}
      <button
        type="button"
        data-cell={cell.column}
        aria-label={cellName(row.name, cell)}
        aria-description={verdict}
        className={`${classes} cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus)]`}
        style={badgeStyle(colors, look)}
        onClick={() => onGo(cell.target, row.id)}
      >
        <span aria-hidden="true">{textOf(cell)}</span>
      </button>
    </TooltipTarget>
  );
}

/** The Rec. cell: the measured clock (or a muted state word, never a 0 for unknown). One image, named in full. */
function RecordedCell({ figure }: { figure: RecordedFigure }) {
  return (
    <TooltipTarget text={figure.tip}>
      <span
        role="img"
        aria-label={figure.label}
        data-recorded={figure.kind}
        className={figure.kind === 'none' ? 'inline-block whitespace-normal' : 'inline-block whitespace-nowrap'}
      >
        {/* A state word ("Folder missing", "Several tracks") is two words wider than the column: it wraps to two lines and never runs into Est. */}
        <span className={figure.kind === 'none' ? 'block font-sans text-[0.75rem] leading-[1.1] whitespace-normal text-[var(--text-muted)]' : undefined}>
          {figure.text}
        </span>
      </span>
    </TooltipTarget>
  );
}

/** "Readiness: Ready, Editing": what the chip would say, for a cell that draws none. */
const readinessSentence = (recommendation: StageChapterRecommendation): string =>
  `Readiness: ${VERDICT_LABEL[verdictOf(recommendation)]}, ${stageLabel(recommendation.from)}`;

type TableProps = {
  rows: readonly PipelineRow[];
  /** The readiness of each chapter; a chapter without one draws no chip. */
  recommendations: ReadonlyMap<string, StageChapterRecommendation>;
  /** A cell goes to the page for its stage and chapter. The components import no router. */
  onGo: (target: GoTarget, chapterId: string) => void;
  /** Where the readiness panel says what a Confirm or Dismiss did. */
  notify: Notify;
  /** Hears the chapter status a Confirm or Revert set. */
  onStatus: (chapterId: string, status: ChapterStatus) => void;
  /** The chapter an action just changed: its row is highlighted once (changeHighlight.ts). */
  justChanged?: string | null;
  /** Its readiness panel offers the chapter's recording check when nothing has checked the recording yet. */
  offerCheck?: boolean;
  /** The chapter a panel or dialog from the row menu is open for: its row stays drawn in a windowed list, so focus has a row to come back to. */
  keepRowId?: string;
};

type BodyItem = { gap: number; key: string } | { row: PipelineRow; index: number };

/** Every chapter and where it stands in each stage (the mock's PipelineTable). One format for every stage: a tick when done, the percent when under way, a dash when not started. */
export function PipelineTable({ rows, recommendations, onGo, notify, onStatus, justChanged = null, offerCheck, keepRowId }: TableProps) {
  // A long book draws the rows in view and a margin (rowWindow.ts); the row with focus stays drawn so the keyboard keeps its place.
  const [focusedId, setFocusedId] = useState<string>();
  const focusedIndex = focusedId ? rows.findIndex((row) => row.id === focusedId) : -1;
  // With focus in a panel or dialog no row has it; the row the panel was opened for stays drawn instead.
  // It stays drawn after the panel closes until focus is back in the table, since the hand-back comes a tick after the close and finds its row.
  const [lastKeptId, setLastKeptId] = useState<string>();
  useEffect(() => {
    if (keepRowId) setLastKeptId(keepRowId);
    // Focus is back in the table, or the row is gone (a chapter removed from the recording): the row is no longer kept, and does not come back drawn later.
    else if (focusedId || (lastKeptId && !rows.some((row) => row.id === lastKeptId))) setLastKeptId(undefined);
  }, [keepRowId, focusedId, lastKeptId, rows]);
  const keptId = keepRowId ?? lastKeptId;
  const keptIndex = focusedIndex >= 0 ? focusedIndex : keptId ? rows.findIndex((row) => row.id === keptId) : -1;
  const { ref, windowed, ranges } = useRowWindow(rows.length, keptIndex);
  const roving = useRovingCells(ref);
  // One flat list of rows and the spacers between them, so a row keeps its element (and its focus) as the window moves.
  const items: BodyItem[] = [];
  let next = 0;
  for (const { start, end } of ranges) {
    if (start > next) items.push({ gap: start - next, key: `gap-${next}` });
    for (let index = start; index < end; index++) items.push({ row: rows[index]!, index });
    next = end;
  }
  if (next < rows.length) items.push({ gap: rows.length - next, key: `gap-${next}` });
  return (
    // The table scrolls inside its panel at a narrow width, never the page, with a shadow on the side that has more (`scroll-x-edges`);
    // the region is a tab stop so the keyboard can scroll it.
    <div className="scroll-x-edges overflow-x-auto" tabIndex={0} role="group" aria-label="Chapter pipeline scroll area">
      <Table
        label="Chapter pipeline"
        columns={COLUMNS}
        rowCount={windowed ? rows.length + 1 : undefined}
        className="min-w-[45.75rem] border-separate border-spacing-0"
      >
        <TableHead>
          <TableRow>
            <TableHeader className={STICKY_NAME}>Chapter</TableHeader>
            <TableHeader
              className={FIGURE_HEAD}
              info="The audio on the chapter's linked track in the saved project, before editing, or a word saying why there is none. The cell's tip also says how far the chapter is recorded: through which paragraph, or to the end."
            >
              Rec.
            </TableHeader>
            <TableHeader className={FIGURE_HEAD} info="The chapter's finished length estimated from its words at the planning rate, not a measurement.">
              Est.
            </TableHeader>
            {STAGE_COLUMNS.map((column) => (
              <TableHeader key={column} className={STAGE_CELL}>
                {COLUMN_LABEL[column]}
              </TableHeader>
            ))}
          </TableRow>
        </TableHead>
        <TableBody
          bodyRef={ref}
          onKeyDown={roving.onKeyDown}
          onFocus={(event) => {
            roving.onFocus(event);
            if (windowed) setFocusedId((event.target as HTMLElement).closest<HTMLElement>('tr')?.dataset.chapterId);
          }}
          onBlur={windowed ? (event) => !event.currentTarget.contains(event.relatedTarget) && setFocusedId(undefined) : undefined}
        >
          {items.map((item) => {
            if ('gap' in item) return <TableSpacer key={item.key} height={item.gap * ROW_PX} columns={COLUMNS.length} />;
            const { row, index } = item;
            const recommendation = recommendations.get(row.id);
            return (
              <TableRow
                key={row.id}
                data={{ 'data-chapter-id': row.id, ...(row.id === justChanged ? { 'data-just-changed': '' } : {}) }}
                rowIndex={windowed ? index + 2 : undefined}
                style={windowed ? { height: ROW_PX } : undefined}
                className={row.id === justChanged ? CHANGE_HIGHLIGHT_CLASSES : ''}
              >
                {/* Broken between words, never inside one ("Caterpill / ar", R4SM-3). */}
                <TableCell className={`text-left font-medium [overflow-wrap:break-word] ${STICKY_NAME}`}>
                  {windowed ? (
                    // One row height: the name takes two 20 px lines at most (40 px, so the cell's 10 px of padding and its rule stay inside
                    // ROW_PX and a name can never grow the row), and the full name is in the tip. The text is all in the DOM: a screen reader
                    // reads the whole name, and each cell's accessible name carries it too.
                    <TooltipTarget text={nameTip(row.name)} className="w-full min-w-0">
                      <span className="line-clamp-2 min-w-0 leading-5 [overflow-wrap:anywhere]">
                        <TitleSubtitle {...row.parts} />
                      </span>
                    </TooltipTarget>
                  ) : (
                    <TitleSubtitle {...row.parts} />
                  )}
                </TableCell>
                <TableCell numeric align="center" className={FIGURE_HEAD}>
                  <RecordedCell figure={row.recorded} />
                </TableCell>
                <TableCell numeric align="center" className={FIGURE_HEAD}>
                  {row.tooLong ? (
                    // The figure semibold in the caution colour, so it is not told by colour alone (an icon beside it does not fit the column), the sentence in its tip and to a screen reader (#3788).
                    <TooltipTarget text={row.tooLong}>
                      <span className="font-semibold whitespace-nowrap text-[var(--warn-text)]">
                        <SpokenFigure text={row.estimate} />
                        <span className="sr-only">. {row.tooLong}</span>
                      </span>
                    </TooltipTarget>
                  ) : (
                    <SpokenFigure text={row.estimate} />
                  )}
                </TableCell>
                {STAGE_COLUMNS.map((column) => {
                  const chip = recommendation && row.current === column && column !== 'prep';
                  const verdict = recommendation && row.current === column && column === 'prep' ? readinessSentence(recommendation) : undefined;
                  return (
                    <TableCell key={column} className={STAGE_CELL}>
                      {chip ? (
                        // The verdict chip sits inside the cell for the stage the chapter is in, at its right end, so it never covers a row
                        // rule or the next column (XPR2-12, XPR1-34).
                        <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
                          <StageCell row={row} cell={row.cells[column]} onGo={onGo} beside />
                          <ReadinessChip recommendation={recommendation} onOpen={() => openReadiness({ chapterId: row.id, notify, onStatus, offerCheck })} />
                        </span>
                      ) : (
                        <StageCell row={row} cell={row.cells[column]} onGo={onGo} verdict={verdict} />
                      )}
                    </TableCell>
                  );
                })}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
