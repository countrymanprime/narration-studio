import { useUserKeymap } from '../../../input/useUserKeymap';
import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { ShowInDawButton } from '../../engine/ShowInDaw';
import type { PickupItem } from '../../../api/contracts/pickups';
import { useOverlay } from '../../../overlay/OverlayProvider';
import type { OverlayService } from '../../../overlay/overlayService';
import { Button } from '../../primitives/Button';
import { Checkbox } from '../../primitives/Checkbox';
import { ChapterStepper } from '../../primitives/ChapterStepper';
import { LoadingRegion, Skeleton } from '../../primitives/Skeleton';
import { Heading } from '../../primitives/Heading';
import { CheckRecordingsButton } from '../../recordingcheck/CheckRecordingsButton';
import { IconButton } from '../../primitives/IconButton';
import { ECHO_WINDOW_MS, pressAgeMs } from '../../primitives/echoGuard';
import { PANEL_FRAME_CLASS, PANEL_HEADER_CLASS } from '../../primitives/panelStyles';
import { Popover } from '../../primitives/Popover';
import { KindChip } from '../../primitives/KindChip';
import { StatusBadge } from '../../primitives/StatusBadge';
import { statusLabel, statusTone } from '../../../kinds/statusTone';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableSpacer } from '../../primitives/Table';
import { useRowWindow, type RowSizes, scrollerOf } from '../../../hooks/rowWindow';
import { AddPickup, useAddPickup } from './AddPickup';
import { lineText, pickupTime, groupByChapter, inScope, sourceLabel, sourceTitle, pickupKind, typeLabel, ALL_SCOPE, type ChapterRef } from './pickupRows';
import { reasonSentence } from '../../../api/errorMessage';
import { TooltipTarget } from '../../primitives/Tooltip';
import { lineInSight, usePlace, useStuckHeights } from './useStuckHead';
import { formatCount } from '../../../plural';
import { isolatedIfRtl } from '../../../visibleText';
import { ScriptLine } from './ScriptLine';
import { FINE_LABEL, fineUnavailable, NO_NOTE, PICKUP_ROW, usePickupsContextMenu } from './usePickupsContextMenu';
import { ARRIVE_CLASSES } from '../../primitives/changeHighlight';
import { clamp } from '../../../clamp';

/** What a removal gives back to undo it: the page's journal entry. */
export type RemoveUndo = () => Promise<{ ok: true } | { ok: false; refusal: { reason: string } }>;

/** Where the host's list stands: being read, read (with the reason a later read failed, if one did) or not readable at all. */
export type PickupsRead = { kind: 'loading' } | { kind: 'ready'; readAt: number; trouble?: string } | { kind: 'failed'; message: string };

/** Why Play is off when the page lends no player. */
const PLAY_OFF = 'Playing the original around a line is not available here. Open the line in the Booth to hear and re-record it.';
/** A pickup row is 57 px tall (mock `Pickups.tsx`); its icon buttons are 36 px. */
const ROW_HEIGHT = '[&>td]:h-[57px]';
/**
 * Fixed columns, so a Recorded line, a left-out line or a chapter switch never moves them (alignment audit XPK-3): include, Time, Type,
 * the line (the rest), Status (the pill and "Not in the DAW yet" under it) and the four actions with Remove set apart.
 */
const COLUMNS = ['2.25rem', '4.75rem', '7rem', 'auto', '7.25rem', '12rem'] as const;
/**
 * Every cell starts at the row's top, 10 px in, and each one-line cell is a 36 px box (the icon buttons' height) centring what it holds,
 * so the checkbox, time, chip, source, status and buttons sit on the line's first text line in a tall row as in a short one (XPK-1).
 */
const CELL_TOP = 'py-2.5!';
const LINE_BOX = 'flex min-h-9 items-center';
/** The line's own text: 24 px lines, 16 px down, so its first line's centre is the 36 px boxes' centre (and the time's, a 36 px line). */
const LINE_TEXT = 'pt-4! pb-2.5! leading-6';
/**
 * Below 46 rem of card (the tablet width and the 390 reflow) a row is a block instead of a table row (XPK-5): the checkbox, time, chip,
 * source and status on one line with the actions at its right, and the line under them at full width; under 30 rem the actions take a
 * line of their own. The headings go; each value keeps its cell. The body is the grid and each row a subgrid of it, so a column is as
 * wide as its widest cell down the list and a short chip ("Noise") does not pull its row's source left of the others (alignment audit A3).
 */
const NARROW_TABLE =
  '@max-[46rem]:block @max-[46rem]:[&>colgroup]:hidden @max-[46rem]:[&>thead]:sr-only @max-[46rem]:[&>tbody]:grid @max-[46rem]:[&>tbody]:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] @max-[46rem]:[&>tbody]:gap-x-3 @max-[30rem]:[&>tbody]:grid-cols-[auto_auto_minmax(0,1fr)_auto] @max-[46rem]:[&_td]:h-auto! @max-[46rem]:[&_td]:border-b-0';
const NARROW_ROW =
  '@max-[46rem]:grid! @max-[46rem]:col-span-full @max-[46rem]:grid-cols-subgrid @max-[46rem]:border-b @max-[46rem]:border-[var(--border)] @max-[46rem]:px-4 @max-[46rem]:py-2 @max-[46rem]:last:border-b-0 @max-[46rem]:[&>td]:px-0! @max-[46rem]:[&>td]:py-0!';
/** The line's cell in a narrow row: the second line, from the time's column to the end. */
const NARROW_LINE = '@max-[46rem]:col-[2/-1] @max-[46rem]:row-start-2 @max-[46rem]:pt-0! @max-[46rem]:pb-1.5!';
/** The actions' cell under 30 rem: a third line, at the right. */
const NARROW_ACTIONS = '@max-[30rem]:col-[1/-1] @max-[30rem]:row-start-3 @max-[30rem]:pb-1!';
/** A row that spans the table (a chapter's band, Show where) is one block in a narrow table. */
const NARROW_SPAN_ROW = '@max-[46rem]:col-span-full @max-[46rem]:block @max-[46rem]:[&>td]:block @max-[46rem]:[&>td]:border-b @max-[46rem]:[&>td]:px-4!';

