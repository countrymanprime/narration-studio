import { useCallback } from 'react';
import type { ManuscriptParagraph } from '../types';
import { usePort } from '../ports/usePort';
import { useKeyed } from './useKeyed';

/**
 * The text of one chapter, from the store's keyed `chapterText` cache (#3658): read once however many pages ask, shown at once when held (a stale copy
 * is shown while it is read again), kept under the cache's budget and dropped by a project switch. `undefined` until the first read answers; a failed read
 * keeps a held copy and sets `error`. A page that asks for no chapter (`chapterId` undefined) reads nothing.
 *
 * Without a <StudioProvider> (a component rendered alone in a test) it reads the port itself, once per chapter, as every reader did before the cache.
 */
export function useChapterText(chapterId: string | undefined): {
  paragraphs: readonly ManuscriptParagraph[] | undefined;
  error: Error | undefined;
  loading: boolean;
} {
  const manuscript = usePort('manuscript');
  const read = useCallback((id: string) => manuscript.manuscriptParagraphs(id), [manuscript]);
  const { value: paragraphs, error } = useKeyed<readonly ManuscriptParagraph[]>('chapterText', chapterId, read);
  if (chapterId === undefined) return { paragraphs: undefined, error: undefined, loading: false };
  return { paragraphs, error, loading: paragraphs === undefined && error === undefined };
}
