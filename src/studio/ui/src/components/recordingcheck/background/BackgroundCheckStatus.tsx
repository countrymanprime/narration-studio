import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ChapterSyncBackground } from '../../../api/contracts/chapterSync';
import type { CoverageState } from '../../../api/contracts/coverage';
import { handFocusToPage } from '../../primitives/focusReturn';
import { Button } from '../../primitives/Button';
import { HeaderChip } from '../../primitives/HeaderChip';
import { Popover } from '../../primitives/Popover';
import { ProgressBar } from '../../primitives/ProgressBar';
import { doneText, PAUSED_TEXT, queuedText, runningDetail, runningText } from './backgroundCheckText';

/** What the chip says: the narrator's own check while its dialog is closed, a background check running, chapters waiting, everything done, or paused. */
export type BackgroundCorner =
  | { kind: 'mine'; percent: number; headline: string; detail: string; waiting?: boolean }
  | { kind: 'running'; state: CoverageState; title: string; done: number }
  | { kind: 'queued' }
  | { kind: 'done'; done: number }
  | { kind: 'paused' };

/** The chip for these facts, or undefined when there is nothing to say. Running wins, then paused, waiting and done. */
export function cornerFor({
  background,
  running,
  title,
  done,
  finished,
  paused,
}: {
  background: ChapterSyncBackground | undefined;
  running: CoverageState | undefined;
  title: string;
  done: number;
  /** A run of checks just finished and its line has not timed out. */
  finished: boolean;
  /** The narrator pressed Pause in this window and has not resumed. */
  paused: boolean;
}): BackgroundCorner | undefined {
  if (running) return { kind: 'running', state: running, title, done };
  if (paused && background?.enabled === false) return { kind: 'paused' };
  if (background && queuedText(background)) return { kind: 'queued' };
  if (finished && done > 0) return { kind: 'done', done };
  return undefined;
}

/**
 * A recording check's progress on every page, the Booth too: a chip in the page's header that opens the details (nothing floats over a page's
 * own controls or the text being read): the narrator's own check while its dialog is closed (Show, Stop checking), or the background one
 * (chapter, percent, which of how many, the models, Pause and Cancel; with none running, how many wait and why, that everything was checked,
 * or that checks are paused, with Resume).
 */
export function BackgroundCheckStatus({
  background,
  corner,
  onPause,
  onCancel,
  onResume,
  onShow,
  onStop,
  chipInto,
}: {
  background: ChapterSyncBackground | undefined;
  corner: BackgroundCorner | undefined;
  /** The header's slot for the chip: null while the header is not drawn, and nothing is shown; left out, the chip is drawn in place. */
  chipInto?: HTMLElement | null;
  onPause: () => void;
  onCancel: () => void;
  onResume: () => void;
  /** Opens the dialog of the narrator's own check, and stops it. */
  onShow?: () => void;
  onStop?: () => void;
}) {
  const chip = useRef<HTMLSpanElement>(null);
  const [anchor, setAnchor] = useState<DOMRect>();
  const [open, setOpen] = useState(false);
  // The details go with their chip (left open, they would come back over the page with the next one and take the keyboard), and close
  // when the check they were opened on ends, its buttons gone with it: the keyboard is left on the page, not on nothing.
  const openedOn = useRef<BackgroundCorner['kind']>(undefined);
  const ended = !corner || (corner.kind === 'done' && openedOn.current !== 'done') || (openedOn.current === 'mine' && corner.kind !== 'mine');
  useEffect(() => {
    if (!open || !ended) return;
    setOpen(false);
    handFocusToPage();
  }, [open, ended]);
  // The next page draws the chip in its own header: closed there.
  useEffect(() => setOpen(false), [chipInto]);
  // The details are closed most of the time, so what changes (done, waiting, paused) is said from here. The narrator's own check has
  // its own line (BackgroundChecks).
  const announcement = (text: string) => (
    <span role="status" className="sr-only">
      {text}
    </span>
  );
  if (!corner) return <>{announcement('')}</>;
  const label = corner.kind === 'mine' ? 'Recording check' : 'Background recording check';
  const short =
    corner.kind === 'mine'
      ? corner.waiting
        ? 'Check waiting'
        : `Checking · ${Math.round(corner.percent)}%`
      : corner.kind === 'running'
        ? `Checking · ${Math.round(corner.state.percent)}%`
        : corner.kind === 'queued'
          ? `${background?.queued ?? 0} to check`
          : corner.kind === 'done'
            ? 'Checks done'
            : 'Checks paused';
  const headline =
    corner.kind === 'mine'
      ? corner.waiting
        ? corner.headline
        : `${corner.headline} · ${Math.round(corner.percent)}%`
      : corner.kind === 'running'
        ? runningText(corner.title, corner.state)
        : corner.kind === 'queued'
          ? queuedText(background!)
          : corner.kind === 'done'
            ? doneText(corner.done)
            : PAUSED_TEXT;
  const details = (
    <>
      <div className="flex flex-col gap-0.5">
        <span className="font-semibold">{headline}</span>
        {corner.kind === 'running' && <span className="text-[var(--text-muted)]">{runningDetail(background, corner.state, corner.done)}</span>}
        {corner.kind === 'mine' && corner.detail && <span className="text-[var(--text-muted)]">{corner.detail}</span>}
      </div>
      {corner.kind === 'running' && <ProgressBar label={`Checking ${corner.title} in the background`} value={corner.state.percent} running size="thin" />}
      {corner.kind === 'mine' && (
        <>
          <ProgressBar label={corner.headline} value={corner.percent} running={!corner.waiting} size="thin" />
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onShow}>
              Show
            </Button>
            <Button size="sm" variant="ghost" replacesPressed onClick={onStop}>
              Stop checking
            </Button>
          </div>
        </>
      )}
      {(corner.kind === 'running' || corner.kind === 'queued') && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" replacesPressed onClick={onPause}>
            Pause
          </Button>
          {corner.kind === 'running' && (
            <Button size="sm" variant="ghost" replacesPressed onClick={onCancel}>
              Cancel
            </Button>
          )}
        </div>
      )}
      {corner.kind === 'paused' && (
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" replacesPressed onClick={onResume}>
            Resume
          </Button>
        </div>
      )}
    </>
  );
  // Without the percent: said on a change of chapter or state, not on every step.
  const spoken = corner.kind === 'mine' ? '' : corner.kind === 'running' ? `Checking ${corner.title} in the background` : headline;
  const header = (
    <span ref={chip} data-background-check={corner.kind} className="inline-flex flex-none">
      <HeaderChip
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${short}`}
        onClick={() => {
          setAnchor(chip.current!.getBoundingClientRect());
          openedOn.current = corner.kind;
          setOpen(true);
        }}
      >
        {short}
      </HeaderChip>
      {anchor ? (
        <Popover anchor={anchor} label={label} open={open} onOpenChange={setOpen} fitToWindow>
          <div className="flex flex-col gap-2 text-[0.8125rem]">{details}</div>
        </Popover>
      ) : null}
    </span>
  );
  return (
    <>
      {announcement(spoken)}
      {chipInto === undefined ? header : chipInto && createPortal(header, chipInto)}
    </>
  );
}
