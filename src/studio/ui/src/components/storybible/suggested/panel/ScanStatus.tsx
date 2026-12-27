import { useState } from 'react';
import type { ExtractionScanJob } from '../../../../api/contracts/extraction';
import { clock } from '../../../../clock';
import { TOAST_ERROR_MAX_CHARS, useErrorToast } from '../../../../hooks/useErrorToast';
import { shortened } from '../../../../visibleText';
import { StatusBadge } from '../../../primitives/StatusBadge';
import { TooltipTarget } from '../../../primitives/Tooltip';
import { Button } from '../../../primitives/Button';
import { IconButton } from '../../../primitives/IconButton';
import { ProgressBar } from '../../../primitives/ProgressBar';
import { WorkDialog } from '../../../primitives/WorkDialog';
import { moreActionsButton } from '../../moreActionsButton';
import { scanFailures } from './selectors';
import { useScanQuiet, type ScanQuiet } from './useScanQuiet';
import type { ExtractionScan } from './useSuggestions';

/**
 * The scan's progress while it runs: the host's percent and stage (docs/architecture/principles.md: nothing made up), the time it has run, the
 * button that opens its activity log (`WorkDialog`, never by itself) and Cancel scan. When nothing has changed for a while, or the app stops
 * answering, the same line says so in the warning tone: both rows keep their height, so the table never moves while a scan runs (#3660). When it
 * ended, what did not run is told once in a toast, in the host's sentences, never in the page's flow, where a long BookNLP message pushed the
 * list down; what the other sources found stays listed. Nothing is drawn when idle. It stands under the filters, so a scan starting or ending
 * moves the table, never the controls the pointer is on.
 */
export function ScanStatus({ scan }: { scan: ExtractionScan }) {
  const { job, running } = scan;
  const [showActivity, setShowActivity] = useState(false);
  const quiet = useScanQuiet(job, scan.unansweredSince);
  const failures = running ? [] : scanFailures(job);
  const told = failures.join(' ');
  useErrorToast(told);
  const activity = showActivity && job && (
    <WorkDialog
      title="Story Bible scan"
      job={job}
      warning={quiet ? { text: quiet.full, spoken: quiet.spoken } : undefined}
      cancel={() => void scan.cancel()}
      background={() => setShowActivity(false)}
      close={() => setShowActivity(false)}
      returnFocus={moreActionsButton}
    />
  );
  return (
    <>
      {/* What the toast said stays on the page as a fixed-size cue, so a partial list never reads as a complete one once the toast is gone. */}
      {!running && told && (
        <div className="flex min-w-0" data-scan="incomplete">
          <TooltipTarget text={shortened(told, TOAST_ERROR_MAX_CHARS)}>
            <StatusBadge tone="warning" label="Scan incomplete" />
          </TooltipTarget>
        </div>
      )}
      {running && job && (
        <RunningScan job={job} quiet={quiet} silent={showActivity} onActivity={() => setShowActivity(true)} onCancel={() => void scan.cancel()} />
      )}
      {activity}
    </>
  );
}

// A stage's line without its count: what a screen reader hears, once per stage. The bar carries the count for anyone who asks.
const stageOf = (message: string) => message.replace(/: [\d,]+ of [\d,]+( parts)?$/, '');

/** A running scan's two rows. Both are drawn in every running state, a warning included, so nothing under them moves. */
function RunningScan({
  job,
  quiet,
  silent,
  onActivity,
  onCancel,
}: {
  job: ExtractionScanJob;
  quiet: ScanQuiet;
  /** The activity window is open and speaks instead. */
  silent: boolean;
  onActivity: () => void;
  onCancel: () => void;
}) {
  const line = quiet ? quiet.line : `${job.percent}% · ${job.message}`;
  return (
    <div className="flex min-w-0 flex-col gap-1" data-scan="running">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <ProgressBar label="Scan progress" value={job.percent} running valueText={`${job.percent}%. ${job.message}`} size="thin" />
        </div>
        <IconButton size="sm" action="list" label="Show scan activity" aria-haspopup="dialog" onClick={onActivity} />
        <Button size="sm" variant="secondary" onClick={onCancel}>
          Cancel scan
        </Button>
      </div>
      <div className="flex min-w-0 items-baseline gap-1 text-sm">
        <p className={`min-w-0 flex-1 truncate ${quiet ? 'text-[var(--warn-text)]' : 'text-[var(--text-muted)]'}`} title={quiet?.full ?? line}>
          {line}
        </p>
        <span className="shrink-0 text-[var(--text-muted)]" aria-label={`Elapsed ${clock(job.elapsed)}`}>
          {clock(job.elapsed)}
        </span>
      </div>
      {/* The line counts, so it is not the live region: this says the stage, or a warning, once. */}
      <p className="sr-only" role="status">
        {silent ? '' : (quiet?.spoken ?? stageOf(job.message))}
      </p>
    </div>
  );
}
