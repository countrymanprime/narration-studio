import { creditsKindOfId } from '../../credits/creditsEntries';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePort } from '../../../ports/usePort';
import type { TeleprompterState } from '../../../api/contracts/teleprompter';
import type { CreditsRenderResult, ManuscriptChapter } from '../../../types';
import type { RecordedThrough } from '../../../api/contracts/manuscript';
import { recordedAtOf, type RecordedAt } from '../../../recordedThrough';
import type { CreditsKind } from '../readerModel';
import { isCreditsChapter, isNarrationChapter } from '../../../chapterKinds';
import { openingChapter, readWithinCap } from '../openingChapter';
import type { LastPlace } from './lastPlace';
import type { BoothChapterTarget } from './boothQuery';
import { useReadChapters, useOnChapterListChange } from '../../../studio/useChapters';
import { unchanged } from '../../../studio/unchanged';
import { apiErrorDetails, apiErrorMessage, reasonSentence } from '../../../api/errorMessage';
import { useBusyUntilAnswered } from '../../layout/useBusyUntilAnswered';
import { useBoothStoryBible } from './useBoothStoryBible';

const CREDITS_KINDS: readonly CreditsKind[] = ['opening', 'closing'];

type SourceChapter = Pick<ManuscriptChapter, 'id' | 'title' | 'subtitle' | 'recordedSeconds'>;

/** What the Booth reads now: a chapter, or a credits chapter, which has no paragraphs and reads the rendered credits text instead. */
export type BoothSource =
  { kind: 'chapter'; chapter: SourceChapter } | { kind: 'credits'; credits: CreditsKind; chapter: SourceChapter; preview: CreditsRenderResult };

/** Which credits a credits chapter is. */
export const creditsKindOf = (chapter: Pick<ManuscriptChapter, 'id'>): CreditsKind => (chapter.id === 'credits-closing' ? 'closing' : 'opening');

/** Why the page has nothing to read: the credits chapter asked for has no text to render, its text could not be read, or the chapter asked for is not in the book. */
export type BoothUnavailable =
  { kind: 'credits'; credits: CreditsKind } | { kind: 'credits-unread'; reason: string; busy: boolean; retry: () => void } | { kind: 'chapter' };

/** The opening and closing credits as the host renders them: null once a read said there is no text, absent while none has. `failed` is why the last read of one failed. */
function useCreditsPreviews() {
  const credits = usePort('credits');
  const [previews, setPreviews] = useState<Partial<Record<CreditsKind, CreditsRenderResult | null>>>({});
  const [failed, setFailed] = useState('');
  const read = useCallback(async () => {
    try {
      const templates = await credits.creditsTemplates();
      const answers = await Promise.allSettled(
        CREDITS_KINDS.map(async (kind) => {
          const template = templates.find((item) => item.kind === kind);
          const preview = template ? await credits.creditsPreview(template.body) : undefined;
          return [kind, preview && preview.words > 0 ? preview : null] as const;
        }),
      );
      const read = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
      setPreviews((last) => ({ ...last, ...Object.fromEntries(read) }));
      const refused = answers.find((answer) => answer.status === 'rejected');
      setFailed(refused ? reasonSentence(refused.reason) : '');
    } catch (reason) {
      setFailed(reasonSentence(reason));
    }
  }, [credits]);
  useEffect(() => void read(), [read]);
  return { previews, failed, read };
}

/**
 * What the Booth page loads: the narration chapters, the credits, and the Story Bible's entries, types and dialogue cues. The Story
 * Bible is secondary: the chapters are read without what could not be read of it. With no target in the address the page opens on the
 * chapter a running session reads, else the first.
 */