/** The page's player for the original recording around a line: the line playing now, play or stop, and why a line cannot be heard. */
export type OriginalPlayer = {
  playingId: string | null;
  /** The line whose play the DAW has not answered yet: its button is busy. */
  pendingId?: string | null;
  play: (pickup: PickupItem) => void;
  unavailable: (pickup: PickupItem) => string | undefined;
};
/** Why a recorded line says it is not in the DAW yet. */
const WAITING = 'The line is recorded here. The DAW did not take the change yet; it is written to the pickup marker the next time the DAW answers.';
/** A control inside a row keeps Space and Enter; a press on it is not a press on the line. */
const OWN_KEYS = 'button, a, input, textarea, select, [role="checkbox"]';

/** Where a navigation key goes from a line: so many lines on, past either end, or a page. Null for another key. */
function lineStep(event: KeyboardEvent): number | 'page-up' | 'page-down' | null {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case 'ArrowUp':
      return -1;
    case 'ArrowDown':
      return 1;
    case 'PageUp':
      return 'page-up';
    case 'PageDown':
      return 'page-down';
    case 'Home':
      return -Infinity;
    case 'End':
      return Infinity;
    default:
      return null;
  }
}

/** Whether the whole of `row` is within the scroll area it is read in. */
function whollyInSight(row: Element): boolean {
  const area = scrollerOf(row);
  const { top, bottom } = 'getBoundingClientRect' in area ? area.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const at = row.getBoundingClientRect();
  return at.top >= top + (parseFloat(getComputedStyle(row).scrollMarginTop) || 0) - 1 && at.bottom <= bottom + 1;
}

/**
 * The line a page key goes to: the first after (or before) `from` that is not wholly in sight, so no line is passed over unread (#4386). Past the
 * ends, the last or first line. A line that is not drawn is out of sight.
 */
function pageTo(order: readonly string[], from: number, by: 1 | -1, rowOf: (id: string) => Element | null | undefined): number {
  for (let at = from + by; at >= 0 && at < order.length; at += by) {
    const row = rowOf(order[at]!);
    if (!row || !whollyInSight(row)) return at;
  }
  return by > 0 ? order.length - 1 : 0;
}

/** Where a line that is moved to is put: the least scroll that shows it, or, after a page key, the top of the list's space or as low as it goes. */
type Place = 'nearest' | 'top' | 'low';

/**
 * Brings the line's Show where, the row under it, into view too; when both do not fit, the line's top wins. Its text is read after it is drawn and it
 * grows then, so this follows it until the narrator leaves the line or scrolls. Returns the way to stop.
 */
function showWithWhere(row: HTMLElement): (() => void) | undefined {
  const under = row.nextElementSibling;
  if (!under?.matches('[data-window-key^="where:"]')) return undefined;
  const show = () => {
    under.scrollIntoView?.({ block: 'nearest' });
    row.scrollIntoView?.({ block: 'nearest' });
  };
  show();
  if (typeof ResizeObserver === 'undefined') return undefined;
  const watch = new ResizeObserver(() => (document.activeElement === row ? show() : stop()));
  const stop = () => {
    watch.disconnect();
    window.removeEventListener('wheel', stop, true);
    window.removeEventListener('pointerdown', stop, true);
    row.removeEventListener('focusout', stop);
  };
  window.addEventListener('wheel', stop, true);
  window.addEventListener('pointerdown', stop, true);
  row.addEventListener('focusout', stop);
  watch.observe(under);
  return stop;
}

/** The toast topic of a removal with no Undo; one within `REMOVED_RUN_MS` of the last counts with it (the toast lasts five seconds). */
const REMOVED_TOPIC = 'pickups:removed';
const REMOVED_RUN_MS = 5_000;

/**
 * One row of the table's body: a chapter's band, a pickup, or Show where under the selected pickup. A long list draws only the rows near the view
 * (`useRowWindow`; #4351: 1,700 lines took minutes to draw), so the rows are one flat list and a row's `key` is how its height is remembered.
 */
type Line =
  | { kind: 'band'; key: string; name: string; open: number }
  | { kind: 'pickup'; key: string; pickup: PickupItem }
  | { kind: 'where'; key: string; pickup: PickupItem };

/** A row's height until it has been drawn and measured: the band, the one-line pickup, and Show where with its three paragraphs. */
const ESTIMATE: Record<Line['kind'], number> = { band: 39, pickup: 71, where: 180 };

/* The title row and the headings stay at the top of the page area (past its padding, which the rows would show through) where the card has
   column headings and the window has the room for them (#4386). A row moved to stops below them (`scroll-margin`). */
const STUCK_TITLE = '[@media(min-height:30rem)]:@min-[46rem]/card:sticky top-[calc(var(--page-gutter)*-1)] z-[2] bg-[var(--surface)]';
const STUCK_HEADINGS =
  '[@media(min-height:30rem)]:@min-[46rem]/card:sticky top-[calc(var(--pickup-title,0px)-var(--page-gutter))] z-[1] bg-[var(--surface)] shadow-[0_1px_0_var(--border)]';
const STUCK_ROWS =
  '[&_tbody_:is(tr,button,a,input)]:scroll-mt-[var(--pickup-head,0px)] [&_tbody_[role=checkbox]]:scroll-mt-[var(--pickup-head,0px)] ' +
  // A chapter's first line stops a band lower (its 39 px, `ESTIMATE.band`), so the chapter's name is in sight with it.
  '[&_tbody_tr[data-window-key^=band]+tr]:scroll-mt-[calc(var(--pickup-head,0px)+39px)]';

/** Which line a row button acts on: its time and first words, as they are read (no script markup). Text with no spaces is cut by length. */
function lineOf(pickup: PickupItem): string {
  const words = lineText(pickup).trim().split(/\s+/);
  const letters = [...words.slice(0, 5).join(' ')];
  const cut = words.length > 5 || letters.length > 40;
  return `${pickupTime(pickup.time)} ${letters.slice(0, 40).join('')}${cut ? '…' : ''}`.trim();
}

/** A row button's name: what it does, then which line it does it to. Its hint stays the action alone. */
const named = (action: string, pickup: PickupItem): string => `${action}: ${lineOf(pickup)}`;

/** Why a recorded line's box is off. */
const recordedOut = (pickup: PickupItem): string => `${pickupTime(pickup.time)} is recorded, so it is not in a session. Mark it open again to include it.`;

/**
 * The row's "in the session" box. A recorded line's is off, and says why on hover, on focus and to a screen reader. The same elements either way, so
 * the box keeps the keyboard when the line is marked recorded.
 */
