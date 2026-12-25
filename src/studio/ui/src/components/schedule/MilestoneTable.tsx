import { useId, useState } from 'react';
import type { ProductionMilestone } from '../../api/contracts/production';
import { DateField } from '../primitives/DateField';
import { Icon } from '../primitives/Icon';
import { IconButton } from '../primitives/IconButton';
import { statusTone, type StatusId } from '../../kinds/statusTone';
import { StatusBadge } from '../primitives/StatusBadge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../primitives/Table';
import { TooltipTarget } from '../primitives/Tooltip';
import { fmtIso, isIsoDate } from './dates';
import { chaptersOf, measOf, measureText } from './measures';
import { milestoneStatus, type MilestoneStatus, type ScheduleChapter } from './progress';
import { useRowRemoval } from '../../hooks/useRowRemoval';

const STATUS_ID: Record<MilestoneStatus['kind'], StatusId> = { done: 'done', ok: 'on_track', risk: 'at_risk', late: 'late', none: 'no_estimate' };

/** A status as a small cell: the value is short ("3 d late", "est." and a date, a check, a dash) and the sentence is its name and its tooltip. */
function StatusCell({ status, finalRow = false }: { status: MilestoneStatus; finalRow?: boolean }) {
  return (
    <TooltipTarget text={status.sentence}>
      <span role="img" aria-label={status.sentence} data-status={status.kind} data-final-status={finalRow ? '' : undefined}>
        <StatusBadge shape="cell" tone={statusTone(STATUS_ID[status.kind])} label={status.short} />
      </span>
    </TooltipTarget>
  );
}

/** The Final delivery status while the book has no due date: a pace cannot be judged, and the cell says so instead of staying blank. */
const NO_DUE: MilestoneStatus = { kind: 'none', sentence: 'No due date yet. Set one to see if you are on pace.', short: 'No date' };

export type MilestoneTableProps = {
  milestones: readonly ProductionMilestone[];
  chapters: readonly ScheduleChapter[];
  today: Date;
  /** Words per finished hour of the schedule's basis (`useEffectiveWph`); the standard when absent. */
  wph?: number;
  /** The pickups still open: the whole book's estimate counts them, as the verdict does. */
  openPickups?: number;
  /** The book's due date, "YYYY-MM-DD", or null while none is set. */
  due: string | null;
  onToggleDone: (index: number) => void;
  onEdit: (index: number, focus?: 'note') => void;
  onRemove: (index: number) => void;
  /** Called with the text the narrator committed (Enter or leaving the field); an empty one clears the due date. */
  onDueChange: (date: string) => void | Promise<unknown>;
};

/**
 * The milestones, read-only (the mock's Schedule table): each row says what it measures as its value, has a status cell, a done toggle that
 * carries its state, and a note, edit and remove button. Rows run by date; a row is named by its place in the stored list, which is what
 * the host saves. The last row is the book's own due date. Nothing in a milestone row is an input: the dialog edits.
 */
