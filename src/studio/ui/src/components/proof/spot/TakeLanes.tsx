import type { Spot, SpotTake } from './spot';
import { plural } from '../../../plural';

/** What all the lanes together may take off the bottom of the waveform: the trace is what the waveform is for (#4799). */
const ROOM = 24;
/** A lane with its take's name inside it (the research mock's `TakeLanes`). */
const NAMED = 12;
/** A lane too thin for a name, and the space between two of them. */
const THINNEST = 4;
const BETWEEN = 1;

/** The other takes at a spot as lanes: how many are drawn, how tall each is, and what they take together. */
function laid(spot: Spot | null): { others: SpotTake[]; lane: number; gap: number; height: number } {
  const others = spot?.takes.filter((take) => !take.active) ?? [];
  if (others.length === 0) return { others, lane: 0, gap: 0, height: 0 };
  if (others.length * NAMED <= ROOM) return { others, lane: NAMED, gap: 0, height: others.length * NAMED };
  // Three or more share the room; past what fits, the last are left out (the Note panel lists every take).
  const fit = others.slice(0, Math.floor((ROOM + BETWEEN) / (THINNEST + BETWEEN)));
  const lane = Math.floor((ROOM - (fit.length - 1) * BETWEEN) / fit.length);
  return { others: fit, lane, gap: BETWEEN, height: fit.length * lane + (fit.length - 1) * BETWEEN };
}

/** How high the lanes stand on the waveform, so what else is named at its bottom stands above them. */
export const takeLanesHeight = (spot: Spot | null): number => laid(spot).height;

/**
 * The other takes at a spot, on the bottom of the waveform (research mock `TakeLanes`; #4799): each a see-through lane in the window's time scale
 * (`winStart`, `winLen` in seconds). Nothing under the waveform moves when a note is chosen. The take that plays is drawn once, as the band on the
 * waveform itself, not again here (alignment audit R3PF-1). A take outside the window is clipped; a hidden take is a dashed outline with no fill.
 * A name is drawn where a lane has room for it, and is always in the lane's tooltip and the group's name. Nothing is drawn at a spot with one take.
 */
export function TakeLanes({ spot, winStart, winLen }: { spot: Spot | null; winStart: number; winLen: number }) {
  const { others, lane, gap, height } = laid(spot);
  if (!spot || winLen <= 0 || height === 0) return null;
  const place = (start: number, len: number) => {
    const x0 = Math.max(0, ((start - winStart) / winLen) * 100);
    const x1 = Math.min(100, ((start + len - winStart) / winLen) * 100);
    return x1 > x0 ? { left: `${x0}%`, width: `${x1 - x0}%` } : undefined;
  };
  const said = spot.takes.map((take) => (take.kept ? `${take.label}, kept` : take.label)).join('; ');
  return (
    <div
      role="group"
      aria-label={`${plural(spot.takes.length, 'take')} at this spot: ${said}`}
      className="absolute inset-x-0 bottom-0 flex flex-col"
      style={{ gap, height }}
      data-take-lanes
    >
      {others.map((take) => {
        const at = place(take.start, take.len);
        return (
          <div key={take.id} data-lane={take.id} className="relative" style={{ height: lane }}>
            {at && (
              <div
                title={take.label}
                className={`absolute inset-y-0 flex items-center overflow-hidden rounded-[0.1875rem] border border-[var(--line-strong)] font-['IBM_Plex_Mono',ui-monospace,monospace] text-[0.625rem] leading-none whitespace-nowrap text-[var(--text-muted)] ${take.hidden ? 'border-dashed' : 'bg-[color-mix(in_srgb,var(--surface-2)_60%,transparent)]'}`}
                style={at}
              >
                {lane >= NAMED && <span className="px-1">{take.label}</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
