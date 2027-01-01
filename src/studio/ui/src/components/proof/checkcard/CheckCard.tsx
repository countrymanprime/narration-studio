import { ignoreKeyRepeat } from '../../primitives/keyRepeat';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CoverageGapReviews, CoverageResult, CoverageState } from '../../../api/contracts/coverage';
import type { Finding } from '../../../api/contracts/findings';
import { describeApiError } from '../../../api/errorMessage';
import { kindColour } from '../../../kinds/kindMap';
import { statusTone } from '../../../kinds/statusTone';
import { usePort } from '../../../ports/usePort';
import { reviewFinding } from '../../../studio/commands/reviewFinding';
import { useJournalOrOwn } from '../../../studio/StudioProvider';
import type { ManuscriptChapter } from '../../../types';
import { useLinkTrack } from '../../connection/useLinkTrack';
import { chapterName } from '../../../chapterName';
import { chapterTrackCountOf } from '../../../api/chapterTrackItems';
import { chapterLink } from '../../chapterTracks/chapterLink';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { WPH } from '../../schedule/estimates';
import { useChosenWph } from '../../schedule/useEffectiveWph';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { CheckRecordingsButton } from '../../recordingcheck/CheckRecordingsButton';
import { Button } from '../../primitives/Button';
import { Dot, StatusBadge, type StatusTone } from '../../primitives/StatusBadge';
import { Icon } from '../../primitives/Icon';
import { IconButton } from '../../primitives/IconButton';
import { Pill } from '../../primitives/Pill';
import { ProgressBar } from '../../primitives/ProgressBar';
import {
  asOfLabel,
  AUDIO_COUNTS,
  CARD_GLYPH,
  CARD_LABEL,
  cardCounts,
  cardFindings,
  cardState,
  cardTally,
  checkSentence,
  estimateLabel,
  hasRecording,
  noRecordingWhy,
  notSavedWhy,
  recordedLabel,
  runningFor,
  SPEECH_COUNTS,
  STALE_TEXT,
  staleWhy,
  unfinishedSentence,
  type CardFinding,
  type CardState,
  type CountKey,
  type ReviewStatus,
} from './cardSelectors';
import { SaveInDawButton, useCanSaveFromApp } from '../../connection/SaveInDawButton';
import { useRowRemoval } from '../../../hooks/useRowRemoval';
import { useSaidLate } from '../../../hooks/useSaidLate';
import { FindingRow } from './FindingRow';
import { addressPath } from '../../../navigation/address';
import { ARRIVE_CLASSES } from '../../primitives/changeHighlight';
import { focusHoldingKeys } from '../../../hooks/focusIsLost';
import { SectionLabel } from '../../primitives/SectionLabel';

const STATE_TONE: Record<CardState, StatusTone> = {
  reading: statusTone('waiting'),
  none: statusTone('not_checked'),
  checking: statusTone('checking'),
  current: statusTone('done'),
  stale: statusTone('stale'),
};
/** A stat's caption, the same as a chip group's. */

const FILTERS: ReadonlyArray<{ key: ReviewStatus; label: string }> = [
  { key: 'todo', label: 'To decide' },
  { key: 'accepted', label: 'Accepted' },
  { key: 'ignored', label: 'Ignored' },
];
const AUDIO_CATEGORIES = ['audio_quality', 'silence_cleanup'] as const;

/** The row a finding's button stands in, made able to take the keyboard. */
function findingRow(button: HTMLElement | undefined): HTMLElement | null {
  const row = button?.closest('li') ?? null;
  row?.setAttribute('tabindex', '-1');
  return row;
}

type Loaded = { chapterId: string; result: CoverageResult; reviews: CoverageGapReviews; audio: Finding[] };

/**
 * The recording check for the chapter in view (research mock: pages/proof/CheckCard.tsx): the check's state, the recorded length against
 * the script estimate, what the check found by category, and its findings with Accept and Ignore. It decides nothing by itself: a run
 * and a load only read. "Check recordings" is the shared button (#2833), which opens the one dialog with this chapter ticked; "Compare with the script" asks the page for
 * its Compare panel (`compare`), and is off when there is nothing recorded to compare.
 */