function IncludeBox({ pickup, onChange }: { pickup: PickupItem; onChange: (included: boolean) => void }) {
  const why = useId();
  return (
    <>
      <TooltipTarget text={pickup.done ? recordedOut(pickup) : ''}>
        <Checkbox checked={pickup.included && !pickup.done} disabled={pickup.done} aria-describedby={pickup.done ? why : undefined} onChange={onChange}>
          <span className="sr-only">Include {pickupTime(pickup.time)} in the session</span>
        </Checkbox>
      </TooltipTarget>
      {pickup.done && (
        <span id={why} className="sr-only">
          {recordedOut(pickup)}
        </span>
      )}
    </>
  );
}

/** "Line 412 of 1,700" in the headings row. Hidden from a screen reader, which would read it as part of the column's name. */
function PickupPlace({ card, order, selected }: { card: RefObject<HTMLElement | null>; order: readonly string[]; selected: string | null }) {
  const place = usePlace(card, order, selected);
  return place > 0 ? (
    <span data-pickup-place="" aria-hidden className="whitespace-nowrap">
      Line {formatCount(place)} of {formatCount(order.length)}
    </span>
  ) : null;
}

/** A line left out of the session (its box cleared) is drawn muted, so unticking it visibly changes it (R3PK-7, XPK-17). */
const leftOut = (pickup: PickupItem): boolean => !pickup.included && !pickup.done;
const LEFT_OUT_TEXT = 'text-[var(--text-muted)]';

/** Runs a handler that may refuse; a refusal is shown as a toast with the host's own words. */
async function said(overlay: OverlayService, run: () => unknown): Promise<void> {
  try {
    await run();
  } catch (error) {
    overlay.toast(reasonSentence(error), { tone: 'error' });
  }
}

/**
 * The Pickups list (mock `Pickups.tsx`): the page head with the chapter stepper, Check recordings and Add a pickup by hand, then the pickups
 * grouped by chapter. It points at the Booth and does no recording itself: there is no Punch and no Next here (DQ-6). Every change is a
 * callback; the page owns the host calls and the journal.
 */
