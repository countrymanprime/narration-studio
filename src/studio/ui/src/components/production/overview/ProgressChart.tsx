import { useEffect, useId, useRef, useState } from 'react';
import { HelpButton } from '../../primitives/HelpButton';
import { IconButton } from '../../primitives/IconButton';
import { Panel } from '../../primitives/Panel';
import { spokenMarked } from '../../../clock';
import { addDays, diffDays, fmtD, fmtDY, hm } from '../../schedule/dates';
import type { Calc } from '../../schedule/progress';
import {
  crosses,
  keepInside,
  labelRect,
  leaderEnd,
  placeFirstFit,
  placeLabel,
  type Bounds,
  type Placement,
  type Rect,
  type Seg,
  type Side,
} from './chartLabels';

const MIN_WIDTH = 280;
const DAY = 86_400_000;
// The axis labels ("3h", right-aligned 6 px before the plot) start about as far in from the card's content edge as the plot ends before its
// right edge, and the plot starts 6 px under the card's body padding, so no empty band sits under the header (alignment audit XSH-16).
const PAD = { left: 28, right: 12, top: 6, bottom: 28 };
/** Room kept right of a y-axis label, between it and the plot. */
const AXIS_GAP = 6;
/** A thin line from a point to its label when the label could not sit beside it. */
function Leader({ from, to }: { from: { x: number; y: number }; to: { x: number; y: number } }) {
  return <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--text-muted)" strokeWidth="1" data-leader />;
}

/** A band of the card's colour round a label, so a line that still passes behind it does not strike it through. */
const HALO = { stroke: 'var(--surface)', strokeWidth: 4, paintOrder: 'stroke' } as const;
const monthYear = (d: Date): string => d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
const MONO = 'IBM Plex Mono, monospace';
/** One character of the axis font at 11 px. */
const MONO_PX = 6.6;
/** The least room, in px, between two date labels on the axis, and the room a tick that names its year ("Jan 19, 2027") needs. */
const TICK_GAP = 72;
const TICK_GAP_WITH_YEAR = 92;

type Props = {
  k: Calc;
  /** Words per finished hour of the chosen basis. */
  wph: number;
  /** The plan's first day, today and the due date (null until one is set). */
  start: Date;
  today: Date;
  due: Date | null;
  /** The finished hours recorded so far: each chapter's share recorded, whole once recording is marked done (`recordedHoursOf`, `bookFigures`): the figure Production's Recorded audio prints. */
  recordedHours: number;
  /** The fixed height in px; the chart draws to the width it is given. */
  height?: number;
  /** Fill the card's height (the Schedule's chart stretches beside the Contract and the work left); `height` is then the least it takes. */
  fill?: boolean;
  /** The panel's title: Production says "Recorded vs plan", the Schedule page "Recorded audio vs plan" (the mock). */
  title?: string;
  /** Draws the header's "Open schedule" calendar button (Production's panel, the mock's `side-chart`); the Schedule page is already there and passes nothing. */
  onOpenSchedule?: () => void;
};

/**
 * "Recorded vs plan": the plan dashed to the due date (it spreads all the work), today's recorded point, the projection dotted to the day all the recording is done, and the day the whole
 * book is done (the verdict pill's date), with the due line.
 */
