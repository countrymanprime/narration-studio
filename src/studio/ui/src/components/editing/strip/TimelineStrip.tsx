import { useCommandKey } from '../../../input/commandKey';
import { tooltipWithKey } from '../../../icons.catalog';
import { useMemo } from 'react';
import { ignoreKeyRepeat } from '../../primitives/keyRepeat';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';
import { StatusBadge } from '../../primitives/StatusBadge';
import { useEditingPage } from '../script/EditingPageState';
import { activePid } from '../ribbon/ribbonLayout';
import type { LinePassage, LineTake } from '../takes/types';
import { stripLayout } from './stripLayout';
import { clock, clockRangeShown } from '../../../clock';

const mono = "font-['IBM_Plex_Mono',ui-monospace,monospace]";
const pct = (t: number, t0: number, t1: number): string => `${(((t - t0) / (t1 - t0)) * 100).toFixed(2)}%`;
/** The header button that shows and hides the strip. The page offers it from a 1360 px window (`useStripFits`), as the mock does. */
export function StripToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const stripKey = useCommandKey('editing.strip');
  return (
    <TooltipTarget text={tooltipWithKey('Timeline strip', stripKey.label)}>
      <IconButton
        action="timelineStrip"
        label="Timeline"
        id="striptoggle"
        aria-pressed={open}
        aria-keyshortcuts={stripKey.aria}
        onClick={onToggle}
        className={open ? 'border-[var(--accent)] text-[var(--accent)]' : ''}
      />
    </TooltipTarget>
  );
}

export interface TimelineStripProps {
  /** The cursor line's passage, or null for a line with no takes. */
  passage: LinePassage | null;
  /** Takes the narrator hid: they have no lane. */
  hidden?: ReadonlySet<string>;
  /** Where each take begins on the document's clock; a take missing here sits on the line's start (a stacked passage). */
  starts?: Readonly<Record<string, number>>;
  /** The take playing now, or null. */
  playingId: string | null;
  /** Plays the take's own source range through the playback hook; called again for the take that plays, it stops. */
  onPlay: (take: LineTake) => void;
}

/**
 * One lane for each shown take of the line the cursor is on, all on one time axis with one playhead; the selection is mirrored as a band on the
 * active take, and a lane plays its take. The line's audio is not drawn here: the page has one waveform, docked above the transport (#2251,
 * item 29).
 */
export function TimelineStrip({ passage, hidden, starts = {}, playingId, onPlay }: TimelineStripProps) {
  const { doc, state, selected: cursorOrSel } = useEditingPage();
  // The cursor's own word is not a selection: no band until a run is selected.
  const selected = useMemo(() => (state.sel ? cursorOrSel : []), [state.sel, cursorOrSel]);
  const pid = activePid(doc, state);
  const takes = useMemo(() => (passage?.takes ?? []).filter((t) => !hidden?.has(t.id)), [passage, hidden]);
  const layout = useMemo(() => (pid ? stripLayout(doc, pid, takes, starts, selected, state.playT) : null), [doc, pid, takes, starts, selected, state.playT]);

  const head = (
    <div className="flex items-center gap-2 px-3 py-1.5">
      <span className="font-['Barlow_Condensed',sans-serif] text-[11px] font-semibold tracking-[var(--tracking-button)] text-[var(--text-muted)] uppercase">
        Timeline
      </span>
      {layout ? <span className={`${mono} text-xs text-[var(--text-muted)]`}>{clockRangeShown(layout.t0, layout.t1, { full: true })}</span> : null}
      {layout?.band ? <StatusBadge tone="info" label={`${layout.band.length.toFixed(1)} s`} shape="tag" /> : null}
    </div>
  );
  // A take's name sits over its badge, in a column as wide as the longest name ("Retake on lane 2") on one line, in the strip as in the
  // drawer: side by side in 96 px, a long name ran under the lane and painted over its badge (alignment audit XED-8).
  const region = `@container/tl border-t border-[var(--border)] bg-[var(--surface)] text-[var(--text)]`;
  if (!layout) {
    return (
      <section id="timeline" aria-label="Waveform and takes, following the line the cursor is on" className={region}>
        {head}
      </section>
    );
  }

  const { t0, t1 } = layout;

  return (
    <section id="timeline" aria-label="Waveform and takes, following the line the cursor is on" className={region}>
      {head}
      {layout.lanes.map(({ take, start, length }) => (
        <div key={take.id} className="flex items-center gap-2 px-3 py-0.5" data-lane={take.id}>
          <div data-lane-label="" className="flex w-[7.5rem] flex-none flex-col items-start gap-0.5 text-xs">
            <span className={`${mono} max-w-full truncate font-medium whitespace-nowrap`} title={take.label}>
              {take.label}
            </span>
            <StatusBadge tone={take.active ? 'info' : 'neutral'} label={take.active ? 'Active' : 'Muted'} shape="tag" />
          </div>
          {/* native-control-ok: the whole lane is the button, a bar the take is drawn in; Button's padded uppercase chrome cannot draw it. */}
          <button
            type="button"
            className="relative h-7 min-w-0 flex-1 cursor-pointer overflow-hidden rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
            aria-label={`${playingId === take.id ? 'Stop' : 'Play'} take ${take.label}`}
            aria-pressed={playingId === take.id}
            onClick={() => onPlay(take)}
            onKeyDown={ignoreKeyRepeat}
          >
            <span
              className={`absolute inset-y-0.5 block overflow-hidden rounded-[var(--radius-button)] ${take.active ? 'bg-[var(--info-soft)]' : 'bg-[var(--surface)]'}`}
              style={{ left: pct(start, t0, t1), width: `${((length / (t1 - t0)) * 100).toFixed(2)}%` }}
            ></span>
            {layout.band && take.active ? (
              <i
                data-selband
                className="absolute inset-y-0 bg-[var(--info)] opacity-25"
                style={{ left: pct(layout.band.t0, t0, t1), width: `${(((layout.band.t1 - layout.band.t0) / (t1 - t0)) * 100).toFixed(2)}%` }}
              />
            ) : null}
            {layout.playhead != null ? (
              <i data-now className="absolute inset-y-0 w-px bg-[var(--accent)]" style={{ left: pct(layout.playhead, t0, t1) }} />
            ) : null}
          </button>
        </div>
      ))}
      {/* The marks are 12 characters each in `full` (#3443): the middle one is left out below 34 rem of the strip (from there up three columns keep it at the midpoint), the lane names' margin goes below 22 rem, and where even the
          two end marks do not fit side by side they wrap onto two lines, the end mark to the right, so they never touch and none is cut off. */}
      <div
        className={`${mono} ml-[8.5rem] flex flex-wrap justify-between gap-x-3 px-3 pb-1.5 text-xs text-[var(--text-muted)] @max-[22rem]/tl:ml-0 @min-[34rem]/tl:grid @min-[34rem]/tl:grid-cols-[1fr_auto_1fr]`}
        aria-hidden="true"
      >
        <span>{clock(t0, { full: true })}</span>
        <span className="hidden @min-[34rem]/tl:inline">{clock((t0 + t1) / 2, { full: true })}</span>
        <span className="ml-auto @min-[34rem]/tl:ml-0 @min-[34rem]/tl:justify-self-end">{clock(t1, { full: true })}</span>
      </div>
    </section>
  );
}
