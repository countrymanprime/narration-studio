import type { ChapterTrackLinks, ChapterTrackSummary, TrackMapping } from './chapterTrackMap';
import type { TracksSavedReason, TracksSource, TracksStamp } from './tracks';

/** The schema version of the copy of a project's tracks and links the page keeps in browser storage (`components/chapterTracks/trackCopy.ts`). */
export const TRACK_COPY_SCHEMA = 1;

export type LinksPart = { stamp: TracksStamp; readAt: number; mappings: TrackMapping[]; details?: ChapterTrackLinks };
export type TracksPart = {
  stamp: TracksStamp;
  readAt: number;
  path: string;
  source: TracksSource;
  reason: TracksSavedReason | '';
  message: string;
  revision: string;
  outline: ChapterTrackSummary[];
};
export type TrackCopy = { schema: typeof TRACK_COPY_SCHEMA; folder: string; documentId: string; writtenAt: number; links?: LinksPart; tracks?: TracksPart };