export function ProgressChart({
  k,
  wph,
  start,
  today,
  due,
  recordedHours,
  height: minHeight = 200,
  fill = false,
  title = 'Recorded vs plan',
  onOpenSchedule,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(520);
  const [boxHeight, setBoxHeight] = useState(minHeight);
  const height = fill ? Math.max(minHeight, boxHeight) : minHeight;
  const describedBy = useId();
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = (): void => {
      setWidth(Math.max(MIN_WIDTH, Math.round(el.clientWidth)));
      setBoxHeight(Math.round(el.clientHeight));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const finishedHours = k.words / wph;
  const lastDay = new Date(Math.max(due?.getTime() ?? 0, k.recFinish.getTime(), k.finish.getTime()) + 3 * DAY);
  const span = Math.max(1, diffDays(lastDay, start));
  // The scale holds the book; today's point is never above it.
  const yMax = Math.max(1, Math.ceil(finishedHours * 1.1));
  // Gridlines up to the top of the scale (at most five), so the plot's top is a labelled line, not an empty band over the last one (XSH-16).
  const rowStep = Math.max(1, Math.ceil(yMax / 4));
  const rows = Array.from({ length: Math.floor(yMax / rowStep) + 1 }, (_, i) => i * rowStep);
  // The left gutter grows with the longest axis label, so a book of a hundred hours or more does not push its top label off the card.
  const left = Math.max(PAD.left, Math.ceil(Math.max(...rows.map((v) => `${v}h`.length)) * MONO_PX) + AXIS_GAP + 2);
  const x = (d: Date): number => left + (diffDays(d, start) / span) * (width - left - PAD.right);
  const y = (v: number): number => height - PAD.bottom - (v / yMax) * (height - PAD.bottom - PAD.top);
  const nowDay = diffDays(today, start);
  // With nothing left to record the recording is done: no projection and no estimate to draw.
  const allRecorded = k.recLeft <= 0;
  const weeks: number[] = [];
  // A week apart, or wider when the labels would touch (a narrow card) or the plan runs for years: a due date far away must not draw a tick for every week of it. A span over New Year
  // needs room for the tick that names the year.
  const pxPerDay = (width - left - PAD.right) / span;
  const crossesYear = lastDay.getFullYear() !== start.getFullYear();
  const step = Math.max(7, Math.ceil((crossesYear ? TICK_GAP_WITH_YEAR : TICK_GAP) / pxPerDay / 7) * 7);
  for (let d = 0; d <= span; d += step) weeks.push(d);
  /* Over about a year the same month would label two ticks: name the year instead of the day. */
  const longSpan = span > 330;
  const planDays = due ? diffDays(due, start) : 0;
  const aheadOfPlan = planDays > 0 && y(recordedHours) < y((finishedHours * nowDay) / planDays);
  /* One layout for every label: against every line (the gridlines, due, plan, projection and the leaders placed so far) and every other label. In order: the due label, "today", the whole book's date
     (the pill's), then the all-recorded date. When no wording fits the later labels are dropped, not shortened past their "(est.)": a clipped estimate reads as a fact. */
  const bounds: Bounds = { left, right: width - 2, top: PAD.top, bottom: height - PAD.bottom };
  const lines: Seg[] = rows.map((v) => ({ x1: left, y1: y(v), x2: width - PAD.right, y2: y(v) }));
  if (due) {
    lines.push({ x1: x(due), y1: PAD.top, x2: x(due), y2: height - PAD.bottom });
    if (planDays > 0) lines.push({ x1: x(start), y1: y(0), x2: x(due), y2: y(finishedHours) });
  }
  if (!allRecorded) lines.push({ x1: x(today), y1: y(recordedHours), x2: x(k.recFinish), y2: y(finishedHours) });
  // A date in another year says so, so a due date years away is not read as this year's.
  const dueText = due ? `due ${fmtDY(due, today)}` : '';
  // Beside the due line near the top: on the side with room (left first), moved down in steps, to the first spot no gridline and no other line (the plan arrives at the due line's top) strikes it through.
  const dueAt = (side: 'left' | 'right', dy: number): Placement =>
    keepInside({ x: x(due ?? today) + (side === 'right' ? 4 : -4), y: PAD.top + 10 + dy, anchor: side === 'right' ? 'start' : 'end' }, dueText, bounds);
  const dueCandidates = due
    ? (['left', 'right'] as const)
        .flatMap((side) => Array.from({ length: 41 }, (_, i) => ({ side, dy: i * 2 })))
        .filter(({ side, dy }) => {
          const r = labelRect(dueAt(side, dy), dueText);
          const roomy = side === 'right' ? r.x2 <= bounds.right && r.x1 >= x(due) : r.x1 >= bounds.left && r.x2 <= x(due);
          return roomy;
        })
    : [];
  const dueSpot =
    dueCandidates.find(
      ({ side, dy }) => !lines.some((s) => !(s.x1 === s.x2 && s.x1 === x(due ?? today)) && crosses(s, labelRect(dueAt(side, dy), dueText), 3)),
    ) ?? dueCandidates[0];
  const dueLabel: Placement | null = due ? (dueSpot ? dueAt(dueSpot.side, dueSpot.dy) : dueAt('left', 0)) : null;
  const todayDot = { x: x(today), y: y(recordedHours) };
  // The dot itself is taken too, so a label that slides along its row never lands on it.
  const taken: Rect[] = [{ x1: todayDot.x - 6, y1: todayDot.y - 6, x2: todayDot.x + 6, y2: todayDot.y + 6 }];
  if (dueLabel) taken.push(labelRect(dueLabel, dueText));
  const keep = (text: string, label: Placement, at: { x: number; y: number }): void => {
    taken.push(labelRect(label, text));
    if (label.leader) {
      const end = leaderEnd(at, label, text);
      lines.push({ x1: at.x, y1: at.y, x2: end.x, y2: end.y });
    }
  };
  // Behind the plan (or with no room on the left) the plan runs above the dot, so below and right first; ahead of it the plan passes below, so above and left.
  const todaySides: Side[] =
    !aheadOfPlan || todayDot.x < left + 40
      ? ['right-below', 'left-below', 'right-above', 'left-above']
      : ['left-above', 'right-above', 'left-below', 'right-below'];
  const todayLabel = placeLabel('today', todayDot, bounds, lines, taken, todaySides);
  keep('today', todayLabel, todayDot);
  const sidesAt = (at: { x: number }): Side[] =>
    at.x < 130 ? ['right-above', 'left-above', 'right-below', 'left-below'] : ['left-above', 'right-above', 'left-below', 'right-below'];
  // The whole book's finish (the pill's date), marked at the full-book height; nothing to mark when it is the day the recording ends.
  const bookDone = diffDays(k.finish, allRecorded ? today : k.recFinish) !== 0 ? { x: x(k.finish), y: y(finishedHours) } : null;
  const bookText = `${fmtDY(k.finish, today)} (est.)`;
  const bookPlaced = bookDone ? placeFirstFit([`done ${bookText}`, bookText], bookDone, bounds, lines, taken, sidesAt(bookDone)) : null;
  if (bookDone && bookPlaced) keep(bookPlaced.text, bookPlaced.label, bookDone);
  const recAt = allRecorded ? { x: x(today), y: y(finishedHours) } : { x: x(k.recFinish), y: y(finishedHours) };
  const recText = `${fmtDY(k.recFinish, today)} (est.)`;
  const recWordings = allRecorded ? ['all recorded'] : [`recorded by ${recText}`, recText];
  const recPlaced = placeFirstFit(recWordings, recAt, bounds, lines, taken, sidesAt(recAt));
  const summary = `Plan starts ${fmtDY(start, today)}${due ? `, due ${fmtDY(due, today)}` : ', no due date'}. Today is ${fmtDY(today, today)}. Recorded so far: ${spokenMarked(hm(recordedHours))} of the book’s ${spokenMarked(hm(finishedHours))} of finished audio. ${allRecorded ? 'All recorded.' : `All recorded is estimated for ${fmtDY(k.recFinish, today)}.`} The whole book is estimated done ${fmtDY(k.finish, today)}.`;
  const legend = `Dot: recorded so far · dotted line: recording to the day it is all recorded · ring: the whole book done${due ? ' · dashed line: the plan, which spreads all the work to the due date' : ''}`;

  return (
    <Panel
      title={title}
      className="min-w-0"
      fill={fill}
      actions={
        (onOpenSchedule || !due) && (
          <div className="flex items-center gap-2">
            {!due && <HelpButton label="About the plan line">Set a due date to see the plan line.</HelpButton>}
            {onOpenSchedule && <IconButton action="calendar" label="Open schedule" onClick={onOpenSchedule} />}
          </div>
        )
      }
    >
      {/* Filling, the svg is laid over the box so what it draws never sets the card's height: the cell does. */}
      <div className={fill ? 'flex h-full flex-col' : undefined}>
        <div ref={box} className={fill ? 'relative w-full flex-1 overflow-hidden' : 'w-full overflow-hidden'} style={fill ? { minHeight } : { height }}>
          <svg
            viewBox={`0 0 ${width} ${height}`}
            width={width}
            height={height}
            className={fill ? 'absolute inset-0 block' : 'block'}
            role="img"
            aria-label="Recorded audio versus plan"
            aria-describedby={describedBy}
          >
            {rows.map((v) => (
              <g key={v}>
                <line x1={left} x2={width - PAD.right} y1={y(v)} y2={y(v)} stroke="var(--border)" />
                <text x={left - 6} y={y(v) + 4} textAnchor="end" fontSize="11" fill="var(--text-muted)" fontFamily={MONO}>{`${v}h`}</text>
              </g>
            ))}
            {weeks.map((d) => {
              const date = addDays(start, d);
              // The first tick of a new year names it, so a span over New Year is not read as one year.
              const text = longSpan
                ? monthYear(date)
                : date.getFullYear() !== addDays(start, d - step).getFullYear() && d > 0
                  ? fmtDY(date, addDays(start, d - step))
                  : fmtD(addDays(start, d));
              // The last date would run past the card's edge centred on its tick, so it ends at the edge instead.
              const edge = width - 2;
              const half = (text.length * MONO_PX) / 2;
              const atEdge = x(addDays(start, d)) + half > edge;
              return (
                <text
                  key={d}
                  x={atEdge ? edge : x(addDays(start, d))}
                  y={height - 8}
                  textAnchor={atEdge ? 'end' : 'middle'}
                  fontSize="11"
                  fill="var(--text-muted)"
                  fontFamily={MONO}
                >
                  {text}
                </text>
              );
            })}
            {due && (
              <>
                <line x1={x(due)} x2={x(due)} y1={PAD.top} y2={height - PAD.bottom} stroke="var(--danger)" strokeDasharray="2 4" data-line="due" />
                {dueLabel && (
                  <text x={dueLabel.x} y={dueLabel.y} textAnchor={dueLabel.anchor} fontSize="11" fill="var(--danger-text)" {...HALO}>
                    {dueText}
                  </text>
                )}
                {/* A due date on or before the plan's first day leaves no plan to draw. */}
                {diffDays(due, start) > 0 && (
                  <line
                    x1={x(start)}
                    y1={y(0)}
                    x2={x(due)}
                    y2={y(finishedHours)}
                    stroke="var(--text-muted)"
                    strokeWidth="2"
                    strokeDasharray="6 5"
                    data-line="plan"
                  />
                )}
              </>
            )}
            {!allRecorded && (
              <line
                x1={x(today)}
                y1={y(recordedHours)}
                x2={x(k.recFinish)}
                y2={y(finishedHours)}
                stroke="var(--accent)"
                strokeWidth="2"
                strokeDasharray="1 5"
                strokeLinecap="round"
                data-line="projection"
              />
            )}
            <circle cx={x(today)} cy={y(recordedHours)} r="5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" data-marker="today" />
            {bookDone && <circle cx={bookDone.x} cy={bookDone.y} r="4" fill="var(--surface)" stroke="var(--text)" strokeWidth="2" data-marker="book-done" />}
            {/* Beside the dot, on the side the plan line is not: above and left when the recording is ahead of the plan (the plan passes below), below and right otherwise. The projection runs up and right from the dot, so the right side is only taken below it. */}
            {todayLabel.leader && <Leader from={todayDot} to={leaderEnd(todayDot, todayLabel, 'today')} />}
            <text x={todayLabel.x} y={todayLabel.y} textAnchor={todayLabel.anchor} fontSize="11" fill="var(--text)" {...HALO}>
              today
            </text>
            {bookDone && bookPlaced && (
              <>
                {bookPlaced.label.leader && <Leader from={bookDone} to={leaderEnd(bookDone, bookPlaced.label, bookPlaced.text)} />}
                <text x={bookPlaced.label.x} y={bookPlaced.label.y} textAnchor={bookPlaced.label.anchor} fontSize="11" fill="var(--text)" {...HALO}>
                  {bookPlaced.text}
                </text>
              </>
            )}
            {recPlaced && (
              <>
                {recPlaced.label.leader && <Leader from={recAt} to={leaderEnd(recAt, recPlaced.label, recPlaced.text)} />}
                <text x={recPlaced.label.x} y={recPlaced.label.y} textAnchor={recPlaced.label.anchor} fontSize="11" fill="var(--text)" {...HALO}>
                  {recPlaced.text}
                </text>
              </>
            )}
          </svg>
        </div>
        <p className="mt-1 flex-none text-[0.75rem] text-[var(--text-muted)]" data-chart-note>
          {legend}
        </p>
      </div>
      <p id={describedBy} className="sr-only">
        {summary}
      </p>
    </Panel>
  );
}
