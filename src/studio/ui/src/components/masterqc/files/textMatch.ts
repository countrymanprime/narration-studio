// The Text column's figure (#2105): the chapter's current Recording Check, read back and never run. It is the Recording Check's own "Text present"
// share (`RecordingCheckReport`: present words over body words, rounded) judged by that check's own thresholds (`judgement`); this file adds no figure
// and no threshold. A result that is stale or never run, or a chapter the check refuses, has no figure: the cell says "Not checked"; one that could not be read says "Not read".
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readableFailure } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import { isNarrationChapter } from '../../../chapterKinds';
import type { CoverageResult, ManuscriptChapter, MeasureFileResult } from '../../../types';
import { chapterForFile } from '../../master/chapterFile';
import type { TextMatch, TextMatches } from './rows';

/**
 * The Text figure of one stored check, or undefined when it is not a current one with a report and a judgement, or when the chapter had no
 * body words (nothing was compared). The percent is the Recording Check's "Text present" share, rounded; a check that was not met never reads
 * 100% (996 of 1000 words is 99%), so a red figure is never the top of the scale.
 */
export function textMatchOf(result: Pick<CoverageResult, 'state' | 'result' | 'judgement'>): TextMatch | undefined {
  const { result: report, judgement } = result;
  if (result.state !== 'current' || !report || !judgement || report.bodyTokens <= 0) return undefined;
  const met = judgement.state === 'met';
  const share = (report.presentTokens / report.bodyTokens) * 100;
  return { percent: met ? Math.round(share) : Math.min(99, Math.floor(share)), met };
}

/** How many stored checks are read at once: a long book's files must not become thousands of host calls in one go. */
const READ_AT_ONCE = 8;

/** The measured files the Text column can name: the retail sample is no chapter's. */
const isChapterFile = (file: MeasureFileResult): boolean => file.status === 'measured' && !/sample/i.test(file.name);

/** One file's check: the chapter it was read for, and its figure (none when there is no current one) or why it could not be read. */
type Entry = { chapterId: string; match?: TextMatch; unread?: string };

/**
 * The Text figure of each measured file, by the file's path: the current Recording Check of the one chapter the file belongs to, read from the
 * stored checks (`coverageResult`). It reads again when a file is measured again (its path and fingerprint), when the set of files changes,
 * when a check ends or stops (`subscribeCoverage`), when the window regains focus and on `readAgain`, which settles once they have answered. A file with no
 * unique chapter is not read; one whose read fails is `unread` and `failure` says why; nothing is guessed. Figures appear as each batch of reads ends, and
 * until then a file keeps what was known of it.
 */
export function useTextMatches(
  chapters: readonly ManuscriptChapter[],
  files: readonly MeasureFileResult[],
): { texts: TextMatches; failure: string | undefined; readAgain: () => Promise<void> } {
  const coverage = usePort('coverage');
  const [entries, setEntries] = useState<Readonly<Record<string, Entry>>>({});
  // Keyed by what was measured and which chapter it names, so a caller that builds `files` anew each render does not read (and re-render)
  // forever, and the same files measured again do.
  const key = useMemo(() => {
    const narration = chapters.filter(isNarrationChapter);
    const pairs: [string, string, string][] = [];
    for (const file of files) {
      if (!isChapterFile(file)) continue;
      const chapter = chapterForFile(file, narration);
      if (chapter)
        pairs.push([file.path, chapter.id, `${file.fingerprint?.sha256 ?? ''}:${file.fingerprint?.size_bytes ?? ''}:${file.fingerprint?.modified_at ?? ''}`]);
    }
    return JSON.stringify(pairs);
  }, [chapters, files]);
  // A check that ends (or stops) while Master stays open, or the window coming back to the front (the saved project may have changed under a
  // check, which goes stale), reads every stored check again: the cell follows the check, not only the set of files.
  const [version, setVersion] = useState(0);
  // A Retry ends with the reads it asked for, or with the newer ones that took their place.
  const waiting = useRef<(() => void)[]>([]);
  const readAgain = useCallback(
    () =>
      new Promise<void>((done) => {
        waiting.current.push(done);
        setVersion((count) => count + 1);
      }),
    [],
  );
  useEffect(() => {
    const reread = () => setVersion((count) => count + 1);
    const unsubscribe = coverage.subscribeCoverage((state) => {
      if (state.phase !== 'running' && state.phase !== 'idle') reread();
    });
    window.addEventListener('focus', reread);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', reread);
    };
  }, [coverage]);
  useEffect(() => {
    const pairs = JSON.parse(key) as [string, string, string][];
    let live = true;
    void (async () => {
      setEntries((now) => {
        const kept = pairs.flatMap(([path, id]) => (now[path]?.chapterId === id ? [[path, now[path]] as const] : []));
        return kept.length === Object.keys(now).length ? now : Object.fromEntries(kept);
      });
      for (let start = 0; start < pairs.length && live; start += READ_AT_ONCE) {
        const batch = await Promise.all(
          pairs.slice(start, start + READ_AT_ONCE).map(async ([path, chapterId]): Promise<[string, Entry]> => {
            try {
              const match = textMatchOf(await coverage.coverageResult(chapterId));
              return [path, match ? { chapterId, match: { ...match, chapterId } } : { chapterId }];
            } catch (error) {
              return [path, { chapterId, unread: readableFailure(error, 'The host gave no reason.') }];
            }
          }),
        );
        if (live) setEntries((now) => ({ ...now, ...Object.fromEntries(batch) })); // a batch at a time: the first figures show while the rest are read
      }
      if (live) waiting.current.splice(0).forEach((done) => done());
    })();
    return () => {
      live = false;
    };
  }, [coverage, key, version]);
  return useMemo(() => {
    const texts: Record<string, TextMatch | 'unread'> = {};
    for (const [path, entry] of Object.entries(entries)) {
      if (entry.unread !== undefined) texts[path] = 'unread';
      else if (entry.match) texts[path] = entry.match;
    }
    return { texts, failure: Object.values(entries).find((entry) => entry.unread !== undefined)?.unread, readAgain };
  }, [entries, readAgain]);
}
