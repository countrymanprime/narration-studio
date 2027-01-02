import { useOverlay } from '../../overlay/OverlayProvider';
import { isolatedIfRtl } from '../../visibleText';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GuardedLink, SaveTimeout, withinSaveLimit } from '../../studio/drafts/unsavedDrafts';
import { EnginePanelLink } from '../engine/EnginePanelContext';
import { headingName } from '../../chapterHeading';
import { useApi } from '../../api/ApiContext';
import { apiErrorMessage, reasonSentence } from '../../api/errorMessage';
import { useErrorToast } from '../../hooks/useErrorToast';
import { usePendingAction } from '../../hooks/usePendingAction';
import { UnreadLine } from '../layout/UnreadLine';
import { useReadAgain } from '../layout/useReadAgain';
import { Dialog } from '../primitives/Dialog';
import type {
  EditingRefusalReason,
  EditingSourceChoice,
  EditingState,
  Finding,
  ManuscriptChapter,
  StageSignal,
  StageSignalState,
  StageUnknownCause,
} from '../../types';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { Button } from '../primitives/Button';
import { HIT_AREA } from '../primitives/hitArea';
import { InsetCard } from '../primitives/InsetCard';
import { ProgressBar } from '../primitives/ProgressBar';
import { SlideOver } from '../primitives/SlideOver';
import { StatusBadge, type StatusTone } from '../primitives/StatusBadge';
import { ToggleGroup } from '../primitives/ToggleGroup';
import { type Notify, retryAction } from '../primitives/Toast';
import { ChapterTrackLinkFix } from '../mapping/ChapterTrackLinkFix';
import { formatWhen } from '../production/recordingCheckText';
import { formatAge, SIGNAL_STATE_LABEL } from '../stages/stageText';
import { CleanupAction } from './CleanupAction';
import {
  EDITING_CLASSES,
  EDITING_CLASS_LABEL,
  EDITING_SIGNAL_ID,
  SOURCE_NOTE,
  candidateClass,
  keepUnits,
  type EditingCandidateClass,
} from './editingCheckText';
import { addressPath } from '../../navigation/address';
import { plural, formatCount } from '../../plural';
import { SectionLabel } from '../primitives/SectionLabel';

/** The host's own refusal sentences (src/studio/desktop/internal/editing/service.go), for a reason the mapping prompt
 * below does not already explain in place. */
const NON_MAPPING_REFUSAL: Partial<Record<EditingRefusalReason, string>> = {
  no_project: 'Open a project before checking editing.',
  no_project_file: 'Choose the saved REAPER project file in the audio engine panel first.',
  project_unreadable: 'The saved REAPER project file could not be read. Save it again in REAPER.',
  busy: 'Another editing check is running. Wait for it to finish.',
};

const MAPPING_REFUSALS = new Set<EditingRefusalReason>(['unmapped', 'multiple_tracks', 'mapped_track_missing']);

const POLL_MS = 500;

/** The two analysis sources a narrator can pick per chapter. */
const SOURCE_CHOICE_OPTIONS = [
  { value: 'items', label: 'Track items' },
  { value: 'render', label: 'Rendered file' },
] as const satisfies readonly { value: EditingSourceChoice; label: string }[];

// Why the source chips and "Check editing" are off while the source choice saves.
const SAVING_SOURCE = 'Saving the source choice…';
// The last source choice asked for each chapter, kept past the panel: an older save's message or Retry does nothing once a newer choice was made (#4002).
const latestSourceAsk = new Map<string, number>();

const STATE_TONE: Record<StageSignalState, StatusTone> = { met: 'success', not_met: 'danger', unknown: 'neutral' };

/** The causes that say a check never ran on this chapter's current audio, so the saved-project basis means nothing yet. */
const NO_BASIS_CAUSES = new Set<StageUnknownCause>(['never_analyzed', 'unmapped_track', 'unconfirmed_mapping', 'multiple_tracks']);

/** One row of the results list: one class, or several classes that say the same thing (click and breath, both unvalidated). */
type ResultRow = { classes: EditingCandidateClass[]; signal: StageSignal | undefined; text: string; count: number };

/**
 * The results, one row per editing class (the host's signal, when it is available: only while the chapter is in the Editing stage,
 * src/studio/desktop/internal/stages). Outside the Editing stage the signal is not evaluated at all, so a row falls back to a plain
 * candidate count from the last scan - never a state, since a state this build did not compute is not one it can vouch for. Classes
 * whose rows would read the same (no candidates, the same state and reason) share one row, so the unvalidated click and breath
 * detectors say "not yet validated" once (alignment audit XPR1-27).
 */
