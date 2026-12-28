import { KindMark } from '../../primitives/KindMark';
import { Badge, toneColors } from '../../primitives/StatusBadge';
import { READING_TRACKS } from '../../engine/destination';
import type { ChapterDoc } from '../model';
import { FLAG_KINDS, FLAG_LABEL, flagKindId } from './flagText';

/** Drawn only where the header has room (one width for both: the badge and "Flagged by"). */
const WHEN_WIDE = 'hidden @min-[1240px]/hd:inline';

export interface LegendProps {
  doc: ChapterDoc;
  /** The chapter has no audio to edit (its words were never matched to a recording), which is not the same as nothing transcribed. */
  noAudio?: boolean;
  /** The chapter's tracks are still being read: nothing is known of its audio, so the badge says so and not that there is none. */
  reading?: boolean;
}

/**
 * What is marked in the script and how many of each, and which engine flagged it. With nothing aligned it says so. Accepted and cut words are not
 * counted. Every entry keeps its full label and count; where the header is too narrow for all of them, whole entries wrap onto a hidden second
 * line rather than being cut mid-word, and the kinds with nothing marked are listed last so they are the ones that go (alignment audit XED-5,
 * R4TA-10).
 */
export function Legend({ doc, noAudio = false, reading = false }: LegendProps) {
  if (!doc.aligned) {
    return (
      // Drawn only where the header has room, as "Flagged by" is (the same width): in a crowded header it wrapped, was cut mid-word or pushed the header taller, and the note over the script says the same.
      <div id="legend" className={`${WHEN_WIDE} min-w-0 text-[length:var(--font-size-sm)]`}>
        <Badge label={reading ? READING_TRACKS : noAudio ? 'No audio to edit' : 'Not transcribed yet'} colors={toneColors('neutral')} />
      </div>
    );
  }
  // From the model's id, so a report stored under an older engine name reads the same as a new one.
  const flaggedBy = `Flagged by the ${doc.engine.id.slice(doc.engine.id.indexOf(':') + 1)} model`;
  return (
    <div
      id="legend"
      role="group"
      aria-label={`What is marked. ${flaggedBy}`}
      className="flex h-[1.25rem] flex-wrap items-center justify-end gap-x-3.5 gap-y-6 overflow-hidden text-[12.5px] leading-[1.25rem] whitespace-nowrap text-[var(--text-muted)]"
    >
      {[...FLAG_KINDS.filter((k) => doc.counts[k] > 0), ...FLAG_KINDS.filter((k) => doc.counts[k] === 0)].map((k) => (
        <span key={k} data-legend={k} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true">
            <KindMark kind={flagKindId(k)}>Aa</KindMark>
          </span>
          <span data-legend-label>{`${FLAG_LABEL[k][0]} · ${doc.counts[k]}`}</span>
        </span>
      ))}
      <span title={flaggedBy} className={`${WHEN_WIDE} min-w-0 truncate text-[var(--text-muted)]`}>
        {flaggedBy}
      </span>
    </div>
  );
}
