import { isNumberedChapter } from '../../chapterKinds';
import { useReadAgain } from '../layout/useReadAgain';
import { headingName } from '../../chapterHeading';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiErrorMessage } from '../../api/errorMessage';
import { useApi } from '../../api/ApiContext';
import type { RetailSampleAnswer } from '../../types';
import { formatMinutesSeconds } from '../../state';
import { CREDITS_FIELDS, CREDITS_HEADING, CREDITS_SECTION } from './creditsLayout';
import { Button } from '../primitives/Button';
import { UnreadLine } from '../layout/UnreadLine';
import { overlay } from '../../overlay/overlayService';
import { Select } from '../primitives/Select';
import type { Notify } from '../primitives/Toast';
import { useReadChaptersWithLines } from '../../studio/useParagraphIds';
import { plural } from '../../plural';
import type { ChapterWithLines } from '../../api/contracts/manuscript';

// The sample is a stretch of the book's own text: the credits are narration but have no lines to pick.
const lineOptions = (chapter?: ChapterWithLines) => (chapter?.paragraphIds ?? []).map((_, index) => ({ value: String(index + 1), label: `Line ${index + 1}` }));

type End = { chapterId: string; line: string };

// The Select primitive names its control but shows no label, so the label is shown above it, as Settings > Credits' Kind is.
function LabelledSelect(props: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="text-[0.82rem] font-medium text-[var(--text-muted)]">
      <span aria-hidden="true">{props.label}</span>
      <Select {...props} fullWidth />
    </div>
  );
}

const SAVE_TOPIC = 'retail-sample-save';

/**
 * Settings > Credits > Retail sample: the
 * narrator picks where the sample starts and ends, anywhere in the book, by chapter and the line numbers the Manuscript
 * reader shows. The host measures it and refuses a range over 5 minutes; it is a marker only and adds no time to the
 * estimate.
 */
