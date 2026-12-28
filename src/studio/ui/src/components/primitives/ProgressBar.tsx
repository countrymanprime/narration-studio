import { Progress } from '@base-ui/react/progress';

// The one determinate/indeterminate progress bar (docs/architecture/principles.md: real progress only). Base UI's Progress carries the semantics (role="progressbar",
// aria-valuenow only when there is a value); the fill below keeps the current look. WorkDialog and the local-assets rows draw it.
//
// `value` is a percentage, or `null` when nothing has been measured yet: no value is announced and the fill slides. `running` says the job has begun,
// so the fill is at least a sliver wide (a bar at 1% would otherwise be invisible). `valueText` is what a screen reader hears in place of the
// number ("44 of 109 MB"): the numbers move on nearly every poll, so they belong here and not in a live region.
const MINIMUM_RUNNING_PERCENT = 4;

// 'danger' is a job that failed: the bar stops where it got to, in the failure's colour rather than the running accent (R3SB2-15).
export type ProgressBarTone = 'accent' | 'ok' | 'warn' | 'danger';

// The default 16 px bar keeps its original look (accent fill on --surface-3); 'thin' is the benchmark's 8 px bar
// under a StatTile and its "this week" rows (mocks B01/B05),
// which sit on the lighter --surface-2 track instead.
const SIZE_HEIGHT: Record<'default' | 'thin', string> = { default: 'h-4', thin: 'h-2' };
const SIZE_TRACK: Record<'default' | 'thin', string> = { default: 'bg-[var(--surface-3)]', thin: 'bg-[var(--surface-2)]' };
const TONE_FILL: Record<ProgressBarTone, string> = {
  accent: 'bg-[var(--accent)]',
  ok: 'bg-[var(--ok)]',
  warn: 'bg-[var(--warn)]',
  danger: 'bg-[var(--danger)]',
};

export function ProgressBar({
  label,
  value,
  running = false,
  valueText,
  size = 'default',
  tone = 'accent',
  outlined = false,
  className = '',
}: {
  label: string;
  value: number | null;
  running?: boolean;
  valueText?: string;
  size?: 'default' | 'thin';
  tone?: ProgressBarTone;
  /** A 1 px line inside the track, for a bar whose full length is itself the information and must be seen against the page. */
  outlined?: boolean;
  className?: string;
}) {
  const indeterminate = value === null;
  return (
    <Progress.Root value={value} aria-label={label} aria-valuetext={valueText} className={className}>
      <Progress.Track
        className={`progressbar overflow-hidden rounded-full ${SIZE_HEIGHT[size]} ${SIZE_TRACK[size]}${outlined ? ' shadow-[inset_0_0_0_1px_var(--line-strong)]' : ''}`}
      >
        <div
          // motion-ok: the fill neither eases nor slides for people who have asked for reduced motion.
          // Nothing measured yet: a 4% fill slides along the track; with reduced motion it cannot slide, so the whole track is filled faintly
          // instead of a still 4% stub that read as a job stuck at 4% (alignment audit R4DL-5).
          className={`h-full ${TONE_FILL[tone]} motion-ok:transition-[width] motion-ok:duration-(--motion-base) motion-ok:ease-(--ease-standard) ${indeterminate ? 'w-[4%] motion-ok:animate-[work-progress-slide_1.15s_ease-in-out_infinite] motion-still:w-full motion-still:opacity-35' : ''}`}
          style={indeterminate ? undefined : { width: `${Math.max(value ?? 0, running ? MINIMUM_RUNNING_PERCENT : 0)}%` }}
        />
      </Progress.Track>
    </Progress.Root>
  );
}
