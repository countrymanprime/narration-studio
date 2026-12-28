import type { ChapterTrackSummary, TrackMapping } from './contracts/chapterTrackMap';
import type { Track } from './contracts/tracks';

/**
 * A track's counts and span the way the host's `summarizeTrack` (src/studio/desktop/chapterlinks.go) gives them: `playableCount` is supported with its
 * source present, and the span runs from the earliest item start to the latest item end. The browser mock builds ChapterTrackLinks' track rows with it,
 * and the copy of a project's tracks a page keeps builds its outline with it, so the two cannot count differently from the host.
 */
export const summarizeTrack = (track: Track, mappings: readonly TrackMapping[]): ChapterTrackSummary => {
  const ends = track.items.map((item) => item.position + item.length);
  return {
    guid: track.guid,
    index: track.index,
    name: track.name,
    color: track.color,
    muted: track.muted,
    soloed: track.soloed,
    depth: track.depth,
    isFolder: track.isFolder,
    itemCount: track.items.length,
    playableCount: track.items.filter((item) => item.sourceAvailable && item.supported).length,
    missingSourceCount: track.items.filter((item) => !item.sourceAvailable).length,
    unsupportedCount: track.items.filter((item) => item.sourceAvailable && !item.supported).length,
    span: track.items.length ? { start: Math.min(...track.items.map((item) => item.position)), end: Math.max(...ends) } : null,
    linkedChapterId: mappings.find((mapping) => mapping.trackGuid === track.guid)?.chapterId ?? '',
    ...(track.notSaved ? { notSaved: true } : {}),
  };
};

/** `summarizeTrack` over a project's tracks: the outline of a list. */
export const summarizeTracks = (tracks: readonly Track[], mappings: readonly TrackMapping[] = []): ChapterTrackSummary[] =>
  tracks.map((track) => summarizeTrack(track, mappings));