export function RetailSamplePanel({ notify }: { notify: Notify }) {
  const api = useApi();
  const readChapters = useReadChaptersWithLines();
  const loads = useRef(0);
  // Once the narrator has picked, no read moves the picks: the app reads again by itself (#5046).
  const picked = useRef(false);
  const [chapters, setChapters] = useState<ChapterWithLines[]>([]);
  const [answer, setAnswer] = useState<RetailSampleAnswer>();
  const [start, setStart] = useState<End>({ chapterId: '', line: '1' });
  const [end, setEnd] = useState<End>({ chapterId: '', line: '1' });
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState<'save' | 'clear'>();

  const load = useCallback(async () => {
    try {
      // Read apart: the chapters that were read are offered even when the saved sample was not.
      const [chaptersRead, sampleRead] = await Promise.allSettled([readChapters(loads.current++ > 0), api.creditsRetailSample()]);
      if (chaptersRead.status === 'rejected') throw chaptersRead.reason;
      const narration = chaptersRead.value.filter(isNumberedChapter);
      setChapters(narration);
      const first = narration[0]?.id ?? '';
      const sample = sampleRead.status === 'fulfilled' ? sampleRead.value.sample : null;
      if (!picked.current) {
        setStart(sample ? { chapterId: sample.startChapterId, line: String(sample.startLine) } : { chapterId: first, line: '1' });
        setEnd(sample ? { chapterId: sample.endChapterId, line: String(sample.endLine) } : { chapterId: first, line: '1' });
      }
      if (sampleRead.status === 'rejected') throw sampleRead.reason;
      setAnswer(sampleRead.value);
      setLoadError('');
    } catch (failure) {
      setLoadError(apiErrorMessage(failure));
    }
  }, [api, readChapters]);
  useEffect(() => {
    void load();
    return () => overlay.dismissTopic(SAVE_TOPIC);
  }, [load]);
  useReadAgain(Boolean(loadError), load, { name: 'the retail sample', why: loadError });

  const byId = useMemo(() => new Map(chapters.map((chapter) => [chapter.id, chapter])), [chapters]);
  const paragraphId = (at: End) => byId.get(at.chapterId)?.paragraphIds?.[Number(at.line) - 1]?.id ?? '';
  const titleOf = (chapterId: string) => {
    const chapter = byId.get(chapterId);
    return chapter ? headingName(chapter) : chapterId;
  };
  const chapterOptions = chapters.map((chapter) => ({ value: chapter.id, label: headingName(chapter) }));

  const save = async (what: 'save' | 'clear', startId: string, endId: string, done: string, refusal: string) => {
    setBusy(what);
    try {
      setAnswer(await api.saveCreditsRetailSample(startId, endId));
      setLoadError('');
      overlay.dismissTopic(SAVE_TOPIC);
      notify(done);
    } catch (saveError) {
      notify(`${refusal}: ${apiErrorMessage(saveError)}`, 'error', undefined, undefined, undefined, SAVE_TOPIC);
    } finally {
      setBusy(undefined);
    }
  };

  const sample = answer?.sample;
  // One chapter is named once ("Chapter 3, lines 1 to 3"); a range across chapters names both (alignment audit R3SE2-7).
  const rangeOf = (range: NonNullable<typeof sample>): string =>
    range.startChapterId === range.endChapterId
      ? `${titleOf(range.startChapterId)}, ${range.startLine === range.endLine ? `line ${range.startLine}` : `lines ${range.startLine} to ${range.endLine}`}`
      : `${titleOf(range.startChapterId)}, line ${range.startLine} to ${titleOf(range.endChapterId)}, line ${range.endLine}`;
  return (
    <section aria-labelledby="credits-sample-heading" className={CREDITS_SECTION}>
      <h3 id="credits-sample-heading" className={CREDITS_HEADING}>
        Retail sample
      </h3>
      <p style={{ color: 'var(--text-muted)' }}>Up to 5 minutes, and it adds no time to the estimate.</p>
      {answer ? (
        <p aria-live="polite" className="m-0 text-[0.8125rem]">
          {sample
            ? `${rangeOf(sample)} (${plural(sample.words, 'word')}, about ${formatMinutesSeconds(sample.seconds)}).`
            : answer.problem
              ? `The saved sample cannot be shown: ${answer.problem}.`
              : 'No retail sample picked yet.'}
        </p>
      ) : (
        <UnreadLine failed={loadError !== ''} reading="Reading the retail sample…" unread="No retail sample to show." retry={load} fromStart />
      )}
      {chapters.length > 0 && (
        // The chapter takes the row's width and its line a short field beside it, so a chapter's name is not cut while the page has room (XSE2-5).
        <div className={`${CREDITS_FIELDS} grid grid-cols-[minmax(0,1fr)_6rem] gap-3`}>
          <LabelledSelect
            label="Sample starts in"
            value={start.chapterId}
            onChange={(chapterId) => {
              picked.current = true;
              setStart({ chapterId, line: '1' });
            }}
            options={chapterOptions}
          />
          <LabelledSelect
            label="Start line"
            value={start.line}
            onChange={(line) => {
              picked.current = true;
              setStart({ ...start, line });
            }}
            options={lineOptions(byId.get(start.chapterId))}
          />
          <LabelledSelect
            label="Sample ends in"
            value={end.chapterId}
            onChange={(chapterId) => {
              picked.current = true;
              setEnd({ chapterId, line: '1' });
            }}
            options={chapterOptions}
          />
          <LabelledSelect
            label="End line"
            value={end.line}
            onChange={(line) => {
              picked.current = true;
              setEnd({ ...end, line });
            }}
            options={lineOptions(byId.get(end.chapterId))}
          />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          type="button"
          disabledReason={
            chapters.length > 0
              ? ''
              : loadError
                ? 'The chapters could not be read.'
                : answer
                  ? 'There is no chapter to pick a sample from.'
                  : 'Reading the chapters…'
          }
          pending={busy === 'save'}
          disabled={busy !== undefined}
          onClick={() => void save('save', paragraphId(start), paragraphId(end), 'Retail sample saved.', 'The retail sample was not saved')}
        >
          Save sample
        </Button>
        <Button
          variant="secondary"
          type="button"
          pending={busy === 'clear'}
          disabled={busy !== undefined}
          disabledReason={sample || answer?.problem ? '' : answer ? 'There is no sample to clear.' : 'The saved sample has not been read.'}
          onClick={() => void save('clear', '', '', 'Retail sample cleared.', 'The retail sample was not cleared')}
        >
          Clear sample
        </Button>
      </div>
    </section>
  );
}