export function useBoothData(target: BoothChapterTarget | null, kept: LastPlace | null = null) {
  // The chapter list is the store's, shared with the other pages: opening the Booth does not read what is held, a Retry and a take's refresh read it now.
  const manuscript = usePort('manuscript');
  const readChapters = useReadChapters();
  const teleprompter = usePort('teleprompter');
  const storyBible = useBoothStoryBible();
  const [chapters, setChapters] = useState<ManuscriptChapter[]>();
  // What the order for the chapter to open on needs besides the chapters: the host's session and the last-read chapter, read with them.
  const [host, setHost] = useState<TeleprompterState>();
  const [lastRead, setLastRead] = useState<string>();
  const [error, setError] = useState('');
  const [errorDetails, setErrorDetails] = useState<string>();
  const { previews, failed: creditsFailed, read: readCredits } = useCreditsPreviews();

  // How far each chapter is recorded, read with the chapters and read again after a take (`refreshRecorded`), so a chapter the narrator
  // comes back to opens where the take they just made ends; the chapters themselves are not replaced, so nothing on the page re-renders.
  // Each entry is the chapter's `recordedThrough` AND whether its track holds audio, from the same read (`RecordedAt`): a refresh replaces the pairs together.
  const [recordedAt, setRecorded] = useState<Record<string, RecordedAt>>({});
  const recorded = useMemo<Record<string, RecordedThrough>>(
    () => Object.fromEntries(Object.entries(recordedAt).map(([id, at]) => [id, at.through])),
    [recordedAt],
  );
  // The chapters the host is sure have nothing recorded, from the same read; dropped as soon as a take ends, since the take may have changed that.
  const [nothingRecorded, setNothing] = useState<ReadonlySet<string>>(new Set());
  // Reads can answer out of order; only the newest one asked is kept, so an old answer never replaces how far a later take reached.
  const recordedRead = useRef(0);
  // The read after a take failed: the figures on screen are from before it (`useStaleRecordedNotice` says so).
  const [recordedStale, setRecordedStale] = useState(false);
  const forgetRecordedStale = useCallback(() => setRecordedStale(false), []);
  const refreshRecorded = useCallback(() => {
    const mine = ++recordedRead.current;
    setNothing(new Set());
    setRecordedStale(false);
    return readChapters('afterWrite')
      .then((all) => {
        if (mine !== recordedRead.current) return;
        setRecorded(recordedOf(all));
        setNothing(nothingOf(all));
      })
      .catch((error: unknown) => {
        console.warn('How far the chapters are recorded could not be read after the take.', error);
        if (mine === recordedRead.current) setRecordedStale(true);
      });
  }, [readChapters]);

  // Audio saved, moved or deleted while the page sits open changes how far a chapter is recorded (#3848).
  useOnChapterListChange(() => {
    const mine = ++recordedRead.current;
    void readChapters()
      .then((all) => {
        if (mine !== recordedRead.current) return;
        setRecordedStale(false);
        setRecorded((held) => unchanged(held, recordedOf(all)));
        const next = nothingOf(all);
        setNothing((held) => ([...held].join() === [...next].join() ? held : next));
      })
      .catch(() => {});
  });

  const failedToRead = useCallback((reason: unknown) => {
    setError(apiErrorMessage(reason));
    setErrorDetails(apiErrorDetails(reason));
  }, []);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const mine = ++recordedRead.current;
    const lastReadRead = readWithinCap(manuscript.readerState().then((state) => state.activeChapter));
    const sessionRead = readWithinCap(teleprompter.teleprompterState());
    void Promise.all([readChapters(attempt > 0), sessionRead.result, lastReadRead.result])
      .then(([all, state, lastReadChapter]) => {
        if (!live) return;
        const narration = all.filter(isNarrationChapter);
        setChapters(narration);
        if (mine === recordedRead.current) {
          setRecorded(recordedOf(narration));
          setNothing(nothingOf(narration));
        }
        setHost(state);
        setLastRead(lastReadChapter);
      })
      .catch((reason) => live && failedToRead(reason));
    return () => {
      live = false;
      lastReadRead.cancel();
      sessionRead.cancel();
    };
  }, [manuscript, readChapters, teleprompter, attempt, failedToRead]);

  // Retry: clears the error first, so the skeleton shows with no stale sentence under it, then reads the chapters again.
  const retry = useCallback(() => {
    setError('');
    setErrorDetails(undefined);
    setAttempt((n) => n + 1);
  }, []);

  // With no chapter asked for, the chapter `openingChapter` chooses (the same order as the Companion's); the page asks the DAW before this is drawn.
  const { chapterId } = openingChapter({ asked: target?.chapter ?? null, host, kept, chapters, lastRead, daw: 'none' });
  const chapter = chapters?.find((item) => item.id === chapterId);

  // A credits chapter has no paragraphs; its text is the credits preview.
  const credits = chapter && isCreditsChapter(chapter) ? creditsKindOf(chapter) : undefined;
  const preview = credits ? previews[credits] : undefined;
  const source: BoothSource | undefined =
    chapter && credits ? (preview ? { kind: 'credits', credits, chapter, preview } : undefined) : chapter && { kind: 'chapter', chapter };
  // Nothing to show once what it waits for has been read: the credits have no text, or the chapter asked for is not there. (No chapters at all is its own panel.)
  // A credits file the library has no template for is not in the list; asked for by its id it is still the credits' own panel (set one up), not "not in this book".
  const unlisted = chapter ? undefined : creditsKindOfId(chapterId);
  const creditsAgain = useBusyUntilAnswered(() => {
    // A list that left the credits out is read again first, so their text never arrives to a list without them.
    if (!unlisted) return readCredits();
    return readChapters(true).then((all) => {
      setChapters(all.filter(isNarrationChapter));
      return readCredits();
    }, failedToRead);
  });
  const unavailable = ((): BoothUnavailable | undefined => {
    if (source || !chapters) return undefined;
    const asked = credits ?? unlisted;
    if (!asked) return chapters.length > 0 ? { kind: 'chapter' } : undefined;
    // Only a read that found no text says there are none to set up.
    if (previews[asked] === null) return { kind: 'credits', credits: asked };
    // Their text is there and the list lacks them: the list is the older of the two.
    const reason = previews[asked] ? 'The chapter list does not have them yet.' : creditsFailed;
    return reason ? { kind: 'credits-unread', reason, busy: creditsAgain.busy, retry: creditsAgain.run } : undefined;
  })();
  return {
    chapters,
    host,
    lastRead,
    recorded,
    recordedAt,
    nothingRecorded,
    refreshRecorded,
    recordedStale,
    forgetRecordedStale,
    source,
    unavailable,
    error,
    errorDetails,
    retry,
    storyBible,
  };
}

const nothingOf = (chapters: readonly ManuscriptChapter[]): ReadonlySet<string> =>
  new Set(chapters.filter((chapter) => chapter.nothingRecorded).map((chapter) => chapter.id));

/** Each chapter's `recordedThrough` with its audio flag, by id, from one read; a chapter with none is left out. */
function recordedOf(chapters: readonly ManuscriptChapter[]): Record<string, RecordedAt> {
  return Object.fromEntries(
    chapters.flatMap((chapter) => {
      const at = recordedAtOf(chapter);
      return at ? [[chapter.id, at]] : [];
    }),
  );
}