export function MilestoneTable({ milestones, chapters, today, wph, openPickups, due, onToggleDone, onEdit, onRemove, onDueChange }: MilestoneTableProps) {
  const rows = milestones
    .map((m, index) => ({ m, index }))
    .sort((a, b) => (a.m.dueDate < b.m.dueDate ? -1 : a.m.dueDate > b.m.dueDate ? 1 : a.index - b.index));
  const final = due ? milestoneStatus({ dueDate: due, measure: 'all' }, chapters, today, wph, openPickups) : null;
  const removal = useRowRemoval();
  return (
    /* The table keeps its width and scrolls inside its own card, with the edge shadow that says there is more, where the card is at least 34.5 rem wide.
       In a narrower card (a phone) each row stacks instead (#1941): the name and status on one line, the due date and the buttons under them, so nothing
       is reachable only by a sideways scroll that gives no cue. The box is the container the narrow rows ask about. */
    <div className={`scroll-x-edges @container overflow-x-auto ${MEASURES_WIDTH}`} tabIndex={0} role="group" aria-label="Milestones scroll area">
      <Table label="Milestones" flush columns={COLUMNS} className={`min-w-[40rem] lg:min-w-[50rem] ${NARROW_TABLE}`}>
        <TableHead>
          <TableRow>
            <TableHeader>Milestone</TableHeader>
            <TableHeader className={NARROW_HIDDEN}>Measures</TableHeader>
            <TableHeader>Due</TableHeader>
            <TableHeader>Status</TableHeader>
            <TableHeader hiddenLabel="Actions" />
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map(({ m, index }) => (
            <TableRow key={index}>
              <TableCell>
                <NameBlock name={m.name} measure={measureText(m.measure)} note={firstNNote(m.measure)} data={{ 'data-name': String(index) }} />
              </TableCell>
              <TableCell className={NARROW_HIDDEN}>
                {firstNNote(m.measure) ? (
                  <TooltipTarget text={firstNNote(m.measure)!}>
                    <span data-measure={index}>{measureText(m.measure)}</span>
                  </TooltipTarget>
                ) : (
                  <span data-measure={index}>{measureText(m.measure)}</span>
                )}
              </TableCell>
              <TableCell numeric align="left">
                {fmtIso(m.dueDate, today)}
              </TableCell>
              <TableCell>
                <StatusCell status={milestoneStatus(m, chapters, today, wph, openPickups)} />
              </TableCell>
              <TableCell align="right">
                {/* The done toggle leads the row's buttons, 8 px apart, so the Milestone column starts at the card title for every row, the Final one too. */}
                <span className="inline-flex gap-2">
                  <IconButton label={`Mark ${m.name} complete`} aria-pressed={Boolean(m.done)} data-done={index} onClick={() => onToggleDone(index)}>
                    <Icon name={m.done ? 'markedDone' : 'markDone'} />
                  </IconButton>
                  <TooltipTarget text={m.note ?? 'Add a note'}>
                    <IconButton
                      label={m.note ? `Edit the note on ${m.name}` : `Add a note to ${m.name}`}
                      data-note={index}
                      onClick={() => onEdit(index, 'note')}
                    >
                      <Icon name="addNote" />
                    </IconButton>
                  </TooltipTarget>
                  <IconButton action="edit" label={`Edit ${m.name}`} data-edit={index} onClick={() => onEdit(index)} />
                  <IconButton
                    // A new button whenever the list changes, so the click before is seen to have left (the rows are keyed by their place, and two can be alike).
                    key={`${index}/${milestones.length}`}
                    action="remove"
                    variant="danger"
                    label={`Remove ${m.name}`}
                    data-remove={index}
                    data-row-remove
                    onClick={(event) => removal.remove(event, () => onRemove(index))}
                  />
                </span>
              </TableCell>
            </TableRow>
          ))}
          {rows.length === 0 && (
            // A card holding only the Final row says the rest is "none yet" and how to add one (XSH-17).
            <TableRow>
              <TableCell colSpan={COLUMNS.length} className="text-[var(--text-muted)]">
                <span data-milestones-empty>No other milestones yet. Add one with +.</span>
              </TableCell>
            </TableRow>
          )}
          <TableRow>
            <TableCell>
              <NameBlock name="Final delivery" measure={WHOLE_BOOK} />
            </TableCell>
            <TableCell className={NARROW_HIDDEN}>
              <span data-measure-final>{WHOLE_BOOK}</span>
            </TableCell>
            <TableCell>
              <DueField value={due ?? ''} onCommit={onDueChange} />
            </TableCell>
            <TableCell>
              <StatusCell status={final ?? NO_DUE} finalRow />
            </TableCell>
            <TableCell />
          </TableRow>
        </TableBody>
      </Table>
    </div>
  );
}

const WHOLE_BOOK = 'Whole book';

// Below 34.5 rem of card a row is a two-column grid: the name and the status on the first line, the due date and the buttons on the second.
// The headings go (a screen reader keeps them); each value keeps its cell. The Measures cell (second) stays for a screen reader and draws nothing.
// Every rule sits on the table, not on each row and cell, so five hundred rows stay as cheap to draw as before.
const NARROW_TABLE = [
  '@max-[34.5rem]:block @max-[34.5rem]:min-w-0! @max-[34.5rem]:[&>colgroup]:hidden @max-[34.5rem]:[&>thead]:sr-only @max-[34.5rem]:[&>tbody]:block',
  '@max-[34.5rem]:[&_tbody_tr]:grid! @max-[34.5rem]:[&_tbody_tr]:grid-cols-[minmax(0,1fr)_auto] @max-[34.5rem]:[&_tbody_tr]:items-center @max-[34.5rem]:[&_tbody_tr]:gap-x-3 @max-[34.5rem]:[&_tbody_tr]:gap-y-1',
  '@max-[34.5rem]:[&_tbody_tr]:border-b @max-[34.5rem]:[&_tbody_tr]:border-[var(--border)] @max-[34.5rem]:[&_tbody_tr]:px-4 @max-[34.5rem]:[&_tbody_tr]:py-2 @max-[34.5rem]:[&_tbody_tr:last-child]:border-b-0',
  '@max-[34.5rem]:[&_td]:h-auto! @max-[34.5rem]:[&_td]:border-b-0 @max-[34.5rem]:[&_td]:px-0! @max-[34.5rem]:[&_td]:py-0!',
  '@max-[34.5rem]:[&_td:nth-child(1)]:col-start-1 @max-[34.5rem]:[&_td:nth-child(1)]:row-start-1',
  '@max-[34.5rem]:[&_td:nth-child(2)]:sr-only',
  '@max-[34.5rem]:[&_td:nth-child(3)]:col-start-1 @max-[34.5rem]:[&_td:nth-child(3)]:row-start-2',
  '@max-[34.5rem]:[&_td:nth-child(4)]:col-start-2 @max-[34.5rem]:[&_td:nth-child(4)]:row-start-1 @max-[34.5rem]:[&_td:nth-child(4)]:justify-self-end',
  '@max-[34.5rem]:[&_td:nth-child(5)]:col-start-2 @max-[34.5rem]:[&_td:nth-child(5)]:row-start-2 @max-[34.5rem]:[&_td:nth-child(5)]:justify-self-end',
].join(' ');

