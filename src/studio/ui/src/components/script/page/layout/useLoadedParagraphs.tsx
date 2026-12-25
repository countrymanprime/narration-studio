// The paragraphs of every chapter the reader has asked for, as one lookup. The data layer reads a chapter at a time (`useParagraphs`),
// so each chapter wanted gets a reader component that holds that hook, reads the chapter's dialogue cues with it and reports what it read; the page keeps the results by chapter.
// A chapter is read once it is wanted and kept: the reader asks for the chapters it draws, and Find and the search sources look in
// every chapter read so far, as the mock's do over its loaded text.

import { memo, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { ManuscriptParagraph } from '../../../../api/contracts/manuscript';
import { useChapterCues, useParagraphs } from '../data/useScriptData';

type Loaded = Readonly<Record<string, readonly ManuscriptParagraph[]>>;

const ChapterReader = memo(function ChapterReader({
  chapterId,
  onRead,
}: {
  chapterId: string;
  onRead: (id: string, list: readonly ManuscriptParagraph[] | undefined) => void;
}) {
  const { value, status } = useParagraphs(chapterId);
  // A speaker chip is an inline block: drawn after the text it would wrap it again, so the text waits for the chapter's cues (read or failed).
  const cuesSettled = useChapterCues(chapterId).status !== 'loading';
  useEffect(() => {
    if (value && cuesSettled) onRead(chapterId, value);
    // A failed read that holds no text (it may have been another project's, #4220): the page's copy goes too.
    else if (!value && status === 'error') onRead(chapterId, undefined);
  }, [chapterId, value, status, cuesSettled, onRead]);
  return null;
});

export type LoadedParagraphs = {
  /** A chapter's paragraphs, or undefined until they are read. The array is the same until the text changes. */
  paragraphsOf: (chapterId: string) => readonly ManuscriptParagraph[] | undefined;
  /** Asks for a chapter's paragraphs. */
  want: (chapterId: string) => void;
  /** Every paragraph read so far, in chapter order. */
  all: readonly ManuscriptParagraph[];
  /** The readers to mount anywhere in the page. */
  readers: ReactNode;
};

export function useLoadedParagraphs(chapterOrder: readonly string[]): LoadedParagraphs {
  const [wanted, setWanted] = useState<readonly string[]>([]);
  const [loaded, setLoaded] = useState<Loaded>({});
  const want = useCallback((chapterId: string) => setWanted((list) => (list.includes(chapterId) ? list : [...list, chapterId])), []);
  const onRead = useCallback(
    (id: string, list: readonly ManuscriptParagraph[] | undefined) =>
      setLoaded((map) => {
        if (map[id] === list) return map;
        if (list) return { ...map, [id]: list };
        return Object.fromEntries(Object.entries(map).filter(([chapter]) => chapter !== id));
      }),
    [],
  );
  const paragraphsOf = useCallback((chapterId: string) => loaded[chapterId], [loaded]);
  const all = useMemo(() => chapterOrder.flatMap((id) => loaded[id] ?? []), [chapterOrder, loaded]);
  const readers = useMemo(() => wanted.map((id) => <ChapterReader key={id} chapterId={id} onRead={onRead} />), [wanted, onRead]);
  return { paragraphsOf, want, all, readers };
}