function resultRows(signals: StageSignal[] | undefined, candidates: Finding[]): ResultRow[] {
  const rows: ResultRow[] = [];
  for (const cls of EDITING_CLASSES) {
    const signal = signals?.find((entry) => entry.id === EDITING_SIGNAL_ID[cls]);
    const count = candidates.filter((finding) => candidateClass(finding) === cls).length;
    const text = signal ? keepUnits(signal.reason) : count > 0 ? `${plural(count, 'candidate')} from the last scan.` : 'No candidates from the last scan.';
    const same = rows.find((row) => row.count === 0 && count === 0 && row.text === text && row.signal?.state === signal?.state);
    if (same) same.classes.push(cls);
    else rows.push({ classes: [cls], signal, text, count });
  }
  return rows;
}

function rowLabel(classes: EditingCandidateClass[]): string {
  const labels = classes.map((cls, index) => (index === 0 ? EDITING_CLASS_LABEL[cls] : EDITING_CLASS_LABEL[cls].toLowerCase()));
  return labels.length === 1 ? labels[0]! : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
}

/** The results list: one card, one row per class with its verdict badge, the Clean up link on the row that has candidates to hear,
 * and the saved-project basis once under it, only when a check has run (R3PR1-4, R3PR1-5, XPR1-27). */
function Results({
  chapterId,
  signals,
  candidates,
  now,
  running,
  close,
}: {
  chapterId: string;
  signals: StageSignal[] | undefined;
  candidates: Finding[];
  now: number;
  running: boolean;
  close: () => void;
}) {
  const rows = resultRows(signals, candidates);
  const basisSignal = signals?.find((signal) => signal.id === EDITING_SIGNAL_ID.silence);
  const showBasis = basisSignal && !(basisSignal.cause && NO_BASIS_CAUSES.has(basisSignal.cause));
  const age = basisSignal ? formatAge(basisSignal.basis.projectFileModTime, now) : '';
  return (
    <section aria-labelledby="editing-check-results" className="space-y-2">
      <SectionLabel as="h4" id="editing-check-results">
        {running ? 'Previous result' : 'Results'}
      </SectionLabel>
      <InsetCard>
        <ul className="divide-y divide-[var(--border)]">
          {rows.map((row) => (
            <li key={row.classes.join('-')} className="space-y-1 py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{rowLabel(row.classes)}</span>
                {row.signal && <StatusBadge tone={STATE_TONE[row.signal.state]} label={SIGNAL_STATE_LABEL[row.signal.state]} />}
              </div>
              <p>{row.text}</p>
              {row.classes.includes('silence') && row.count > 0 && (
                <p>
                  <GuardedLink
                    className={`font-semibold underline ${HIT_AREA}`}
                    to={addressPath({ page: 'editing', chapter: chapterId, drawer: 'cleanup' })}
                    onNavigate={close}
                  >
                    Clean up in Editing
                  </GuardedLink>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>to hear each candidate and trim, keep or skip it.</span>
                </p>
              )}
            </li>
          ))}
        </ul>
      </InsetCard>
      {rows.every((row) => !row.signal) && <p style={{ color: 'var(--text-muted)' }}>A met or not-met status shows only while this chapter is in Editing.</p>}
      {showBasis && (
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Based on the saved REAPER project, file modified {formatWhen(basisSignal.basis.projectFileModTime)}
          {age && ` (${age})`}.
        </p>
      )}
    </section>
  );
}

/**
 * The editing check panel: a `SlideOver` opened from the Production board's row menu and from the audio engine panel's chapter list. It
 * runs the scan (the host's job, cache-first, with real progress and Cancel), reads the three signals the host computes when the chapter
 * is in the Editing stage, and counts the open candidates of each class. The candidates are heard and decided on the Editing page's
 * Clean up tab, which the panel links to (SN-E9); the item-gain row stays here, as the research mock has none. Analysis never starts
 * on its own: opening the panel only reads what is already known.
 *
 * There is no live event for the scan job (unlike the recording check's `coverage:state`): the panel polls `editingState()` itself while
 * a run for this chapter is going, so the panel stays open with the last scan's counts under the progress bar.
 */