// Fixed columns (alignment audit XSH-3): only Milestone takes what is left, so Due and Status stand at the same x in every state
// whatever the milestones are called. Due is the mock's 152 px; Actions holds four 36 px buttons 8 px apart.
// Below 1024 px Measures folds to nothing and its words move under the name (R4SM-13), so Due and Status stay on screen.
/** What a "First N chapters" milestone counts, as its measure's tooltip (its own N); undefined for any other measure. */
const firstNNote = (stored: string | undefined): string | undefined =>
  measOf(stored) === 'chN' ? `Counts the opening credits first, then the first ${chaptersOf(stored)} numbered chapters with words` : undefined;

/** The Status column's width in rem: the longest cell text an estimate can make ("est. 36,500 d after due": estimates stop at 36,500 days, in 12 px mono, 7.2 px a character, with the chip's 4 px each side, inside the cell's 10 px each side) fits whole, so the cell never clips it. */
export const STATUS_COLUMN_REM = 12.5;
const COLUMNS = ['auto', 'var(--ms-measures)', '9.5rem', `${STATUS_COLUMN_REM}rem`, '12rem'] as const;
const MEASURES_WIDTH = '[--ms-measures:0px] lg:[--ms-measures:9rem]';
// A folded column keeps its cells for a screen reader (the copy under the name is hidden from it) but draws nothing.
const NARROW_HIDDEN = 'max-lg:overflow-hidden max-lg:p-0 max-lg:whitespace-nowrap max-lg:text-transparent';

/**
 * A milestone's name, at most two lines with the whole name on hover and in the dialog (R3SH-7: a 200-character word made one row five
 * lines tall), and under it, below 1024 px only, what it measures in the same size.
 */
function NameBlock({ name, measure, note, data }: { name: string; measure: string; note?: string; data?: Record<`data-${string}`, string> }) {
  return (
    <>
      <TooltipTarget text={name} className="max-w-full">
        <b {...data} dir="auto" className="line-clamp-2 [overflow-wrap:anywhere]">
          {name}
        </b>
      </TooltipTarget>
      {/* Below 1024 px the Measures column is folded and this copy is the visible measure: it carries the same tooltip. */}
      {note ? (
        <TooltipTarget text={note}>
          <span aria-hidden="true" data-measure-note className="block text-[var(--text-muted)] lg:hidden">
            {measure}
          </span>
        </TooltipTarget>
      ) : (
        <span aria-hidden="true" className="block text-[var(--text-muted)] lg:hidden">
          {measure}
        </span>
      )}
    </>
  );
}

/**
 * The due date, a native date field. A whole, real date is committed as soon as it is written or picked. A part-written one waits and leaving the field drops it;
 * Enter on an emptied field clears the due date, so deleting one part of the date on the way to another never does.
 */
function DueField({ value, onCommit }: { value: string; onCommit: (date: string) => void | Promise<unknown> }) {
  const [draft, setDraft] = useState<string | null>(null);
  // A date that was written whole but refused (past the last year, or the host said no) stays in the box, marked invalid, until the next edit; leaving it again puts the saved date back.
  const [refused, setRefused] = useState<string | null>(null);
  const refusedId = useId();
  return (
    <>
      <DateField
        label="Delivery due"
        // The cell's own width (the mock's 152 px less its 10 px padding each side). It reads as the column's text (R3SH-1, XSH-11): no frame or fill until
        // the pointer or focus is on it, the date in the column's 13 px mono, and its text pulled left onto the other rows' dates.
        className="-ml-2 w-[8.25rem] border-transparent! bg-transparent! px-2! text-[0.8125rem]! hover:border-[var(--line-strong)]! focus:border-[var(--line-strong)]! aria-[invalid=true]:border-[var(--danger)]!"
        value={draft ?? value}
        onChange={(text) => {
          setDraft(text);
          setRefused(null);
          if (isIsoDate(text) && text !== value) void Promise.resolve(onCommit(text)).then((saved) => saved === false && setRefused(text));
        }}
        aria-invalid={refused !== null ? true : undefined}
        aria-describedby={refused !== null ? refusedId : undefined}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && draft === '' && value !== '') void onCommit('');
        }}
        onBlur={() => {
          setDraft(null);
          setRefused(null);
        }}
      />
      {refused !== null && (
        <span id={refusedId} className="sr-only">
          This date was not saved.
        </span>
      )}
    </>
  );
}
