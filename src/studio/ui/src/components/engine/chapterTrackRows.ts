import type { ManuscriptChapter, TrackHead, TrackMapping } from '../../types';
import { isNarrationChapter } from '../../chapterKinds';
import { chapterLink, linkStateOf, type ChapterLinkState } from '../chapterTracks/chapterLink';

/** A chapter's link state for the audio engine panel list `linked` when the
 * confirmed track still exists in the current REAPER project, `missing` when the confirmed trackGuid no longer
 * resolves to a track (the track was deleted or the project points elsewhere), `unlinked` when nothing is confirmed yet, `several` when the
 * chapter holds more than one link (chapterLink). */
export type { ChapterLinkState };

export type ChapterTrackRow = {
  chapter: ManuscriptChapter;
  mapping?: TrackMapping;
  trackName?: string;
  /** Linked to a track the DAW has and the saved project file does not yet (#3416). */
  notSaved?: boolean;
  state: ChapterLinkState;
  /** How many confirmed links the chapter holds: more than one is `several`, and a new pick replaces all of them. */
  linkCount: number;
};

/** Builds one row per narration chapter (reference chapters are hidden here the way the page-flip reader hides them,
 * since they have no audio to link) joined against the confirmed mappings and the tracks currently in the project.
 * A chapter with more than one confirmed track (the store may hold several links) is `several`, with its first mapping shown. */
export function chapterTrackRows(chapters: ManuscriptChapter[], tracks: readonly TrackHead[], mappings: TrackMapping[]): ChapterTrackRow[] {
  const trackByGuid = new Map(tracks.map((track) => [track.guid, track]));
  return chapters.filter(isNarrationChapter).map((chapter) => {
    const link = chapterLink(mappings, chapter.id);
    const mapping = link.mappings[0];
    if (!mapping) return { chapter, state: 'unlinked' as const, linkCount: 0 };
    const track = trackByGuid.get(mapping.trackGuid);
    const state = linkStateOf(link, Boolean(track));
    return {
      chapter,
      mapping,
      trackName: track?.name,
      state,
      linkCount: link.mappings.length,
      ...(state === 'linked' && track?.notSaved ? { notSaved: true } : {}),
    };
  });
}