export function EditingCheckPanel({
  chapter,
  notify,
  close,
  size = 'default',
  onBack,
  backLabel = 'Back',
  returnFocus,
}: {
  chapter: ManuscriptChapter;
  notify: Notify;
  close: () => void;
  /** Where focus goes on close when what opened it is gone (the Production row menu's item): the chapter's row. */
  returnFocus?: () => HTMLElement | null;
  /** `wide` when the panel is opened from another wide slide-over (the audio engine panel), so it covers that panel whole instead of
   * cutting its cards in half (alignment audit ENX-10). */
  size?: 'default' | 'wide';
  /** With a parent panel under it: a Back button at the top that closes this panel and shows the parent again. */
  onBack?: () => void;
  backLabel?: string;
}) {
  const api = useApi();
  const action = usePendingAction();
  const [job, setJob] = useState<EditingState>();
  const [refusal, setRefusal] = useState<{ reason: EditingRefusalReason; message: string }>();
  // The dialog that asks for a track link; closed, the refusal still stands until a check answers otherwise.
  const [linkAsked, setLinkAsked] = useState(false);
  const [signals, setSignals] = useState<StageSignal[]>();
  const [candidates, setCandidates] = useState<Finding[]>([]);
  const [candidatesError, setCandidatesError] = useState('');
  const [candidatesRead, setCandidatesRead] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [sourceChoice, setSourceChoice] = useState<EditingSourceChoice>('items');
  const [sourceChoiceError, setSourceChoiceError] = useState('');
  const [jobError, setJobError] = useState('');
  const [sourceReadError, setSourceReadError] = useState('');
  const documentIdRef = useRef<string | undefined>(undefined);
  // The document the links belong to comes from the shared chapter-track state, like the links the unmapped refusal offers (#3413).
  const trackState = useChapterTrackState({ enabled: true, tracks: false });
  const prevPhaseRef = useRef<EditingState['phase'] | undefined>(undefined);
  // A save answers after the panel has gone: what it failed to do is said by name, since no line of the panel can (#4002).
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const loadCandidates = useCallback(async () => {
    try {
      setCandidates(await api.editingCandidates(chapter.id));
      setCandidatesError('');
      setCandidatesRead(true);
    } catch (error) {
      setCandidatesError(apiErrorMessage(error));
    }
  }, [api, chapter.id]);

  const loadSignals = useCallback(async () => {
    try {
      const recommendations = await api.stageRecommendations();
      const own = recommendations.chapters.find((entry) => entry.chapterId === chapter.id);
      setSignals(own?.signals.filter((signal) => signal.id.startsWith('editing.')));
    } catch {
      // The panel still works from candidates and the job alone; a signal-read failure is not blocking.
      setSignals(undefined);
    }
  }, [api, chapter.id]);

  const loadJob = useCallback(
    () =>
      api.editingState().then(
        (next) => {
          setJob(next);
          setJobError('');
        },
        (error: unknown) => setJobError(apiErrorMessage(error)),
      ),
    [api],
  );

  const readSourceChoice = useCallback(
    () =>
      api.editingSourceChoice(chapter.id).then(
        (choice) => {
          setSourceChoice(choice);
          setSourceReadError('');
        },
        // The default (items) stays shown; the choice control still works from there.
        (error: unknown) => setSourceReadError(apiErrorMessage(error)),
      ),
    [api, chapter.id],
  );

  useEffect(() => {
    void loadCandidates();
    void loadSignals();
    void loadJob();
    void readSourceChoice();
  }, [loadCandidates, loadSignals, loadJob, readSourceChoice]);

  const overlay = useOverlay();
  // One message about the source choice per chapter; it goes once a newer choice makes it untrue.
  const sourceTopic = `editing-source:${chapter.id}`;
  const sayNotSaved = (choice: EditingSourceChoice, reason: string, asked: number) => {
    const newest = () => latestSourceAsk.get(chapter.id) === asked;
    if (open.current) setSourceChoiceError(reason);
    else if (newest())
      notify(
        `The source choice of ${isolatedIfRtl(headingName(chapter))} could not be saved: ${reason}`,
        'error',
        retryAction(() => {
          if (newest()) switchSource(choice);
        }),
        undefined,
        undefined,
        sourceTopic,
      );
  };
  const switchSource = (choice: EditingSourceChoice) =>
    void action.run('source', async () => {
      setSourceChoiceError('');
      const asked = (latestSourceAsk.get(chapter.id) ?? 0) + 1;
      latestSourceAsk.set(chapter.id, asked);
      overlay.dismissTopic(sourceTopic);
      const call = api.editingSetSourceChoice(chapter.id, choice);
      try {
        setSourceChoice(await withinSaveLimit(call));
        setSourceReadError('');
        await loadSignals();
      } catch (error) {
        sayNotSaved(choice, error instanceof SaveTimeout ? 'the app did not answer.' : apiErrorMessage(error), asked);
        // Given up on, not stopped: if it lands after all, the chips say what is saved.
        if (error instanceof SaveTimeout)
          call.then(
            (saved) => {
              // A newer ask answered first: read what the host holds now.
              if (asked !== latestSourceAsk.get(chapter.id)) return void readSourceChoice();
              overlay.dismissTopic(sourceTopic);
              setSourceChoice(saved);
              setSourceChoiceError('');
              void loadSignals();
            },
            () => undefined,
          );
      }
    });

  const thisChapterRunning = job?.phase === 'running' && job.chapterId === chapter.id;
  const otherRunning = job?.phase === 'running' && job.chapterId !== chapter.id;

  // Another chapter's run is followed too, so "Check editing" comes back on when it ends (#4002).
  const running = job?.phase === 'running';
  useEffect(() => {
    if (!running) return;
    let active = true;
    const timer = window.setInterval(() => {
      void api.editingState().then(
        (next) => {
          if (!active) return;
          setJob(next);
          setJobError('');
        },
        (error: unknown) => active && setJobError(apiErrorMessage(error)),
      );
    }, POLL_MS);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [api, running]);

  useEffect(() => {
    if (job?.chapterId !== chapter.id) return;
    if (prevPhaseRef.current === 'running' && job.phase !== 'running') {
      void loadCandidates();
      void loadSignals();
    }
    prevPhaseRef.current = job?.phase;
  }, [job, chapter.id, loadCandidates, loadSignals]);

  useEffect(() => {
    if (job?.phase !== 'running') return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, [job?.phase]);

  const start = () =>
    action.run('start', async () => {
      setRefusal(undefined);
      try {
        if (!documentIdRef.current) documentIdRef.current = await trackState.readDocumentId();
        const answer = await api.editingStart(documentIdRef.current, chapter.id, chapter.title);
        if (answer.status === 'refused') {
          setRefusal({ reason: answer.reason, message: answer.message });
          setLinkAsked(true);
        } else setJob(answer.state);
      } catch (error) {
        notify(
          `The check could not be started: ${apiErrorMessage(error)}`,
          'error',
          retryAction(() => void start()),
        );
      }
    });

  const cancel = () =>
    void action.run('cancel', async () => {
      try {
        await api.editingCancel();
        await api.editingState().then(setJob);
      } catch (error) {
        notify(`The check could not be cancelled: ${apiErrorMessage(error)}`, 'error');
      }
    });

  const mappingRefusal = refusal && MAPPING_REFUSALS.has(refusal.reason);
  // The last run's end says nothing of this chapter when it was another's.
  const checked = job?.chapterId === chapter.id && (job.phase === 'complete' || job.phase === 'cancelled' || job.phase === 'failed');
  const stopped = job?.phase === 'cancelled' && job.chapterId === chapter.id;

  // Each failure is an error toast, so nothing in the panel moves; a refusal for want of a track link asks in its own dialog.
  useErrorToast(sourceChoiceError && `The source choice could not be saved: ${sourceChoiceError}`);
  // A failed read is read again by the app, and said with no button if it keeps failing (#5046). While a check runs the poll above is
  // what reads again, and the message says so at once.
  useReadAgain(Boolean(jobError) && !running, loadJob, { name: 'the editing check’s progress', why: jobError });
  useErrorToast(running && jobError ? `Can't tell how the check is going. The app keeps trying. Reason: ${jobError}` : '');
  useReadAgain(Boolean(sourceReadError), readSourceChoice, { name: 'the source choice', why: sourceReadError });
  useErrorToast(refusal && !mappingRefusal ? (NON_MAPPING_REFUSAL[refusal.reason] ?? `The chapter was not checked: ${refusal.message}`) : '');
  const candidatesAgain = useReadAgain(candidatesError !== '', loadCandidates, { name: 'the last check', why: candidatesError });
  // Nothing was read and no signal says more: an empty result would claim there are no candidates.
  const resultsUnread = !candidatesRead && !signals?.length;

  return (
    <SlideOver open title="Editing check" subtitle={headingName(chapter)} size={size} onClose={close} returnFocus={returnFocus}>
      <div className="space-y-4 text-sm">
        {onBack && (
          <Button variant="secondary" size="sm" onClick={onBack}>
            {backLabel}
          </Button>
        )}

        <div className="space-y-2">
          <ToggleGroup
            label="Analysis source"
            look="segmented"
            // While the saved choice is not read no chip looks chosen: the check uses the saved one, which may be the other.
            value={sourceReadError ? '' : sourceChoice}
            onChange={(value) => switchSource(value as EditingSourceChoice)}
            // `''` while idle, so a chip is the same element when the reason arrives and keeps keyboard focus through the save. While any other step
            // (starting or stopping the check) runs a press would be dropped by `usePendingAction`, so the chips say why they are off.
            options={SOURCE_CHOICE_OPTIONS.map((option) => ({
              ...option,
              disabledReason: action.isPending('source') ? SAVING_SOURCE : action.isBusy ? 'Another step is running…' : '',
            }))}
          />
          {/* The note keeps its room while the save says it is running over it, so nothing below moves. */}
          <p className="grid text-xs" style={{ color: 'var(--text-muted)' }}>
            <span className={`[grid-area:1/1] ${action.isPending('source') ? 'invisible' : ''}`}>
              {sourceReadError ? 'The source choice could not be read.' : SOURCE_NOTE[sourceChoice]}
            </span>
            {action.isPending('source') && <span className="[grid-area:1/1]">{SAVING_SOURCE}</span>}
          </p>
        </div>

        {refusal && mappingRefusal && linkAsked && (
          <Dialog
            title="This chapter can’t be checked yet"
            onClose={() => setLinkAsked(false)}
            dismissOnOutsidePress
            actions={null}
            // Its pointer to the engine panel closes the whole check: focus is then handed back where the panel would have handed it.
            returnFocus={returnFocus}
          >
            <div className="mt-3 space-y-3 text-sm">
              <p>{reasonSentence(refusal.message)}</p>
              {refusal.reason === 'multiple_tracks' ? (
                <EnginePanelLink onOpen={close} />
              ) : (
                <ChapterTrackLinkFix
                  chapter={chapter}
                  notify={(text, tone) => (tone ? notify(text, tone) : notify(text))}
                  onNavigate={close}
                  onLinked={() => {
                    setRefusal(undefined);
                    void loadSignals();
                  }}
                />
              )}
            </div>
          </Dialog>
        )}
        {otherRunning && (
          <p role="status" style={{ color: 'var(--text-muted)' }}>
            Another chapter is being checked. Check this one when it finishes.
          </p>
        )}

        {thisChapterRunning && job && (
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <p role="status" className="min-w-0 flex-1">
                {job.message}
              </p>
              <Button variant="secondary" size="sm" replacesPressed onClick={cancel} pending={action.isPending('cancel')}>
                Cancel
              </Button>
            </div>
            <ProgressBar
              label="Editing check progress"
              size="thin"
              value={job.percent}
              running
              valueText={`${job.itemsDone} of ${plural(job.itemsTotal, 'item')}`}
            />
          </div>
        )}

        {!thisChapterRunning && (
          <Button
            onClick={() => void start()}
            pending={action.isPending('start')}
            // Off with a reason, never natively `disabled`: a disabled button inside the hint's wrapper becomes a nameless tab stop. `''` while on.
            // A press while the source choice saves would otherwise be dropped by `usePendingAction` with nothing said.
            disabledReason={otherRunning ? 'Another chapter is being checked.' : action.isPending('source') ? SAVING_SOURCE : ''}
          >
            {checked ? 'Check again' : 'Check editing'}
          </Button>
        )}
        {stopped && job && (
          <p role="status" style={{ color: 'var(--text-muted)' }}>
            Stopped after {formatCount(job.itemsDone)} of {plural(job.itemsTotal, 'item')}. The items already checked are kept for the next check.
          </p>
        )}

        {mappingRefusal ? (
          <p data-unchecked style={{ color: 'var(--text-muted)' }}>
            {reasonSentence(refusal.message)}
          </p>
        ) : resultsUnread ? (
          <UnreadLine
            failed={candidatesError !== ''}
            reading="Reading the last check…"
            unread="The last check could not be read."
            retry={candidatesAgain.press}
          />
        ) : (
          <Results chapterId={chapter.id} signals={signals} candidates={candidates} now={now} running={thisChapterRunning} close={close} />
        )}

        {/* Item gain: its own row, below the results. */}
        {!mappingRefusal && <CleanupAction chapterId={chapter.id} notify={notify} />}
      </div>
    </SlideOver>
  );
}
