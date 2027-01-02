import { useReadAgain } from '../../layout/useReadAgain';
import { useState } from 'react';
import { hasMeasureProgress, MeasureControls, MeasureProgress, type MeasureRun } from '../../masterqc/page/MeasureRun';
import { Button } from '../../primitives/Button';
import { keepFocusOnRemoval } from '../../layout/keepFocusOnRemoval';
import { IconButton } from '../../primitives/IconButton';
import { Panel } from '../../primitives/Panel';
import { LoadingRegion, Skeleton } from '../../primitives/Skeleton';
import { statusTone, type StatusId } from '../../../kinds/statusTone';
import { StatusBadge } from '../../primitives/StatusBadge';
import type { ChapterState } from './chapterStates';
import { useErrorToast } from '../../../hooks/useErrorToast';
import { plural, formatCount } from '../../../plural';

const STATUS = { ok: 'pass', bad: 'fail', wait: 'waiting' } as const satisfies Record<string, StatusId>;
const MUTED = { color: 'var(--text-muted)' };
/** A book of thousands of chapters would make a list as long as the book; this many rows show first, the rest on request. */
const FIRST_ROWS = 100;
/**
 * A row of the list, the summary and the loading blocks share one 32 px pitch with a hairline between rows, so the eye can follow a name
 * to its pill across the card; a long name wraps to two lines instead of being cut (alignment audit XDL-4, R4TB-8, R3DL-4).
 */
const ROW = 'flex min-h-8 items-center';
/** More rows than this get a list box 20 rem tall (about ten rows at the 32 px pitch), so it scrolls once its rows fill that: sooner when long names wrap to two lines. Rule 6, a list is capped (#2639). */
const SCROLL_AFTER = 10;

/**
 * "Before you build" (the mock's aside): chapters passing n of N, then a row per chapter, named in the manuscript's heading style, that
 * opens it in Master & QC; the header's button opens Master & QC itself. While the chapters or the measurement cannot be read the page says
 * so in a toast with Check again as its Retry, and keeps the last list it had (marked as possibly out of date) rather than
 * calling every chapter "Not mastered".
 */
export function Preflight({
  states,
  known,
  run,
  problem,
  onCheckAgain,
  onOpen,
  onOpenMaster,
}: {
  states: readonly ChapterState[];
  /** The chapters and the measurement have both been read at least once. */
  known: boolean;
  /** The measurement: Master's own run, so Check files here starts, shows and cancels the same job Master does (#2825). */
  run: MeasureRun;
  /** Why the latest read failed, in the host's words. */
  problem?: string;
  onCheckAgain: () => Promise<unknown> | void;
  onOpen: (chapterId: string) => void;
  onOpenMaster?: () => void;
}) {
  const [all, setAll] = useState(false);
  // A failed read is read again by the app and said by a toast with no button if it keeps failing (#5046), not a red paragraph that opens
  // above the list (rule 7, #2632); the card keeps its button, and what it can still say (the list below) without moving.
  // A start the host refused and a measurement that ended in error are told here, as Master tells them; a read that failed is the toast above.
  useErrorToast(run.problem);
  useErrorToast(run.job?.phase === 'error' ? `${run.job.message} Choose the files again to measure them.` : undefined);
  const unread = useReadAgain(Boolean(problem), async () => onCheckAgain(), {
    // A measurement that is running says its own (`useMeasureErrors`).
    name: !run.running && 'which chapters pass',
    why: known && problem ? `${problem.replace(/\.?$/, '.')} The list below may be out of date.` : problem,
  });
  const shown = all ? states : states.slice(0, FIRST_ROWS);
  return (
    <Panel
      title="Before you build"
      actions={
        <>
          {/* The message goes after a while; the way to read again stays (#3850). */}
          {(problem || unread.busy) && (
            <IconButton
              ref={keepFocusOnRemoval}
              action="retry"
              label="Read the chapters and the measurement again"
              pending={unread.busy}
              onClick={unread.press}
            />
          )}
          {onOpenMaster && <IconButton action="goTo" label="Open in Master & QC" onClick={onOpenMaster} />}
        </>
      }
    >
      <div className="flex flex-col gap-1">
        {/* Their own row under the title, as the mock draws it and Master keeps them: the buttons never wrap the header or change its height between states. */}
        <div className="pb-1">
          <MeasureControls run={run} />
        </div>
        {hasMeasureProgress(run) && <MeasureProgress run={run} />}
        {run.job?.phase === 'cancelled' && (
          <p role="status" className="text-sm" style={MUTED}>
            {run.job.message}
          </p>
        )}
        {/* The blocks are the list's own rows: a name and a pill on the list's pitch and rules (XDL-12). */}
        {!known && !problem && (
          <LoadingRegion label="Loading the chapter checks" status="Reading the chapters…" className="flex flex-col">
            {[0, 1, 2].map((row) => (
              <div key={row} className={`${ROW} justify-between`}>
                <Skeleton className="w-40" />
                <Skeleton className="w-20" />
              </div>
            ))}
          </LoadingRegion>
        )}
        {known && (
          <>
            <div className={`${ROW} justify-between text-sm`}>
              <span>Chapters passing</span>
              <b className="font-mono">
                {formatCount(states.filter((state) => state.kind === 'ok').length)} of {formatCount(states.length)}
              </b>
            </div>
            {/* A long book scrolls inside the card rather than running the page on for thousands of pixels (R3DL-4); a short one is not a
                scroll box, so no gutter is kept for a scrollbar it never shows. */}
            <ul
              className={`flex flex-col ${shown.length > SCROLL_AFTER ? 'scroll-y-edges max-h-[20rem] overflow-y-auto' : ''}`}
              aria-label="Chapters"
              tabIndex={shown.length > SCROLL_AFTER ? 0 : undefined}
            >
              {shown.map((state) => (
                <li key={state.id} className="border-t border-[var(--border)]">
                  <Button
                    variant="link"
                    onClick={() => onOpen(state.id)}
                    aria-label={`${state.name}: ${state.text}. Open in Master & QC`}
                    className={`${ROW} flex! w-full justify-between gap-2 py-1 text-left text-sm whitespace-normal! no-underline!`}
                  >
                    <span dir="auto" title={state.name} className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">
                      {state.name}
                    </span>
                    {/* A space, so the text drawn reads "Chapter 01 Pass", words of the name: run together it fails axe's
                        label-content-name-mismatch. A flex box draws no space for it. */}{' '}
                    <StatusBadge tone={statusTone(STATUS[state.kind])} label={state.text} />
                  </Button>
                </li>
              ))}
            </ul>
            {shown.length < states.length && (
              <Button variant="secondary" size="sm" onClick={() => setAll(true)} className="self-start">
                Show the other {plural(states.length - shown.length, 'chapter')}
              </Button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
