import { useChapters } from './useChapters';

/**
 * Whether the chapter list has answered (the store's, or the port's own read when there is no store), for a reader that only waits on that and lists, counts and names no
 * chapter: the launch check of the copy of the tracks waits for the page's busiest moment to be over (#4303). It is not a chapter surface, so it is not one of the files
 * `chapterSurfaces.guard.test.ts` holds to showing the credits.
 */
export function useChaptersAnswered(): boolean {
  return useChapters(false).chapters !== undefined;
}