export function PickupsTable({
  pickups,
  returnTo = null,
  reveal = null,
  read,
  onReload,
  checking = false,
  chapters,
  scope,
  currentChapterId,
  chaptersToCheck,
  onScope,
  onStep,
  onAdd,
  onSetIncluded,
  onSetDone,
  onRemove,
  original,
  onOpenInBooth,
  onOpenInScript,
  onGoToProof,
  onFine,
  where,
  dawDialog,
  chapterInSight,
}: {
  /** Every pickup the host lists. */
  pickups: readonly PickupItem[];
  /** The line to select and focus once it is listed: the one the narrator opened in the Booth and came back from. */
  returnTo?: string | null;
  /** A line the jump menu picked: selected and focused once it is drawn. */
  reveal?: { id: string; n: number } | null;
  read: PickupsRead;
  /** Reads the list again now (Retry on a failed read, Check again over a list already shown). */
  onReload: () => void;
  /** A Check again is being answered. */
  checking?: boolean;
  chapters: readonly ChapterRef[];
  /** The stepper's value: a chapter id, or `ALL_SCOPE`. */
  scope: string;
  /** The chapter a hand-added line goes to. */
  currentChapterId: string;
  /** The chapters whose recording check is not current: what Check recordings opens with. */
  chaptersToCheck: readonly string[];
  onScope: (scope: string) => void;
  onStep: (direction: -1 | 1) => void;
  /** Adds a line by hand and answers the new line's id. */
  onAdd: (chapterId: string, time: number, line: string) => Promise<string | undefined>;
  onSetIncluded: (id: string, included: boolean) => Promise<unknown>;
  onSetDone: (id: string, done: boolean) => Promise<unknown>;
  /** Removes the pickup and answers how to put it back; the list offers that as Undo. */
  onRemove: (id: string) => Promise<{ undo: RemoveUndo; entry: number } | undefined>;
  /** Plays the original recording around a line; without it the button is off. */
  original?: OriginalPlayer;
  onOpenInBooth: (pickups: PickupItem[]) => void;
  onOpenInScript: (chapterId: string) => void;
  /** Goes to the note a pickup came from, in Proof; with no id, to Proof. */
  onGoToProof: (findingId?: string) => void;
  /** Marks a line from a note fine as read (its note dismissed, so it leaves the list) and answers how to take that back. */
  onFine?: (pickup: PickupItem) => Promise<{ undo: RemoveUndo; entry: number } | undefined>;
  /** Show where for the selected line: its paragraph and the ones around it (research note A4). */
  where?: (pickup: PickupItem) => ReactNode;
  /** What the page puts at the header's right edge for the DAW: its not-connected dialog (the state itself is a toast, #4060). */
  dawDialog?: ReactNode;
  /** Set to answer the chapter of the line the narrator is on, for a step from every chapter (#4395). */
  chapterInSight?: RefObject<(() => string | undefined) | null>;
}) {
  const keymap = useUserKeymap();
  const overlay = useOverlay();
  const body = useRef<HTMLDivElement>(null);
  const region = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /* A press on the open line, or Escape, closes it: it reads as not selected, and stays the tab stop and the place the keys go on from. */
  const [closed, setClosed] = useState(false);

  /* The row the next render puts focus on: it may not be drawn yet (a long list), so it is asked for and focused once it is there. */
  const [target, setTarget] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  const list = useMemo(() => inScope(pickups, scope), [pickups, scope]);
  const tabbable = list.some((pickup) => pickup.id === selected) ? selected : (list[0]?.id ?? null);
  const lines = useMemo(
    () =>
      groupByChapter(list, chapters).flatMap((group): Line[] => [
        { kind: 'band', key: `band:${group.chapter.id}`, name: group.chapter.name, open: group.open },
        ...group.items.flatMap((pickup): Line[] => [
          { kind: 'pickup', key: `pickup:${pickup.id}`, pickup },
          ...(pickup.id === selected && !closed ? [{ kind: 'where' as const, key: `where:${pickup.id}`, pickup }] : []),
        ]),
      ]),
    [list, chapters, selected, closed],
  );
  const sizes = useMemo<RowSizes>(
    () => ({
      keyOf: (index) => lines[index]!.key,
      estimate: (index) => ESTIMATE[lines[index]!.kind],
      // Tab leaves a kept row for the next or previous pickup, which may be past a chapter's band (nothing there takes focus).
      with: (index) => {
        let from = index - 1;
        while (from >= 0 && lines[from]!.kind !== 'pickup') from -= 1;
        let to = index + 1;
        while (to < lines.length && lines[to]!.kind !== 'pickup') to += 1;
        return { start: from < 0 ? index : from, end: Math.min(lines.length, to + 1) };
      },
    }),
    [lines],
  );
  /* The pickups' ids in the order they are drawn, which is what Up, Down and a removal move along (not the rows that happen to be drawn). */
  const order = useMemo(() => lines.flatMap((line) => (line.kind === 'pickup' ? [line.pickup.id] : [])), [lines]);
  const latestOrder = useRef(order);
  latestOrder.current = order;
  useStuckHeights(region);
  // Kept drawn wherever the view is: the row being moved to, else the row with focus or with the focused control (a pickup's, or its Show where),
  // else the list's tab stop.
  const kept = [target && `pickup:${target}`, focused, tabbable && `pickup:${tabbable}`].reduce<number>(
    (found, key) => (found >= 0 || !key ? found : lines.findIndex((line) => line.key === key)),
    -1,
  );
  const { ref: rows, windowed, tracking, ranges, offsetOf } = useRowWindow(lines.length, kept, sizes);
  const drawn = ranges.map(({ start, end }) => `${start}-${end}`).join();
  const rowOf = (id: string) => body.current?.querySelector<HTMLTableRowElement>(`tr[${PICKUP_ROW}="${CSS.escape(id)}"]`);
  useLayoutEffect(() => {
    // A line this view does not list is not waited for: a later change of chapter must not pull focus back to it.
    if (target && !order.includes(target)) setTarget(null);
    const row = target ? rowOf(target) : null;
    if (!row) return;
    row.focus();
    followed.current?.();
    if (landing.current === 'top') row.scrollIntoView?.({ block: 'start' });
    else if (landing.current === 'low') (row.nextElementSibling ?? row).scrollIntoView?.({ block: 'end' });
    followed.current = showUnder.current ? showWithWhere(row) : undefined;
    setTarget(null);
  }, [target, drawn, lines, order]);
  /* Another chapter's list: the selected line is brought into view if the list holds it, without taking the keyboard from the chapter's control; if
     not, nothing is selected and the list starts at its top. */
  // Null until the list has been read: the chapter it first opens on (the one left for the Booth) is no change.
  const shownScope = useRef<string | null>(null);
  // Read before the other chapter's rows are drawn: whether the keyboard is on a line that may be about to go (Alt+Down from a line).
  const keyboardOnLine = useRef(false);
  if (shownScope.current !== scope) keyboardOnLine.current = Boolean(body.current?.querySelector('tbody')?.contains(document.activeElement));
  useLayoutEffect(() => {
    if (read.kind !== 'ready') return;
    const before = shownScope.current;
    shownScope.current = scope;
    if (before === null || before === scope) return;
    // Its line has gone with the chapter: the keyboard goes to the new chapter's first line, or to the list's region when it has none (#4395).
    if (keyboardOnLine.current && !region.current?.contains(document.activeElement)) {
      if (order.length) return goTo(order[0]!);
      region.current?.focus();
    }
    if (selected && order.includes(selected)) {
      const row = rowOf(selected);
      if (row) showWithWhere(row)?.();
      row?.scrollIntoView?.({ block: 'nearest' });
    } else {
      setSelected(null);
      setClosed(false);
      // Only up to the list's top: a list already in view from its top is left where it is, with what stands above it.
      const top = region.current;
      const area = top && scrollerOf(top);
      if (top && area && top.getBoundingClientRect().top < ('getBoundingClientRect' in area ? area.getBoundingClientRect().top : 0))
        top.scrollIntoView?.({ block: 'start' });
    }
  }, [scope, order, selected, read.kind]);
  /* Stops following the Show where of the line last moved to. */
  const followed = useRef<() => void>(undefined);
  useEffect(() => () => followed.current?.(), []);
  /* Whether the line being moved to shows what opens under it: not after a removal, which must not move the next Remove from under the pointer. */
  const showUnder = useRef(true);
  const landing = useRef<Place>('nearest');
  const goTo = (id: string, show = true, at: Place = 'nearest') => {
    showUnder.current = show;
    landing.current = at;
    setSelected(id);
    setClosed(false);
    setTarget(id);
  };

  /* Back from the Booth: select the line the narrator left from and put focus on it, once, when it first appears. */
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !returnTo || !pickups.some((pickup) => pickup.id === returnTo)) return;
    restored.current = true;
    goTo(returnTo);
  }, [returnTo, pickups]);

  useEffect(() => {
    if (!reveal) return;
    // Two frames later, as the Production board does: the jump menu hands focus back as it closes, and the row is focused after that. The pick can
    // change the chapter showing, so the row is focused by whichever render draws it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => goTo(reveal.id));
    });
    return () => cancelAnimationFrame(frame);
  }, [reveal]);

  // A pickup is added to a chapter with text to re-read, so the credits are never the target.
  const addTo = chapters.find((chapter) => chapter.id === currentChapterId && !chapter.credits) ?? chapters.find((chapter) => !chapter.credits) ?? chapters[0];
  /* The line just added: said at once, since it may land out of sight, and selected as the form closes (#4395). */
  const added = useRef<string | undefined>(undefined);
  /* Read when the answer comes: a form closed meanwhile means the narrator has moved on, and the keyboard stays where they are. */
  const formOpen = useRef(adding);
  formOpen.current = adding;
  const addForm = useAddPickup({
    chapterId: addTo?.id ?? '',
    chapters: chapters.filter((chapter) => !chapter.credits),
    onAdd: async (chapterId, time, line) => {
      added.current = await onAdd(chapterId, time, line);
      overlay.toast(`Added to ${isolatedIfRtl(chapters.find((chapter) => chapter.id === chapterId)?.name ?? 'the list')}.`);
    },
    onDone: () => {
      const id = formOpen.current ? added.current : undefined;
      closeAdd();
      // Two frames later, as for a jump-menu pick: the closing form hands the keyboard back first. A line this view does not list leaves the selection be.
      if (id) requestAnimationFrame(() => requestAnimationFrame(() => latestOrder.current.includes(id) && goTo(id)));
    },
    open: adding,
    onAsk: () => closeAdd(),
    onRefused: () => setAdding(true),
  });
  const closeAdd = () => {
    setAdding(false);
    addForm.closed();
  };

  const removedRun = useRef<{ count: number; at: number } | null>(null);
  /* A press on a line whose last change has not been answered is ignored: a second Remove would be refused ("not in the list") and a second Mark recorded would flip the first back. */
  const inFlight = useRef(new Set<string>());
  const once = (id: string, run: () => Promise<void>): Promise<void> => {
    if (inFlight.current.has(id)) return Promise.resolve();
    inFlight.current.add(id);
    return run().finally(() => inFlight.current.delete(id));
  };
  const setIncluded = (id: string, included: boolean) => once(id, () => said(overlay, () => onSetIncluded(id, included)));
  /* Marking a line changes only its row (and clears its session tick), so the change is said as well. */
  const setDone = (id: string, done: boolean) =>
    once(id, async () => {
      const pickup = pickups.find((p) => p.id === id);
      let changed = false;
      await said(overlay, async () => {
        await onSetDone(id, done);
        changed = true;
      });
      if (changed && pickup)
        overlay.announce(done ? `${pickupTime(pickup.time)} marked recorded. It leaves the session.` : `${pickupTime(pickup.time)} is open again.`);
    });
  /* A double click on Remove is one removal: its second click (`detail` 2) lands on the line that moved up into the first one's place, so
     it is ignored, and so is any removal while another is being answered. */
  const removing = useRef(false);
  const remove = (pickup: PickupItem, event?: { detail: number }) => {
    if (removing.current || (event?.detail ?? 0) > 1) return;
    removing.current = true;
    void removeOne(pickup).finally(() => {
      removing.current = false;
    });
  };
  const removeOne = (pickup: PickupItem) =>
    once(pickup.id, async () => {
      let undo: { undo: RemoveUndo; entry: number } | undefined;
      let removed = false;
      /* Focus goes to the line that takes this one's place as the page draws it (grouped by chapter, not in the host's order), so a keyboard user keeps their place instead of starting again from the top. */
      const drawn = latestOrder.current;
      const at = drawn.indexOf(pickup.id);
      const nextId = drawn[at + 1] ?? drawn[at - 1] ?? null;
      await said(overlay, async () => {
        undo = await onRemove(pickup.id);
        removed = true;
      });
      if (!removed) return;
      if (undo) overlay.toastUndo(`Removed ${pickupTime(pickup.time)} from pickups.`, undo.undo, { entry: undo.entry });
      else {
        /* Removals in a row are one message that counts them, so the no-Undo sentence is said once, not on a stack of toasts (R3PK-2, XPK-11). */
        const now = Date.now();
        const run = removedRun.current && now - removedRun.current.at < REMOVED_RUN_MS ? removedRun.current.count + 1 : 1;
        removedRun.current = { count: run, at: now };
        overlay.toast(
          run === 1
            ? `Removed ${pickupTime(pickup.time)} from pickups. A line from a check or a note stays off the list, so there is no Undo.`
            : `Removed ${run} lines from pickups. A line from a check or a note stays off the list, so there is no Undo.`,
          { topic: REMOVED_TOPIC },
        );
      }
      requestAnimationFrame(() => {
        if (nextId && latestOrder.current.includes(nextId)) goTo(nextId, false);
        else region.current?.focus();
      });
    });

  /* A key press on a Remove scrolled out of sight shows its line first, and takes nothing: nobody is looking at what would go, and a checked line's
     removal has no Undo (#4395). The second of a double press is not one made after seeing it, so it does nothing either. A pointer press
     (`detail` above 0) is on screen by its nature; the context menu scrolls its row into view as it opens. */
  const shown = useRef<{ id: string; at: number } | null>(null);
  const pressRemove = (pickup: PickupItem, event: MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    if (event.detail > 0) return remove(pickup, event);
    // When the key was pressed, not when a busy page got to it.
    const pressed = Date.now() - pressAgeMs();
    if (whollyInSight(button)) {
      if (shown.current?.id !== pickup.id || pressed - shown.current.at >= ECHO_WINDOW_MS) remove(pickup, event);
      return;
    }
    // The whole line, so all of it is read; then the button, which a line taller than the list would leave out.
    button.closest('tr')?.scrollIntoView?.({ block: 'nearest' });
    button.scrollIntoView?.({ block: 'nearest' });
    // From now, when the line is shown: a press made while a busy page had not yet shown it is not one made after seeing it.
    shown.current = { id: pickup.id, at: Date.now() };
    overlay.announce(`${lineOf(pickup)} is in view now. Press Remove again to take it off the list.`);
  };

  const fine = (pickup: PickupItem) =>
    once(pickup.id, async () => {
      if (!onFine || fineUnavailable(pickup)) return;
      let answer: { undo: RemoveUndo; entry: number } | undefined;
      let done = false;
      await said(overlay, async () => {
        answer = await onFine(pickup);
        done = true;
      });
      if (!done) return;
      const text = `${pickupTime(pickup.time)} is fine as read: its note on Proof is cleared and it is off the list.`;
      if (answer) overlay.toastUndo(text, answer.undo, { entry: answer.entry });
      else overlay.toast(text);
      region.current?.focus();
    });

  usePickupsContextMenu(list, {
    onSetIncluded: setIncluded,
    onSetDone: setDone,
    onRemove: (id) => {
      const pickup = list.find((p) => p.id === id);
      if (pickup) remove(pickup);
    },
    onPlayOriginal: original?.play,
    playOriginalUnavailable: original?.unavailable,
    onOpenInBooth,
    onOpenInScript,
    onGoToNote: (pickup) => onGoToProof(pickup.findingId),
    ...(onFine ? { onFine: fine } : {}),
  });

  const moveBy = (pickup: PickupItem, step: number | 'page-up' | 'page-down') => {
    const from = order.indexOf(pickup.id);
    if (step === 'page-down') goTo(order[pageTo(order, from, 1, rowOf)]!, true, 'top');
    else if (step === 'page-up') goTo(order[pageTo(order, from, -1, rowOf)]!, true, 'low');
    else goTo(order[clamp(from + step, 0, order.length - 1)]!);
  };

  /* Up, Down, Home, End and the Page keys move between lines, the selection with them; Space includes or leaves out; Enter opens the line in the Booth.
     The line keys work from a row's buttons and box too, which have no use for them: from there they scrolled the page (#4395). */
  const rowKey = (event: KeyboardEvent<HTMLTableRowElement>, pickup: PickupItem) => {
    // Any key on the line ends the following of the last move's Show where: a move below starts its own.
    followed.current?.();
    if (event.key === 'Escape' && !event.defaultPrevented && pickup.id === selected && !closed) {
      event.preventDefault();
      setClosed(true);
      return;
    }
    // A box a button opened is drawn elsewhere, and its keys reach here through React: they are its own.
    if (!event.currentTarget.contains(event.target as Node)) return;
    const step = lineStep(event);
    if (step === null && (event.target as Element).closest(OWN_KEYS)) return;
    if (step !== null) {
      event.preventDefault();
      moveBy(pickup, step);
    } else if (event.key === ' ') {
      event.preventDefault();
      if (!pickup.done) {
        if (pickup.id !== selected) setClosed(false);
        setSelected(pickup.id);
        setIncluded(pickup.id, !pickup.included);
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();
      // A held Enter that removed a line lands its repeats on the next one: they open nothing.
      if (!event.repeat) onOpenInBooth([pickup]);
    }
  };

  useImperativeHandle(chapterInSight, () => () => {
    const row = region.current && lineInSight(region.current, selected);
    return list.find((pickup) => pickup.id === row?.dataset.pk)?.chapterId;
  });

  const playOffId = useId();

  return (
    /* tabIndex -1: with no line left to focus, the region itself takes focus so the narrator is not dropped to the top of the page. */
    <section ref={region} tabIndex={-1} aria-label="Pickups" className={`${PANEL_FRAME_CLASS} @container/card min-w-0 focus:outline-none`}>
      <div data-pickup-title="" className={`${PANEL_HEADER_CLASS} ${STUCK_TITLE}`}>
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <Heading title="Pickups" />
          <ChapterStepper
            chapters={[...chapters]}
            value={scope}
            allowAll
            stepKeys={[keymap['editing.chapter.prev'] ?? [], keymap['editing.chapter.next'] ?? []]}
            onChange={onScope}
            onStep={onStep}
          />
        </div>
        {/* One group at the right edge: in a narrow card it wraps under the title as a whole, at the right, not under the title's start (XPK-8). */}
        <div className="ml-auto flex items-center gap-2">
          {dawDialog}
          {/* The one Check recordings (#2833), an icon button here for want of room; its DAW gate is shared. */}
          <CheckRecordingsButton variant="icon" chapterIds={chaptersToCheck} />
          {read.kind === 'ready' ? (
            <Popover
              label="Add a pickup by hand"
              open={adding}
              onOpenChange={(open) => (open ? setAdding(true) : closeAdd())}
              trigger={<IconButton action="add" label="Add a pickup by hand" />}
            >
              {addTo ? (
                <AddPickup
                  form={addForm}
                  chapterId={addTo.id}
                  chapterName={addTo.name}
                  chapters={chapters.filter((chapter) => !chapter.credits)}
                  everyChapter={scope === ALL_SCOPE}
                  onClose={closeAdd}
                />
              ) : (
                <p className="m-0 max-w-[18rem] text-[var(--text-muted)]">
                  A pickup can be added once the list has been read. If it could not be read, use Retry.
                </p>
              )}
            </Popover>
          ) : (
            /* Off, with its reason, until the list is read: a line added now could not be shown (XPK-15). */
            <IconButton
              action="add"
              label="Add a pickup by hand"
              disabledReason={
                read.kind === 'loading' ? 'A pickup can be added once the list has been read.' : 'The list could not be read. Use Retry, then add the pickup.'
              }
            />
          )}
        </div>
      </div>
      {read.kind === 'ready' && read.trouble && (
        <div
          role="status"
          className={`flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-2)] px-4 py-2 text-[0.875rem] ${ARRIVE_CLASSES}`}
        >
          <span>
            Can’t tell if this list is current. {read.trouble} Last read at {new Date(read.readAt).toLocaleTimeString()}.
          </span>
          <Button variant="secondary" size="sm" pending={checking} onClick={onReload}>
            Check again
          </Button>
        </div>
      )}
      {read.kind === 'loading' ? (
        /* The table's own shape while it is read: a header row's height, then 71 px rows ruled like the table's, each a checkbox, a time,
           a chip and a line at the table's 16 px inset, so the list does not jump when it arrives (XPK-15). */
        <LoadingRegion label="Loading the pickups" status="Reading the pickup list…" className="flex flex-col">
          <div className="h-[var(--header-row-height)] border-b border-[var(--border)]" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex h-[71px] items-center gap-4 border-b border-[var(--border)] px-4 last:border-b-0">
              <Skeleton className="size-4 flex-none" />
              <Skeleton className="w-14 flex-none" />
              <Skeleton className="w-16 flex-none" />
              <Skeleton className="min-w-0 flex-1" />
            </div>
          ))}
        </LoadingRegion>
      ) : read.kind === 'failed' ? (
        <div role="alert" className="flex flex-col items-center gap-2 p-6 text-center">
          <h2 className="font-semibold">The pickup list could not be read</h2>
          <span className="text-[var(--text-muted)]">{read.message}</span>
          <Button pending={checking} onClick={onReload}>
            Retry
          </Button>
        </div>
      ) : list.length > 0 ? (
        /* `--panel-pad: 0`: the table's first text starts 16 px in, under the title, and its last rule gives way to the card's border (R3PK-1,
           XPK-13). The box is the container the narrow rows ask about. */
        <div
          // Its own element: the empty and failed states must not reuse it, since a long list's height is held on it for a moment (`rowWindow.ts`).
          key="table"
          ref={body}
          className="scroll-x-edges @container relative overflow-x-auto overflow-y-hidden [--panel-pad:0px] @min-[46rem]/card:overflow-clip"
          tabIndex={0}
          role="group"
          aria-label="Pickups scroll area"
        >
          <Table label="Pickups" columns={COLUMNS} rowCount={windowed ? lines.length + 1 : undefined} className={`${NARROW_TABLE} ${STUCK_ROWS}`}>
            <TableHead className={STUCK_HEADINGS}>
              <TableRow>
                <TableHeader hiddenLabel="Include in the session" />
                <TableHeader>Time</TableHeader>
                <TableHeader>Type</TableHeader>
                <TableHeader
                  custom={
                    <span className="flex items-baseline justify-between gap-3">
                      <span>Line to re-record</span>
                      <PickupPlace card={region} order={order} selected={closed ? null : selected} />
                    </span>
                  }
                />
                <TableHeader>Status</TableHeader>
                <TableHeader hiddenLabel="Actions" />
              </TableRow>
            </TableHead>
            <TableBody
              bodyRef={rows}
              onFocus={(event) => tracking && setFocused((event.target as Element).closest<HTMLElement>('tr[data-window-key]')?.dataset.windowKey ?? null)}
              onBlur={(event) => !event.currentTarget.contains(event.relatedTarget) && setFocused(null)}
            >
              {drawnRows(lines.length, ranges).map((item) => {
                if ('gap' in item) {
                  const [from, to] = item.gap;
                  // The spacers keep their elements while the rows between them are swapped: keyed by place from the end, not by row. With both replaced,
                  // the table is empty for a moment and WebKit puts the scroll back at the top.
                  return (
                    <TableSpacer
                      key={to === lines.length ? 'gap:end' : `gap:${item.ordinal}`}
                      height={offsetOf(to) - offsetOf(from)}
                      columns={COLUMNS.length}
                      className={NARROW_SPAN_ROW}
                    />
                  );
                }
                const line = lines[item.index]!;
                const rowIndex = windowed ? item.index + 2 : undefined;
                if (line.kind === 'band') return <BandRow key={line.key} windowKey={line.key} rowIndex={rowIndex} name={line.name} open={line.open} />;
                const { pickup } = line;
                if (line.kind === 'where') {
                  return (
                    <ShowWhere
                      key={line.key}
                      windowKey={line.key}
                      rowIndex={rowIndex}
                      pickup={pickup}
                      where={where}
                      canFine={Boolean(onFine)}
                      onFine={() => fine(pickup)}
                      onGoToNote={() => onGoToProof(pickup.findingId)}
                      onLineKey={(step) => moveBy(pickup, step)}
                    />
                  );
                }
                return (
                  /* native-control-ok: a pickup row keeps one row in the tab order and its own Up, Down, Space and Enter keys; TableRow makes every row a tab stop. */
                  <tr
                    key={line.key}
                    {...{ [PICKUP_ROW]: pickup.id }}
                    data-window-key={line.key}
                    aria-rowindex={rowIndex}
                    tabIndex={pickup.id === tabbable ? 0 : -1}
                    aria-current={(pickup.id === selected && !closed) || undefined}
                    onClick={(event) => {
                      if ((event.target as Element).closest(OWN_KEYS)) return;
                      // The second press closes the line; the second click of a double click is not one, nor is the end of a drag that selected text.
                      if (pickup.id !== selected) {
                        setSelected(pickup.id);
                        setClosed(false);
                      } else if (event.detail <= 1 && (window.getSelection()?.isCollapsed ?? true)) setClosed((now) => !now);
                      event.currentTarget.focus();
                    }}
                    onKeyDown={(event) => rowKey(event, pickup)}
                    data-left-out={leftOut(pickup) || undefined}
                    className={`${ROW_HEIGHT} ${NARROW_ROW} cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus)] ${pickup.id === selected && !closed ? 'bg-[var(--row-selected)]' : ''}`}
                  >
                    <TableCell valign="top" className={CELL_TOP}>
                      <span className={LINE_BOX}>
                        <IncludeBox pickup={pickup} onChange={(checked) => setIncluded(pickup.id, checked)} />
                      </span>
                    </TableCell>
                    <TableCell numeric align="left" valign="top" className={`${CELL_TOP} leading-9 ${leftOut(pickup) ? LEFT_OUT_TEXT : ''}`}>
                      {pickupTime(pickup.time)}
                    </TableCell>
                    {/* Its right padding is the chip's: "Extra words" needs the room. A long type wraps inside its chip, never past the cell. */}
                    <TableCell valign="top" className={`${CELL_TOP} pr-0.5!`}>
                      <span className={`${LINE_BOX} min-w-0 wrap-anywhere hyphens-auto`}>
                        <PickupType pickup={pickup} />
                      </span>
                      <PickupSource pickup={pickup} />
                    </TableCell>
                    <TableCell valign="top" className={`${LINE_TEXT} ${NARROW_LINE} ${leftOut(pickup) ? LEFT_OUT_TEXT : ''}`} style={{ fontSize: 16 }}>
                      <ScriptLine text={pickup.script} plain={pickup.source === 'you'} />
                    </TableCell>
                    <TableCell valign="top" className={CELL_TOP}>
                      <span className={`${LINE_BOX} flex-col items-start! justify-center`} title={pickup.done && pickup.waiting ? WAITING : undefined}>
                        <StatusBadge
                          tone={statusTone(pickup.done ? 'recorded' : 'open_pickup')}
                          label={statusLabel(pickup.done ? 'recorded' : 'open_pickup')}
                        />
                        {pickup.done && pickup.waiting && (
                          <span className="mt-1 block max-w-16 text-[0.75rem] leading-tight text-[var(--text-muted)]">Not in the DAW yet</span>
                        )}
                      </span>
                    </TableCell>
                    <TableCell valign="top" className={`${CELL_TOP} ${NARROW_ACTIONS}`}>
                      <div className="flex flex-nowrap items-center justify-end gap-1">
                        {/* The reason a line cannot be played is read with the button, not only shown on focus as a hint. */}
                        <IconButton
                          action={original?.playingId === pickup.id ? 'stop' : 'play'}
                          label={named(original?.playingId === pickup.id ? 'Stop the original' : 'Hear the original in context', pickup)}
                          hint={original?.playingId === pickup.id ? 'Stop the original' : 'Hear the original in context'}
                          pending={original?.pendingId === pickup.id}
                          disabledReason={original ? original.unavailable(pickup) : PLAY_OFF}
                          aria-describedby={(original ? original.unavailable(pickup) : PLAY_OFF) ? `${playOffId}-${pickup.id}` : undefined}
                          onClick={() => original?.play(pickup)}
                        />
                        {(original ? original.unavailable(pickup) : PLAY_OFF) && (
                          <span id={`${playOffId}-${pickup.id}`} className="sr-only">
                            {original ? original.unavailable(pickup) : PLAY_OFF}
                          </span>
                        )}
                        <IconButton
                          action="openInBooth"
                          label={named('Open in Booth at this line', pickup)}
                          hint="Open in Booth at this line"
                          onClick={() => onOpenInBooth([pickup])}
                        />
                        {/* The one Show in {DAW} every page mounts (#2826), over the note the line came from. */}
                        <ShowInDawButton target={{ kind: 'pickup', findingId: pickup.findingId }} when={pickupTime} line={lineOf(pickup)} />
                        <IconButton
                          action={pickup.done ? 'markedDone' : 'markDone'}
                          label={named(pickup.done ? 'Mark open again' : 'Mark recorded', pickup)}
                          hint={pickup.done ? 'Mark open again' : 'Mark recorded'}
                          onClick={() => setDone(pickup.id, !pickup.done)}
                        />
                        {/* Remove, the one action that takes a line away, is set apart from the three beside it by a rule (XPK-16). */}
                        <span aria-hidden className="mx-1 h-6 w-px flex-none bg-[var(--border)]" />
                        <IconButton
                          action="remove"
                          label={named('Remove from pickups', pickup)}
                          hint="Remove from pickups"
                          variant="danger"
                          onClick={(event) => pressRemove(pickup, event)}
                        />
                      </div>
                    </TableCell>
                  </tr>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : pickups.length > 0 && scope !== ALL_SCOPE ? (
        <div className="p-6 text-center">
          <h2 className="font-semibold">No pickups for this chapter</h2>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 p-6 text-center">
          <h2 className="font-semibold">No pickups queued</h2>
          <span className="text-[var(--text-muted)]">Mark a proof note “Needs pickup” and it appears here.</span>
          {/* A labelled button: the mock's lone arrow said nothing about where it goes (XPK-10). */}
          <Button variant="secondary" size="sm" onClick={() => onGoToProof()}>
            Go to Proof
          </Button>
        </div>
      )}
    </section>
  );
}

/**
 * Show where under the selected line (research note A4): its paragraph with the ones before and after, from the page, and the two
 * verbs a line from a note has on Pickups, Fine, not a pickup and Go to the note in Proof. A line from no note has both off, saying why.
 */
function ShowWhere({
  windowKey,
  rowIndex,
  pickup,
  where,
  canFine,
  onFine,
  onGoToNote,
  onLineKey,
}: {
  windowKey: string;
  rowIndex?: number;
  pickup: PickupItem;
  where?: (pickup: PickupItem) => ReactNode;
  canFine: boolean;
  onFine: () => void;
  onGoToNote: () => void;
  /** A line key pressed on one of its buttons: they move as from the line above, and no longer scroll the page (#4395). */
  onLineKey: (step: number | 'page-up' | 'page-down') => void;
}) {
  const noNote = !pickup.findingId;
  return (
    <TableRow data={{ 'data-show-where': pickup.id, 'data-window-key': windowKey }} rowIndex={rowIndex} className={NARROW_SPAN_ROW}>
      <TableCell colSpan={COLUMNS.length} className="bg-[var(--surface-2)]">
        <section
          onKeyDown={(event) => {
            const step = lineStep(event);
            if (step === null || !(event.target as Element).closest(OWN_KEYS)) return;
            event.preventDefault();
            onLineKey(step);
          }}
          aria-label={`Where ${pickupTime(pickup.time)} is`}
          className="sticky left-2 flex max-w-[min(60rem,calc(100vw-5rem))] flex-col gap-2 py-1"
        >
          {where?.(pickup)}
          {/* In a narrow card the two would wrap to ragged lines: stacked, at one width. */}
          <div className="flex flex-wrap items-center gap-2 @max-[30rem]:flex-col @max-[30rem]:items-stretch @max-[30rem]:self-start">
            {canFine && (
              <Button variant="secondary" size="sm" disabledReason={noNote ? NO_NOTE : ''} onClick={onFine}>
                {FINE_LABEL}
              </Button>
            )}
            <Button variant="secondary" size="sm" disabledReason={noNote ? NO_NOTE : ''} onClick={onGoToNote}>
              Go to the note in Proof
            </Button>
          </div>
        </section>
      </TableCell>
    </TableRow>
  );
}

/** The Type column's chip: the kind of finding it is, drawn as that kind is everywhere; a type the app has no kind for is a neutral tag. */
function PickupType({ pickup }: { pickup: PickupItem }) {
  const kind = pickupKind(pickup);
  return kind ? <KindChip kind={kind} label={typeLabel(pickup)} /> : <StatusBadge tone="neutral" label={typeLabel(pickup)} shape="tag" />;
}

/**
 * Where the line came from, muted under its type chip (#4362: a column of its own left the line a fifth of the window): one line, "Speech · 0.97",
 * which cannot break at its dot (XPK-2). "Speech · no score" is wider than the cell, so only that one takes two lines.
 */
function PickupSource({ pickup }: { pickup: PickupItem }) {
  const [source, score] = sourceLabel(pickup).split(' · ');
  const unscored = pickup.source === 'speech' && pickup.confidence === null;
  return (
    <span data-pickup-source="" title={sourceTitle(pickup)} className="block text-[0.75rem] leading-tight whitespace-nowrap text-[var(--text-muted)]">
      <span>{source}</span>
      {score && (
        <span className={unscored ? 'block' : undefined}>
          <span className={unscored ? 'sr-only' : undefined}> · </span>
          {score}
        </span>
      )}
    </span>
  );
}

/** A chapter's band, "<name> · <n> open" in the page's own face (XPK-12), above its pickups. */
function BandRow({ windowKey, rowIndex, name, open }: { windowKey: string; rowIndex?: number; name: string; open: number }) {
  return (
    <TableRow data={{ 'data-window-key': windowKey }} rowIndex={rowIndex} className={NARROW_SPAN_ROW}>
      <TableCell colSpan={COLUMNS.length} className="bg-[var(--surface-2)]">
        {/* In a narrow table the count takes its own line in every band, so a short name and a long one give bands of one height (alignment rule
        A5). */}
        <b>{name}</b> <span className="whitespace-nowrap text-[var(--text-muted)] @max-[46rem]:block">· {formatCount(open)} open</span>
      </TableCell>
    </TableRow>
  );
}

/** The rows to draw, in order, with each run that is not drawn as one gap (from its first row to the next drawn one), numbered from the list's start. */
type Drawn = { index: number } | { gap: [number, number]; ordinal: number };
function drawnRows(count: number, ranges: readonly { start: number; end: number }[]): Drawn[] {
  const drawn: Drawn[] = [];
  let next = 0;
  let ordinal = 0;
  for (const { start, end } of ranges) {
    if (start > next) drawn.push({ gap: [next, start], ordinal: ordinal++ });
    for (let index = start; index < end; index++) drawn.push({ index });
    next = end;
  }
  if (next < count) drawn.push({ gap: [next, count], ordinal });
  return drawn;
}
