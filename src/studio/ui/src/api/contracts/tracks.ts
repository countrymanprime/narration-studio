export type TrackItem = {
  /** The item's own GUID (REAPER's IGUID), the identity a Link chapters stamp writes to and every LineIdentityLine row is keyed by. */
  guid: string;
  position: number;
  length: number;
  name: string;
  sourceKind: string;
  sourceFile: string;
  sourceAvailable: boolean;
  supported: boolean;
  /** The active take's GUID. */
  takeGuid: string;
  /**
   * Where the item starts in `sourceFile`, in source seconds (a trimmed section's start plus SOFFS). The item plays
   * `length * playRate` seconds of source from here, not the whole file from 0.
   */
  sourceStart: number;
  /** The take's play rate; 1 when the project sets none. */
  playRate: number;
};

export type Track = {
  guid: string;
  index: number;
  name: string;
  color: string;
  muted: boolean;
  soloed: boolean;
  items: TrackItem[];
  /** How many folders the track sits inside; 0 at the top level and in a DAW with no folders. */
  depth: number;
  /** True for a folder parent. The children are the tracks after it with a greater depth. */
  isFolder: boolean;
  /** True for a track on the DAW's live list that the saved project file does not have yet (#3416). Set by TracksLive only. */
  notSaved?: boolean;
};

/** A track without its items: what the outline (`ChapterTrackSummary`) and a full `Track` both have, and all that naming, ordering and nesting a track need. */
export type TrackHead = Omit<Track, 'items'>;

export type TracksProject = {
  path: string;
  tracks: Track[];
};

/** Where `TracksLive`'s tracks came from: REAPER's track list now (`live`), or the saved project file (`saved`). */
export type TracksSource = 'live' | 'saved';

/** Why `TracksLive` answered the saved project: REAPER not connected, not answering, unable to list its tracks, another project (or an unsaved
 * one) open, a bridge script older than the app, more tracks than one read lists, or a read that failed. */
export type TracksSavedReason = 'standalone' | 'not_running' | 'unsupported' | 'other_project' | 'outdated' | 'too_many' | 'failed';

/** The project's tracks as REAPER has them now when REAPER has the linked project open, else the saved file's, with why. A live read keeps each
 * track's items from the saved file; a track added since the save has none yet. `reason` and `message` are empty for a live read. */
export type TracksLive = {
  source: TracksSource;
  reason: TracksSavedReason | '';
  message: string;
  /** When the host read them (RFC 3339). */
  readAt: string;
  project: TracksProject;
  /** The revision REAPER's answer gave the live list that was read (not the heartbeat's at that moment), the value `daw_tracks_changed` carries;
   * '' for the saved file's tracks and for a bridge script that sends none. While it is not '', the list changes only with an event. */
  revision: string;
};

/** How REAPER stands to the selected project as the host's last heartbeat has it: `present` (answering, with that project open), `absent` (not
 * running, or another project open), `unknown` (no heartbeat heard yet since the app started, and one may still come). */
export type TracksStampLive = 'present' | 'absent' | 'unknown';

/** `TracksStamp`: a cheap answer (a few file stats and the heartbeat's getters; no .rpp read, no REAPER trip) for "is a copy of the tracks still current?".
 * `saved` is opaque: equal strings mean the files a read of the tracks and the chapter links uses are the ones they were when it was taken, '' with
 * no project. `revision` is the heartbeat's track-list revision when `live` is `present`, else ''. */
export type TracksStamp = { saved: string; live: TracksStampLive; revision: string };

/** daw_tracks_changed (src/studio/desktop/bindings_daw_trackschanged.go): REAPER's track-list revision changed (a track added, removed, renamed
 * or moved), or became known or not known ('': REAPER stopped answering, its bridge script sends none, or no DAW is linked). The same revision is
 * sent again when REAPER may have started over or opened another project with the same list, so every event means "read again". */
export type TracksChanged = { revision: string };

/** `selected` is empty when more than one .rpp file was found and none has been chosen yet. */
export type TracksDiscovery = {
  candidates: string[];
  selected: string;
};

export interface TracksApi {
  tracksDiscover(): Promise<TracksDiscovery>;
  tracksSelect(path: string): Promise<TracksDiscovery>;
  tracksList(): Promise<TracksProject>;
  /** The tracks REAPER has now, saved or not, when it has the linked project open; otherwise the saved file's, with why. Changes nothing. */
  tracksLive(): Promise<TracksLive>;
  /** Whether what a copy of the tracks was read from has changed: see `TracksStamp`. Never held by a slow DAW link. Changes nothing. */
  tracksStamp(): Promise<TracksStamp>;
  /** Each `daw_tracks_changed`: read the tracks again. Returns the unsubscribe. */
  subscribeTracksChanged(onUpdate: (change: TracksChanged) => void): () => void;
  /** Builds a playable URL for a resolved track item source file; synchronous, not a request. */
  mediaUrl(sourceFile: string): string;
}
