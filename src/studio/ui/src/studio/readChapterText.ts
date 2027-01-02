import type { ManuscriptApi, ManuscriptParagraph } from '../api/contracts/manuscript';
import type { StudioStore } from './store/createStudioStore';
import type { StudioRegistry } from './slots';

/**
 * One chapter's text for a reader that wants it once, from the store's keyed `chapterText` cache (#3658): a chapter held and current costs no host
 * call, a stale one is read again before it is answered, and a read another page has out is joined. A component that shows the text uses `useChapterText`.
 *
 * Without a store (a component rendered alone in a test), or when the answer was not held (a project switch or the budget dropped it), it reads the port.
 */
export async function readChapterText(
  store: Pick<StudioStore<StudioRegistry>, 'keyed'> | null,
  manuscript: Pick<ManuscriptApi, 'manuscriptParagraphs'>,
  chapterId: string,
): Promise<ManuscriptParagraph[]> {
  const cache = store?.keyed('chapterText');
  if (cache) {
    await (cache.isStale(chapterId) ? cache.load(chapterId) : cache.ensure(chapterId));
    const held = cache.get(chapterId) as ManuscriptParagraph[] | undefined;
    // A copy: a reader may sort its list, and the next reader gets the same chapter.
    if (held) return [...held];
  }
  return manuscript.manuscriptParagraphs(chapterId);
}