export function CheckCard({
  chapter,
  compare,
  onLinkChanged,
}: {
  chapter: ManuscriptChapter;
  /** The page offers Compare beside Check recordings (#2822): pressing it opens the Compare panel under the card, which `open` reports. */
  compare?: { onOpen: () => void; open: boolean };
  /** A link was made or checked from the card: the page reads its chapters again. */
  onLinkChanged?: () => void;
}) {
  const layout = useVoiceLayout();
  // The rate Production and the Schedule estimate with, so one chapter has one estimate (#3735).
  const wph = useChosenWph();
  const coverage = usePort('coverage');
  const findings = usePort('findings');
  const journal = useJournalOrOwn();
  const [read, setLoaded] = useState<Loaded>();
  const [run, setRun] = useState<CoverageState>();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<ReviewStatus>('todo');
  const [resolved, setResolved] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const chapterId = chapter.id;
  // Only this chapter's own read: the one of the chapter just left is still in hand for a render.
  const loaded = read?.chapterId === chapterId ? read : undefined;

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    try {
      const [result, reviews, ...audio] = await Promise.all([
        coverage.coverageResult(chapterId),
        coverage.coverageGapReviews(chapterId),
        ...AUDIO_CATEGORIES.map((category) => findings.findingsList({ chapterId, category })),
      ]);
      if (ticket === latest.current) setLoaded({ chapterId, result, reviews, audio: audio.flatMap((page) => page.findings) });
    } catch (cause) {
      if (ticket === latest.current) setError(describeApiError(cause));
    }
  }, [coverage, findings, chapterId]);

  useEffect(() => {
    setLoaded(undefined);
    setResolved({});
    setError('');
    void load();
  }, [load]);

  useEffect(() => {
    let active = true;
    let sawRunning = false;
    const apply = (state: CoverageState) => {
      if (!active) return;
      const mine = runningFor(state, chapterId);
      setRun(mine);
      if (mine) sawRunning = true;
      else if (sawRunning && state.chapterId === chapterId) {
        sawRunning = false;
        void load();
      }
    };
    const unsubscribe = coverage.subscribeCoverage(apply);
    coverage
      .coverageState()
      .then(apply)
      // A failed seed leaves the card on the stored result until the next coverage:state event.
      .catch(() => undefined);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [coverage, chapterId, load]);

  // A check cannot be "up to date" against a recording that is not measured: that result is not shown. An out-of-date one still is, as it says so.
  const shownResult = loaded && (hasRecording(chapter.recordedSeconds) || loaded.result.state !== 'current');
  const stored = shownResult ? loaded.result : undefined;
  const state = cardState(stored, run !== undefined, loaded === undefined && !error);
  // Nothing is said of a read that answers at once; a failed one says why in its own line.
  const unread = loaded === undefined && run === undefined;
  const late = useSaidLate(state === 'reading', chapterId);
  const hasResult = stored?.result !== undefined && (state === 'current' || state === 'stale');
  const all = cardFindings(hasResult ? loaded?.result : undefined, loaded?.reviews ?? {}, hasResult ? (loaded?.audio ?? []) : []);
  const counts = cardCounts(all, hasResult);
  const differences = hasResult ? (loaded?.result.result?.gaps ?? []).length : undefined;
  const tally = cardTally(all);
  const stale = state === 'stale' && loaded ? staleWhy(loaded.result) : undefined;
  const dim = state === 'stale';
  const unfinished = hasResult && loaded ? unfinishedSentence(loaded.result) : undefined;
  const asOf = hasResult && loaded ? asOfLabel(loaded.result) : undefined;
  const listed = state === 'current' && all.length > 0;
  const shown = all.filter((finding) => finding.status === filter);

  const whyNot = !hasRecording(chapter.recordedSeconds)
    ? 'This chapter has no recording to check.'
    : chapter.wordCount <= 0
      ? 'This chapter has no text to check against.'
      : '';

  const linkTrack = useLinkTrack(
    chapter.id,
    chapterName(chapter, 'short'),
    chapter.recordedUnavailable === 'track_missing' ? 'missing' : chapter.recordedUnavailable === 'multiple_tracks' ? 'several' : 'unlinked',
    onLinkChanged,
  );
  // The card's reason is the saved project's. A track REAPER has, read live, is only unsaved: it is not missing.
  const saidMissing = !hasRecording(chapter.recordedSeconds) && chapter.recordedUnavailable === 'track_missing';
  const tracks = useChapterTrackState({ enabled: saidMissing, items: false });
  const canSave = useCanSaveFromApp();
  const unsaved =
    saidMissing && !!tracks.outline && chapterTrackCountOf(tracks.outline.tracks, chapterLink(tracks.mappings, chapter.id).trackGuid) !== undefined;
  const noRecording = !hasRecording(chapter.recordedSeconds) && chapter.recordedUnavailable ? noRecordingWhy(chapter.recordedUnavailable, layout) : undefined;

  // A decided finding leaves the list being looked at: focus goes to the same button on the next one, or to the filter once none is left.
  // With the mouse it goes to the next finding's row, or the page, never a button: Space plays (#4961).
  const accepting = useRowRemoval<HTMLElement>(undefined, 'accept', focusHoldingKeys, undefined, findingRow);
  const ignoring = useRowRemoval(accepting.ref, 'ignore', focusHoldingKeys, undefined, findingRow);
  const decide = async (id: string, action: () => Promise<string | void>) => {
    setBusy(true);
    setError('');
    try {
      const word = await action();
      if (word) setResolved((current) => ({ ...current, [id]: word }));
      await load();
    } catch (cause) {
      setError(describeApiError(cause));
    } finally {
      setBusy(false);
    }
  };
  // A finding the check raised is decided as Proof decides one: one journal entry, so Ctrl+Z and History take it back.
  const decideFinding = async (finding: CardFinding, id: string, status: 'accepted' | 'dismissed', label: string) => {
    // Only a heard finding reaches here, and it always carries its stored finding.
    if (!finding.finding) throw new Error('That finding is no longer on the list.');
    const request = { id, evidenceVersion: finding.finding.evidence_version ?? '', status, note: '' };
    const done = await reviewFinding(journal, findings, finding.finding, request, { label, afterUndo: load });
    if (!done.ok) throw new Error(done.refusal.reason);
  };
  const accept = (id: string) => {
    const finding = all.find((entry) => entry.id === id);
    if (!finding) return;
    void decide(id, async () => {
      if (finding.source === 'gap') {
        await coverage.coverageGapAccept(chapterId, id);
        return finding.suggested;
      }
      await decideFinding(finding, id, 'accepted', 'Accepted a check finding');
      return finding.suggested;
    });
  };
  const ignore = (id: string) => {
    const finding = all.find((entry) => entry.id === id);
    if (!finding) return;
    void decide(id, async () => {
      if (finding.source === 'gap') await coverage.coverageGapIgnore(chapterId, id);
      else await decideFinding(finding, id, 'dismissed', 'Ignored a check finding');
    });
  };

  const group = (label: string, entries: ReadonlyArray<{ key: CountKey; label: string }>) => (
    <div className={`flex flex-col gap-1.5 ${dim ? 'text-[var(--text-muted)]' : ''}`}>
      <SectionLabel>{label}</SectionLabel>
      <ul className="flex flex-wrap gap-2">
        {entries.map((entry) => (
          <li
            key={entry.key}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] px-2.5 py-0.5 text-sm"
            data-count={entry.key}
          >
            <Dot color={`var(${kindColour(entry.key).line})`} />
            {entry.label}
            {/* Unread, the figure's place stays blank: "—" says there is no result. */}
            <b className="min-w-[1ch] font-mono">{counts ? counts[entry.key] : unread ? '\u00a0' : '—'}</b>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <section
      ref={accepting.ref}
      aria-label="Recording check"
      data-check-state={state}
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-4"
    >
      <div className="flex flex-wrap items-center gap-3">
        <SectionLabel as="h3">Recording check</SectionLabel>
        {(!unread || late) && <StatusBadge tone={STATE_TONE[state]} label={CARD_LABEL[state]} icon={CARD_GLYPH[state]} />}
        <span className="flex-1" />
        {listed && (
          <IconButton label={open ? 'Hide the findings' : 'Show the findings'} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <Icon name={open ? 'previous' : 'next'} />
          </IconButton>
        )}
        {state === 'checking' ? (
          // The dialog's verb for the same action (alignment audit R3PF-8).
          <Button variant="secondary" onClick={() => void coverage.coverageCancel()}>
            Stop checking
          </Button>
        ) : (
          // The one Check recordings (#2833): its label and its DAW gate are shared; the chapter's own reasons are this card's.
          <CheckRecordingsButton
            chapterIds={[chapterId]}
            primary={state !== 'current' && !unread}
            reason={whyNot || undefined}
            describedBy={whyNot ? 'check-why-not' : undefined}
          />
        )}
        {compare && (
          <Button
            variant="secondary"
            aria-expanded={compare.open}
            disabled={!hasRecording(chapter.recordedSeconds)}
            aria-describedby={whyNot ? 'check-why-not' : undefined}
            onClick={compare.onOpen}
          >
            Compare with the script
          </Button>
        )}
      </div>
      {whyNot && state !== 'checking' && (
        <p id="check-why-not" className="text-sm text-[var(--text-muted)]">
          {whyNot}
          {noRecording ? (
            <>
              {' '}
              <span>{unsaved ? notSavedWhy(layout, canSave) : noRecording.text}</span>
              {noRecording.engine && !unsaved ? <> {linkTrack.button}</> : null}
            </>
          ) : null}
        </p>
      )}
      {/* Beside the sentence, not in it: the sentence is the check button's description. */}
      {whyNot && unsaved && noRecording && state !== 'checking' && (
        <div>
          <SaveInDawButton />
        </div>
      )}
      {/* Three captioned stats on one row, the third the last check's result, its first line level with the figures beside it (alignment
          audit R3PF-3); at a narrow width the two figures share a row and the result goes under them (XPF-17). */}
      <div className={`grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-[auto_auto_1fr] ${dim ? 'text-[var(--text-muted)]' : ''}`}>
        <div className="flex flex-col gap-0.5">
          <SectionLabel>Recorded</SectionLabel>
          <b className="font-mono text-xl" data-cc-recorded>
            {recordedLabel(chapter.recordedSeconds)}
          </b>
        </div>
        <div className="flex flex-col gap-0.5">
          <SectionLabel>Script estimate</SectionLabel>
          <b
            className="font-mono text-xl"
            data-cc-estimate
            // No title until there is a figure to say it of.
            title={wph === undefined ? undefined : `Estimated from the word count at ${wph === WPH ? 'the standard rate' : 'your measured pace'}`}
          >
            {estimateLabel(chapter.wordCount, wph)}
          </b>
        </div>
        <div className="col-span-2 flex min-w-0 flex-col gap-0.5 text-sm sm:col-span-1">
          <SectionLabel>Last check</SectionLabel>
          {/* Two lines' room, the usual answer's ("Checked against the script…", "As of last save…"), so what is below does not move when it comes. */}
          <div className="flex min-h-11 min-w-0 flex-col gap-1">
            {late && <span className="text-[var(--text-muted)]">{CARD_LABEL.reading}</span>}
            {state === 'none' && !unread && <span>Not checked yet</span>}
            {state === 'checking' && run && (
              <>
                <span>Checking the recording against the script…</span>
                <div className="flex items-center gap-2.5">
                  <ProgressBar className="flex-1" label="Checking" value={run.percent} running />
                  <span className="font-mono text-[var(--text-muted)]">{Math.round(run.percent)}%</span>
                </div>
              </>
            )}
            {differences !== undefined && <span data-cc-sentence>{checkSentence(differences)}</span>}
            {unfinished && <span data-cc-unfinished>{unfinished}</span>}
            {asOf && (
              <span className="text-[var(--text-muted)]" data-cc-asof>
                {asOf}
              </span>
            )}
          </div>
        </div>
      </div>
      {stale && (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-[var(--radius-button)] border border-[var(--warn)] bg-[var(--warn-soft)] px-3 py-2 text-sm text-[var(--warn-text)] ${ARRIVE_CLASSES}`}
          data-stale={stale}
        >
          <span aria-hidden="true">{CARD_GLYPH.stale}</span> {STALE_TEXT[stale]}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--danger-text)]">
          {error}
        </p>
      )}
      {/* Side by side when they fit, so the card has no half-empty right side (alignment audit XPF-16). */}
      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {group('Against the script', SPEECH_COUNTS)}
        {group('In the audio', AUDIO_COUNTS)}
      </div>
      {listed && open && (
        <div className="flex flex-col gap-2" data-findings>
          <div className="flex flex-wrap items-center gap-2">
            <b>Check findings · {all.length}</b>
            <div role="group" aria-label="Filter findings" data-row-add onKeyDownCapture={ignoreKeyRepeat} className="flex gap-1.5">
              {FILTERS.map(({ key, label }) => (
                <Pill key={key} label={`${label} ${tally[key]}`} active={filter === key} onClick={() => setFilter(key)} />
              ))}
            </div>
          </div>
          {shown.length > 0 ? (
            <ul>
              {shown.map((finding) => (
                <FindingRow
                  key={finding.id}
                  finding={finding}
                  resolved={resolved[finding.id]}
                  busy={busy}
                  {...(finding.paragraphId && !finding.noEditing
                    ? { editing: addressPath({ page: 'editing', chapter: chapterId, passage: finding.paragraphId }) }
                    : {})}
                  onAccept={(event) => {
                    ignoring.forget();
                    accepting.remove(event, () => accept(finding.id));
                  }}
                  onIgnore={(event) => {
                    accepting.forget();
                    ignoring.remove(event, () => ignore(finding.id));
                  }}
                />
              ))}
            </ul>
          ) : (
            <span className="text-sm text-[var(--text-muted)]">Nothing here.</span>
          )}
        </div>
      )}
      {linkTrack.dialog}
    </section>
  );
}
