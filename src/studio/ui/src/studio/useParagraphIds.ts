import { useCallback, useMemo } from 'react';
import type { ChapterWithLines, ManuscriptChapter, ParagraphIds } from '../api/contracts/manuscript';
import { usePort } from '../ports/usePort';
import { PARAGRAPH_IDS_KEY } from './slots';
import { useOptionalStoreHandle } from './StudioProvider';
import { useReadChapters } from './useChapters';
import { useKeyed } from './useKeyed';

/** Each chapter with its lines. `ids` undefined (not read yet) leaves every chapter's lines unknown; a chapter the read lacks has none. */
export function withLines(chapters: readonly ManuscriptChapter[], ids: ParagraphIds | undefined): ChapterWithLines[] {
  return chapters.map((chapter) => ({ ...chapter, paragraphIds: ids ? (ids[chapter.id] ?? []) : undefined }));
}

type HeldIds = {
  /** What is held, which may be older than the manuscript while it is read again: for showing. */
  ids: ParagraphIds | undefined;
  /** `ids` only while nothing has changed since they were read: for deciding where a link goes or whether a line exists. */
  upToDate: ParagraphIds | undefined;
  error: Error | undefined;
  /** Reads the ids again; settles once the read has answered, failed or not. */
  retry: () => Promise<unknown>;
};

/**
 * The paragraph ids of every chapter, which the chapter list does not carry (#3811). Read once for the pages that name a line, held with the chapter
 * text and stale with it. `enabled` false reads nothing.
 */
export function useParagraphIds(enabled = true): HeldIds {
  const store = useOptionalStoreHandle();
  const manuscript = usePort('manuscript');
  const read = useCallback(() => manuscript.manuscriptParagraphIds(), [manuscript]);
  const { value, error } = useKeyed<ParagraphIds>('paragraphIds', enabled ? PARAGRAPH_IDS_KEY : undefined, read);
  const stale = store?.keyed('paragraphIds').isStale(PARAGRAPH_IDS_KEY) ?? false;
  const retry = useCallback(
    async () =>
      store
        ?.keyed('paragraphIds')
        .ensure(PARAGRAPH_IDS_KEY)
        .catch(() => undefined),
    [store],
  );
  return useMemo(() => ({ ids: value, upToDate: stale ? undefined : value, error, retry }), [value, stale, error, retry]);
}

/** Reads the ids now: what the store holds unless it is stale or `fresh`, else the host. Rejects when the read fails. */
export function useReadParagraphIds(): (fresh?: boolean) => Promise<ParagraphIds> {
  const store = useOptionalStoreHandle();
  const manuscript = usePort('manuscript');
  return useCallback(
    async (fresh = false) => {
      if (!store) return manuscript.manuscriptParagraphIds();
      const cache = store.keyed('paragraphIds');
      // Twice: a project switch can empty the cache while the first read is out.
      for (let tries = 0; tries < 2; tries += 1) {
        if (fresh || cache.get(PARAGRAPH_IDS_KEY) === undefined || cache.isStale(PARAGRAPH_IDS_KEY)) await cache.load(PARAGRAPH_IDS_KEY);
        const held = cache.get(PARAGRAPH_IDS_KEY) as ParagraphIds | undefined;
        if (held) return held;
      }
      throw new Error('The chapter list could not be read just now. Try again.');
    },
    [store, manuscript],
  );
}

/** `useReadChapters`, with each chapter's lines: for a reader that names a line in what it reads. It fails when either read fails. */
export function useReadChaptersWithLines(project?: string, settled = true): (fresh?: boolean | 'afterWrite') => Promise<ChapterWithLines[]> {
  const readChapters = useReadChapters(project, settled);
  const readIds = useReadParagraphIds();
  return useCallback(
    async (fresh = false) => {
      // The ids change only with the text, which makes the held copy stale, so a re-read of the list does not ask for them again.
      const [chapters] = await Promise.all([readChapters(fresh), readIds()]);
      // Asked again after the list: an import that ended between the two reads left the first answer stale. Nothing is read when it did not.
      return withLines(chapters, await readIds());
    },
    [readChapters, readIds],
  );
}
