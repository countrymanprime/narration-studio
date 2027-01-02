import { useEffect, useRef, useState } from 'react';
import type { ManuscriptApi } from '../../../api/contracts/manuscript';
import { apiErrorMessage } from '../../../api/errorMessage';
import { useOptionalStoreHandle } from '../../../studio/StudioProvider';
import { readChapterText } from '../../../studio/readChapterText';
import { paragraphsAround, type Around } from './paragraphsAround';

const GONE = 'The script no longer has this paragraph.';

/**
 * The paragraphs around one note, from the chapter text the store holds for every page (`readChapterText`), so stepping through a chapter's notes
 * asks the host once. `reason` is the host's sentence when the read failed, or says the paragraph is gone.
 * A note with no chapter or paragraph asks nothing and answers nothing.
 */
export function useParagraphsAround(
  api: Pick<ManuscriptApi, 'manuscriptParagraphs'>,
  chapterId: string | null | undefined,
  paragraphId: string | null | undefined,
  words?: { text: string; ordinal?: number },
): { around: Around | undefined; reason: string | undefined } {
  const store = useOptionalStoreHandle();
  const live = useRef(api);
  live.current = api;
  const [answer, setAnswer] = useState<{ key: string; around?: Around; reason?: string }>();
  const key = chapterId && paragraphId ? `${chapterId}\n${paragraphId}\n${words?.text ?? ''}\n${words?.ordinal ?? 0}` : '';

  useEffect(() => {
    if (!chapterId || !paragraphId) return;
    let current = true;
    readChapterText(store, live.current, chapterId).then(
      (paragraphs) => {
        if (!current) return;
        const around = paragraphsAround(paragraphs, paragraphId, words);
        setAnswer({ key, around, reason: around ? undefined : GONE });
      },
      (error: unknown) => current && setAnswer({ key, reason: `The script could not be read: ${apiErrorMessage(error)}` }),
    );
    return () => {
      current = false;
    };
    // `key` carries the chapter, the paragraph and the words.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return answer && answer.key === key ? { around: answer.around, reason: answer.reason } : { around: undefined, reason: undefined };
}
