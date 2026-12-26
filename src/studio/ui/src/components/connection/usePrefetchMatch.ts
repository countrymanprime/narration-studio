import { useEffect } from 'react';
import { usePort } from '../../ports/usePort';
import { useChapterTrackProject } from '../chapterTracks/ChapterTrackState';
import { prefetchMatch, useMatchDrops } from './chapterMatchCache';

/**
 * Reads `chapterId`'s match ahead for a page that may open the not-linked dialog for it (null: nothing to read), so the dialog has the tracks to
 * choose from at once (#3669, #3732). Again when the DAW comes back (it may have restarted with other tracks) and
 * when what was read ahead is dropped.
 */
export function usePrefetchMatch(chapterId: string | null, reachable: boolean): void {
  const trackMap = usePort('chapterTrackMap');
  const project = useChapterTrackProject();
  const drops = useMatchDrops();
  useEffect(() => {
    if (chapterId) prefetchMatch(project, chapterId, () => trackMap.chapterTrackMatch(chapterId), reachable);
  }, [trackMap, project, chapterId, reachable, drops]);
}
