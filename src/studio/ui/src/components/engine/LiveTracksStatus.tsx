import { useToasts } from '../../hooks/useToasts';
import { tracksUnreadable } from '../chapterTracks/chapterLink';
import { plural } from '../../plural';
import { useSecondsSince } from '../layout/CheckLine';
import { copyRead, readAge, readSentence } from '../chapterTracks/copyRead';
import { IconButton } from '../primitives/IconButton';
import { TooltipTarget } from '../primitives/Tooltip';
import { secondsAgoText } from './audacityLinkText';
import { READING_TRACKS } from './destination';
import { TRACKS_READ_TOPIC, type LiveTracks } from './useLiveTracks';

type Line = {
  /** What a screen reader is told when the state changes, with no ticking seconds. */
  announce: string;
  /** The one short line drawn in the header. */
  short: string;
  /** The whole sentence, the short line's hint. */
  full: string;
};

/** Whose tracks these are and when they were read: REAPER's now, the saved project's and why, or a read that has gone quiet. */
function liveTracksLine(live: LiveTracks, seconds: number | null): Line {
  const age = seconds === null ? '' : secondsAgoText(seconds);
  const ago = seconds === null ? '' : ` ${readSentence(live.stale, seconds)}.`;
  const line = (announce: string, short: string): Line => ({ announce, short, full: `${announce}${ago}` });
  if (live.readAt === null && live.copy) {
    // The tracks are the copy of the last run. A read of this run that failed leaves them as they were, said once, here (its toast says why); otherwise they are being
    // checked, or proved unchanged by a stamp that cannot say more than that the project is as it was.
    const { unconfirmed, age: copyAge, sentence } = copyRead(live.copy, seconds);
    if (live.error)
      return line(`The tracks as last read ${copyAge}, which could not be refreshed: ${live.error}`, readAge(copyAge, { last: true, tail: 'not refreshed' }));
    if (unconfirmed) return line('The tracks as last read, being checked.', sentence);
    return live.source === 'live'
      ? line('REAPER’s tracks, as last read.', readAge(copyAge, { lead: 'REAPER now' }))
      : line(live.message || 'The tracks in the saved project.', readAge(copyAge, { lead: 'Saved project' }));
  }
  if (live.readAt === null) {
    if (live.error) return line(tracksUnreadable({ live }) ?? '', 'Tracks not read yet');
    return live.busy ? line('Reading the tracks from REAPER…', READING_TRACKS) : line('The tracks have not been read yet.', 'Tracks not read yet');
  }
  // The narrator pressed Refresh or Retry after a failed read and it is in flight: the failure is no news until that read ends, and what is shown stays (#4303).
  // Only a press says it, and a press takes the failure's toast away when it starts (useLiveTracks), so this line never stands beside it; the timer's own reads
  // would flip this line against a toast that is still up, so they do not set `refreshing`.
  if (live.stale && live.refreshing) return line('Refreshing the tracks…', readAge(age, { last: true, lead: 'Refreshing the tracks…' }));
  if (live.stale) return line(`Can’t tell whether these are REAPER’s tracks now: ${live.error}`, readAge(age, { last: true, lead: 'REAPER did not answer' }));
  if (live.source === 'live') return line('REAPER’s tracks now, saved or not.', readAge(age, { lead: 'REAPER now' }));
  return line(live.message || 'The tracks in the saved project.', readAge(age, { lead: 'Saved project' }));
}

/**
 * Where the engine panel's tracks came from and when they were last read (#2840). One short line in every state and at every width, cut
 * with an ellipsis, so a read that fails or answers never changes the header's height; the whole sentence is its hint. A screen reader is
 * told the sentence when it changes, never the ticking seconds. A failed read itself is a toast (useLiveTracks).
 */
export function LiveTracksStatus({ live }: { live: LiveTracks }) {
  const seconds = useSecondsSince(live.readAt ?? live.copy?.at ?? null);
  const { announce, short, full } = liveTracksLine(live, seconds);
  return (
    <>
      <span role="status" className="sr-only">
        {announce}
      </span>
      <TooltipTarget text={full} className="block! max-w-full min-w-0">
        <span aria-hidden="true" className="block truncate whitespace-nowrap">
          {short}
        </span>
      </TooltipTarget>
    </>
  );
}

/**
 * Reads the tracks from REAPER again now: a track or folder added there since the last read shows. Its hint is IconButton's own. A press answers
 * with a toast even when nothing changed, since only "read N s ago" in the truncated status moved (#3339); a failed read's own toast says so, so a
 * failure adds none.
 */
export function LiveTracksRefresh({ live }: { live: LiveTracks }) {
  const { notify } = useToasts();
  const press = () =>
    void live.recheck().then(({ project, source, failed }) => {
      if (failed || !project) return;
      const count = project.tracks.length;
      notify(
        source === 'live' ? `Read ${plural(count, 'track')} from REAPER.` : 'Read the tracks in the saved project.',
        'info',
        undefined,
        undefined,
        undefined,
        TRACKS_READ_TOPIC,
      );
    });
  return <IconButton action="retry" label="Read the tracks from REAPER again" size="sm" pending={live.refreshing} onClick={press} />;
}

/**
 * The status line and the read-again icon as one row, for a panel or dialog that shows the tracks without the Engine panel's own header
 * (the Link chapters dialog, the chapter track slide-over): one wrapper, one text size, so the pair looks the same wherever it is drawn. The
 * line is one fixed-height row in every state.
 */
export function LiveTracksLine({ live, className = '' }: { live: LiveTracks; className?: string }) {
  return (
    <div className={`flex items-center justify-between gap-2 text-[0.8125rem] ${className}`} style={{ color: 'var(--text-muted)' }}>
      <span className="min-w-0 flex-1">
        <LiveTracksStatus live={live} />
      </span>
      <LiveTracksRefresh live={live} />
    </div>
  );
}
