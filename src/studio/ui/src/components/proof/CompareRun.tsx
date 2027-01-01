import { useErrorToast } from '../../hooks/useErrorToast';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { useReadsMessage, useToldRead } from '../storybible/useToldRead';
import { apiErrorMessage, describeApiError, readableFailure } from '../../api/errorMessage';
import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faFileExport, faPlay, faRotateLeft, faTriangleExclamation, faWandMagicSparkles } from '@fortawesome/free-solid-svg-icons';
import type { TranscriptState, TranscriptStartResult, WhisperInstallJob } from '../../types';
import { isTranscriptActive } from '../../state';
import { useApi } from '../../api/ApiContext';
import { useAssetInstall } from '../../hooks/useAssetInstall';
import { usePendingAction } from '../../hooks/usePendingAction';
import { dawCapabilityGate } from '../../dawAvailability';
import { useCapability } from '../../useCapability';
import { useDawKind } from '../../useDawKind';
import { AssetFacts } from '../assets/AssetFacts';
import { AssetInstallPrompt } from '../assets/AssetInstallPrompt';
import { Button } from '../primitives/Button';
import { CapabilityGate, type CapabilityEntry } from '../primitives/CapabilityGate';
import { ConfirmDialog } from '../primitives/ConfirmDialog';
import { IconButton } from '../primitives/IconButton';
import { Panel } from '../primitives/Panel';
import { ProgressBar } from '../primitives/ProgressBar';
import { SectionLabel } from '../primitives/SectionLabel';
import { ToggleGroup } from '../primitives/ToggleGroup';
import { TagInput } from '../primitives/TagInput';
import { Tooltip, TooltipTarget } from '../primitives/Tooltip';
import { hasHint, splitHintTerms, suggestionMessage } from './hints';
import { choiceLabel } from '../settings/data/values';
import { rowOf } from '../settings/registry/rows';
import { ProofOptions } from './proofOptions/ProofOptions';
import type { Notify } from '../primitives/Toast';
import { ARRIVE_CLASSES } from '../primitives/changeHighlight';
import { clock } from '../../clock';
import { plural, pluralWord, formatCount } from '../../plural';
import { focusIsLost } from '../../hooks/focusIsLost';

/** After a Retry that worked the keyboard is in the box a term is typed in, where Enter with nothing typed does nothing. */
const focusTerm = focusWhatCameIn({ within: '[data-after-retry]' });

const READING_HINTS = 'Reading the saved hints…';

/** The host rejects with its error text as a plain string; an Error carries it in `message`. */
const errorText = apiErrorMessage;

type ModelOption = { value: string; label: string; caption: string };
const MODEL_OPTIONS: ModelOption[] = [
  { value: 'tiny', label: 'Tiny', caption: 'Fastest · rough accuracy · ~1 GB RAM' },
  { value: 'small', label: 'Small', caption: 'Balanced speed and accuracy · ~2 GB RAM' },
  { value: 'medium', label: 'Medium', caption: 'More accurate, slower · ~5 GB RAM' },
  { value: 'large-v3-turbo', label: 'Turbo', caption: "Distilled from Large - close to its accuracy, closer to Medium's speed · ~6 GB RAM" },
  { value: 'large-v3', label: 'Large', caption: 'Best accuracy, slowest · ~10 GB RAM' },
];
// Each worker loads a separate full copy of the model, so bigger models allow fewer.
const WORKER_LIMITS: Record<string, string[]> = {
  tiny: ['Auto', '1', '2', '4'],
  small: ['Auto', '1', '2', '4'],
  medium: ['Auto', '1', '2'],
  'large-v3-turbo': ['Auto', '1', '2'],
  'large-v3': ['1'],
};
/** The host's TranscriptCompare settings that belong to a run: the chunk length it starts with and the colours its REAPER markers get. The model is chosen in Settings. */
const COMPARE_OPTION_KEYS = ['chunk_seconds', 'color_misread', 'color_skipped', 'color_extra'] as const;

/** The chunk lengths, in seconds, and their words: the ones Settings offers for Compare piece length, so the two never name a length apart. */
const CHUNK_ROW = rowOf('stt.compareChunk');
const CHUNK_OPTIONS = Object.keys(CHUNK_ROW?.options ?? {});
const chunkWord = (seconds: string) => choiceLabel(CHUNK_ROW, seconds);
const LOG_VERBOSITY_OPTIONS = ['Quiet', 'Normal', 'Verbose'].map((mode) => ({ value: mode, label: mode }));
const CHUNK_LIMIT_INDEX: Record<string, number> = { tiny: 3, small: 3, medium: 2, 'large-v3-turbo': 2, 'large-v3': 1 };
const CHUNK_LENGTH_TOOLTIP = [
  'Shorter pieces transcribe in parallel faster but can split a sentence across a boundary.',
  'Longer pieces on a big model risk running out of memory, so the range is capped by the model you pick.',
].join(' ');
const modelLabel = (value: string) => MODEL_OPTIONS.find((option) => option.value === value)?.label ?? value;

/** How often the "may have changed" hint re-asks REAPER for its edit count while results are shown. The edit event (`daw_project_edited`) carries every change; this slow check is only the backstop for one that was lost. */
const PROJECT_STATE_BACKSTOP_MS = 300_000;
// A check that failed is asked again after these (the edits made before the results opened are not announced again).
const RETRY_AFTER_MS = [5_000, 30_000];
// A check REAPER has not answered by then is treated as a failed one.
const UNANSWERED_AFTER_MS = 20_000;

/** Whether "Start comparison" can run, and why not: the run
 * needs a linked REAPER project file and the DAW port's `review` capability
 * (dawport.ReviewSession). */
function startCapability(dawFileLinked: boolean, review: CapabilityEntry, audacity: boolean): CapabilityEntry {
  if (!dawFileLinked) {
    const message = audacity
      ? 'Link the Audacity project to start a comparison: open Settings, Recording & DAW, and link the open project.'
      : 'Link a REAPER project (.rpp) file to start a comparison.';
    return { level: 'supported', available: false, message };
  }
  const gate = dawCapabilityGate({ manuscript: false, dawFile: false }, review);
  return gate.disabled ? { ...review, available: false, message: gate.reason } : { ...review, available: true };
}

/** The run's three steps, in order (the strip in the card's header). */
const COMPARE_STEPS = [
  { value: 'setup', label: 'Setup' },
  { value: 'running', label: 'Running' },
  { value: 'results', label: 'Results' },
] as const;

/**
 * The chapter view's compare run: Transcript Compare's setup
 * (model, chunk length, workers, vocabulary hints), its live progress and the first-use Whisper download, moved here
 * from the retired Proofing page and run against this chapter. It shows the run's summary (how many discrepancies are this
 * chapter's), Export markers and New comparison; the discrepancies were flags in the chapter workspace, which the Editing page
 * replaced (SN-E9).
 */
export function CompareRun({
  chapterTitle,
  state,
  notify,
  dawFileLinked,
  lastCompleted,
  reviewingLast,
  onReviewLast,
  onCloseLast,
  foundHere,
}: {
  chapterTitle: string;
  /** The app-wide Transcript Compare state (one run at a time, from the host's transcript event). */
  state: TranscriptState;
  notify: Notify;
  /** Starting a comparison and exporting markers need a linked DAW
   * project file; reviewing an already-completed comparison does not. */
  dawFileLinked: boolean;
  lastCompleted?: TranscriptState;
  /** True while the page shows the last completed comparison's results rather than a live run's. */
  reviewingLast: boolean;
  onReviewLast: () => void;
  onCloseLast: () => void;
  /** How many of the results' discrepancies belong to this chapter. */
  foundHere: number;
}) {
  const api = useApi();
  // The DAW's name in the sentences about the audio and the markers: REAPER until the capabilities say Audacity.
  const dawName = useDawKind() === 'Audacity' ? 'Audacity' : 'REAPER';
  const reviewCapability = useCapability('review');
  const [model, setModel] = useState('small');
  const [chunkIndex, setChunkIndex] = useState(1);
  const [workers, setWorkers] = useState('Auto');
  const [acceptedHints, setAcceptedHints] = useState<string[]>([]);
  const [pendingHints, setPendingHints] = useState<string[]>([]);
  // The suggestion request is asynchronous: read the lists as they are when it resolves, not as they were at the click.
  const hintsRef = useRef({ accepted: acceptedHints, pending: pendingHints });
  hintsRef.current = { accepted: acceptedHints, pending: pendingHints };
  const [logVerbosity, setLogVerbosity] = useState<'Quiet' | 'Normal' | 'Verbose'>('Normal');
  const [whisperPrompt, setWhisperPrompt] = useState<Extract<TranscriptStartResult, { status: 'asset_required' }>>();
  // The model download: the shared install-poll hook. Success carries on with the comparison the narrator asked for.
  const whisperInstall = useAssetInstall<WhisperInstallJob>({
    start: () => {
      if (!whisperPrompt) return Promise.reject(new Error('Start a comparison first.'));
      return api.whisperInstall(whisperPrompt.model.id);
    },
    state: (jobId) => api.whisperInstallState(jobId),
    cancel: (jobId) => api.whisperInstallCancel(jobId),
    onSuccess: async () => {
      const title = pendingChapterTitle;
      setWhisperPrompt(undefined);
      notify('Transcription model installed.');
      await start(title);
    },
  });
  const [pendingChapterTitle, setPendingChapterTitle] = useState<string>();
  const running = isTranscriptActive(state.phase);
  // Cancel is answered by the next state event, which can be a moment away: the button says it was heard and a second press does nothing.
  const stopping = usePendingAction();
  const cancelComparison = () =>
    stopping.run('cancel', async () => {
      try {
        await api.transcriptCancel();
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });

  // Until the saved hints are in, none can be added: a save writes the whole list, so it would replace what was not read.
  const [hintsRead, setHintsRead] = useState(false);
  const hintsKnown = useRef(hintsRead);
  hintsKnown.current = hintsRead;
  const readHints = () => api.transcriptHints();
  const newHintsOut = useRef<Promise<void>>(undefined);
  const savedHints = useToldRead({
    what: 'The saved vocabulary hints',
    // Never while a new list is being saved: its answer would be neither the old list nor the new one.
    ask: () => (newHintsOut.current ? newHintsOut.current.then(readHints) : readHints()),
    show: (saved) => {
      if (hintsRead) return;
      setAcceptedHints(saved);
      setHintsRead(true);
    },
  });
  const hintsUnread = !hintsRead && savedHints.again.unread;
  const hintsOff = hintsRead ? undefined : hintsUnread ? 'The saved hints could not be read, so none can be added.' : READING_HINTS;
  // Why a new list was not saved. It takes the place of the read's message, so a short window does not hide it behind that one; it goes once the hints are
  // known, and gives way when a Retry has answered.
  const [notSaved, setNotSaved] = useState('');
  const sayNotSaved = useErrorToast(hintsUnread && notSaved ? `The new hints list was not saved: ${notSaved}` : '');
  const unreadHints = hintsUnread ? [savedHints.again] : [];
  const askAgain = useReadsMessage(notSaved ? [] : unreadHints, 'the comparison', notSaved ? unreadHints : []);
  const readHintsAgain = () => askAgain()?.then(() => setNotSaved(''));
  // The way past a file that cannot be read: an empty list, saved after a question. The host sets the old file aside first.
  // Each question has its number, and 0 is none: a late answer closes only the question it was given in.
  const [newHintsQuestion, setNewHintsQuestion] = useState(0);
  const newHintsAsked = useRef(0);
  // Closed only after the button that asked has gone, or the keyboard would be handed back to that button and lost with it.
  useEffect(() => {
    if (!hintsUnread) setNewHintsQuestion(0);
  }, [hintsUnread]);
  const newHints = usePendingAction();
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => void (onPage.current = false);
  }, []);
  const startNewHints = (question: number) =>
    newHints.run(String(question), async () => {
      // The host keeps a copy only of a file it cannot read, so a list that can be read by now is shown, never replaced.
      const saved = await readHints().catch(() => undefined);
      // The panel is gone, and the project may be another; or a Retry has read the list meanwhile: nothing is written.
      if (!onPage.current || hintsKnown.current) return;
      try {
        if (saved === undefined) {
          const out = api.transcriptSaveHints([]);
          newHintsOut.current = out.catch(() => undefined);
          await out;
        }
      } catch (error) {
        setNotSaved(readableFailure(error, 'The host gave no reason.'));
        sayNotSaved();
        setNewHintsQuestion((now) => (now === question ? 0 : now));
        return;
      } finally {
        newHintsOut.current = undefined;
      }
      if (!onPage.current) return;
      // A Retry sent before this save has read the old list meanwhile: what the page shows stays, and is saved over the empty list.
      if (hintsKnown.current) return void saveHints(hintsRef.current.accepted);
      setAcceptedHints(saved ?? []);
      setHintsRead(true);
      if (saved) notify('The saved hints could be read after all, so they were kept.');
    });
  const { read: readSavedHints } = savedHints;
  useEffect(() => void readSavedHints(), [api, readSavedHints]);
  useEffect(() => {
    (async () => {
      try {
        const settings = await api.settingsForScope('project');
        const fields = settings.TranscriptCompare || [];
        const modelSetting = fields.find((field) => field.key === 'model_size');
        const chunkSetting = fields.find((field) => field.key === 'chunk_seconds');
        if (modelSetting?.effectiveValue) setModel(modelSetting.effectiveValue);
        const index = CHUNK_OPTIONS.indexOf(chunkSetting?.effectiveValue ?? '');
        // The stored model may not allow the stored chunk (Settings offers both on their own): start on the longest it does allow, as choosing the model in this panel would.
        const allowed = CHUNK_LIMIT_INDEX[modelSetting?.effectiveValue ?? ''] ?? CHUNK_OPTIONS.length - 1;
        if (index >= 0) setChunkIndex(Math.min(index, allowed));
        else if (chunkSetting?.effectiveValue)
          notify(
            `The piece length in Settings, ${chunkWord(chunkSetting.effectiveValue)}, is not one this panel offers; starting on ${chunkWord(CHUNK_OPTIONS[1])}.`,
          );
      } catch {
        /* defaults remain usable */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per api; a new `notify` must not re-read the settings.
  }, [api]);

  const selectModel = (value: string) => {
    setModel(value);
    if (!WORKER_LIMITS[value].includes(workers)) {
      const previous = workers;
      setWorkers(WORKER_LIMITS[value][0]);
      notify(`Transcriptions at once adjusted to ${WORKER_LIMITS[value][0]} — ${modelLabel(value)} doesn't support ${previous}.`);
    }
    const maxIndex = CHUNK_LIMIT_INDEX[value];
    if (chunkIndex > maxIndex) {
      const previous = chunkWord(CHUNK_OPTIONS[chunkIndex]);
      setChunkIndex(maxIndex);
      notify(`Piece length adjusted to ${chunkWord(CHUNK_OPTIONS[maxIndex])} — ${modelLabel(value)} doesn't support ${previous}.`);
    }
  };

  const saveHints = async (next: string[]) => {
    setAcceptedHints(next);
    try {
      await api.transcriptSaveHints(next);
    } catch (error) {
      notify(describeApiError(error), 'error');
    }
  };
  const acceptHint = (term: string) => {
    setPendingHints((current) => current.filter((item) => item.toLowerCase() !== term.toLowerCase()));
    if (!hasHint(acceptedHints, term)) void saveHints([...acceptedHints, term]);
  };
  const removeHint = (term: string) => void saveHints(acceptedHints.filter((item) => item !== term));
  const addManualHint = (text: string) => {
    const terms = splitHintTerms(text);
    const next = terms.reduce((hints, term) => (hasHint(hints, term) ? hints : [...hints, term]), acceptedHints);
    if (next.length > acceptedHints.length) void saveHints(next);
  };
  const suggestHints = async () => {
    try {
      const { terms, found } = await api.transcriptSuggestHints();
      const fresh = terms.filter((term) => !hasHint(hintsRef.current.accepted, term));
      const added = fresh.filter((term) => !hasHint(hintsRef.current.pending, term));
      setPendingHints((current) => [...current, ...added.filter((term) => !hasHint(current, term))]);
      notify(suggestionMessage(found, fresh.length, added.length));
    } catch (error) {
      notify(errorText(error), 'error');
    }
  };

  // One start or export at a time (#3318): the state event that changes the phase can be a moment behind the answer, and a second press
  // would ask the host again.
  const acting = usePendingAction();
  const startKey = (title: string | undefined) => `start:${title}`;
  // The chapter view names its own chapter, so the host never has to guess it from the track name.
  const startNow = async (title: string | undefined) => {
    try {
      const result = await api.transcriptStart({
        model,
        chunk: CHUNK_OPTIONS[chunkIndex],
        workers,
        hints: acceptedHints.join(', '),
        chapterTitle: title,
      });
      if (result.status === 'asset_required') {
        whisperInstall.reset();
        setWhisperPrompt(result);
        setPendingChapterTitle(title);
      }
    } catch (error) {
      notify(describeApiError(error), 'error');
    }
  };
  const start = (title: string | undefined = chapterTitle) => acting.run(startKey(title), () => startNow(title));
  const exportMarkers = () =>
    acting.run('export', async () => {
      try {
        await api.transcriptExportMarkers();
        notify(`Exporting ${plural(pendingMarkers, 'marker')} to ${dawName}…`);
      } catch (error) {
        notify(describeApiError(error), 'error');
      }
    });
  const closeWhisperPrompt = () => {
    setWhisperPrompt(undefined);
    whisperInstall.reset();
  };

  const showingResults = state.phase === 'success' || reviewingLast;
  const results = reviewingLast && lastCompleted ? lastCompleted : state;
  const canExportMarkers = !reviewingLast && dawFileLinked;
  const pendingMarkers = results.rows.filter((row) => (row.markerState ?? 'pending') === 'pending').length;
  const exporting = results.markerExport.phase === 'exporting';
  const closeResults = () => {
    if (reviewingLast) onCloseLast();
    else void api.transcriptReset().catch((error) => notify(describeApiError(error), 'error'));
  };

  // "Changed since comparison": REAPER's own edit counter, heard from the host's `daw_project_edited` event (one check when the results open, and a
  // slow backstop) only while results are shown, against the count the comparison started from
  // (results.projectChangeCount). The counter is only meaningful within one REAPER session of the project — it resets
  // when the project is reopened — so this is worded as "may have changed", never certainty, and nothing here ever
  // re-runs the comparison. No baseline (an older or offline comparison) means no check is made and no label shown.
  const compareBaseline = results.projectChangeCount;
  const [projectMayHaveChanged, setProjectMayHaveChanged] = useState(false);
  useEffect(() => {
    // Nothing is claimed until this baseline has been compared with REAPER's count (the note of an earlier baseline is not this one's).
    setProjectMayHaveChanged(false);
    if (!showingResults || compareBaseline === undefined) return;
    let active = true;
    let timer: number | undefined;
    let unanswered: number | undefined;
    let attempt = 0;
    let asked = false;
    let latest = 0;
    // The highest count heard for this baseline: counts only rise while one project stays open, so a lower one that is not below the baseline was read before an
    // edit already heard and is stale. A count below the baseline is not: the counter was reset (the project was reopened) or another project is open, which
    // "may have changed" says.
    let highest = -1;
    // Once another project was opened, a count that equals the baseline says nothing (#3583): the note stays.
    let elsewhere = false;
    // The counter is compared with the baseline wherever it was heard: in a read's answer, or in an edit the host announced. The newest comparison asked is the one that counts.
    const compare = (count: number) => {
      if (!active || (count < highest && count >= compareBaseline)) return;
      highest = count;
      const mine = ++latest;
      void api
        .projectStateChangedSince(count, compareBaseline)
        .then(({ changed }) => {
          if (active && mine === latest) setProjectMayHaveChanged(changed || elsewhere);
        })
        .catch(() => {});
    };
    // The edits made before the results opened are not announced again, so the check made now is their only source: a check that fails, whose answer is an
    // error, or that is not answered in time is asked again soon (5 s, 30 s) before it is left to the backstop. The host reports a failure twice (an error
    // state and a rejected call): one retry is waiting at a time, so the two count once.
    const askAgain = () => {
      window.clearTimeout(unanswered);
      if (!active || timer !== undefined || attempt >= RETRY_AFTER_MS.length) return;
      timer = window.setTimeout(check, RETRY_AFTER_MS[attempt++]);
    };
    function check() {
      window.clearTimeout(timer);
      timer = undefined;
      asked = true;
      window.clearTimeout(unanswered);
      unanswered = window.setTimeout(askAgain, UNANSWERED_AFTER_MS);
      void api.projectStateCheck().catch(askAgain);
    }
    // What the state replays when it is subscribed to (a check from before these results opened) is not this opening's answer: only what comes after its own check counts.
    const unsubscribe = api.subscribeProjectState((update) => {
      if (!active || !asked) return;
      if (update.phase === 'error') return askAgain();
      if (update.phase !== 'success' || update.changeCount === undefined) return;
      // An answer, however late, ends the wait: the retry it queued is not needed.
      window.clearTimeout(unanswered);
      window.clearTimeout(timer);
      timer = undefined;
      attempt = 0;
      compare(update.changeCount);
    });
    const unsubscribeEdits = api.subscribeDawProjectEdited((edit) => {
      if (!edit.projectChanged) return compare(edit.changeCount);
      elsewhere = true;
      setProjectMayHaveChanged(true);
    });
    check();
    const backstop = window.setInterval(check, PROJECT_STATE_BACKSTOP_MS);
    return () => {
      active = false;
      unsubscribe();
      unsubscribeEdits();
      window.clearTimeout(timer);
      window.clearTimeout(unanswered);
      window.clearInterval(backstop);
    };
  }, [api, showingResults, compareBaseline]);

  const exportHint = !canExportMarkers
    ? `Marker export is available only for results from this active ${dawName} session`
    : pendingMarkers === 0
      ? 'No new markers are ready to export'
      : `Export ${formatCount(pendingMarkers)} new ${pluralWord(pendingMarkers, 'marker')} to ${dawName}`;
  const exportBlocked = !canExportMarkers || pendingMarkers === 0;
  const gate = startCapability(dawFileLinked, reviewCapability, dawName === 'Audacity');
  const phase = showingResults ? 'results' : state.phase === 'need_chapter' ? 'chapter' : running ? 'running' : 'setup';
  // A phase takes its buttons with it. If the block being replaced still held focus, it goes to the block that took its place, which holds
  // its keys, so nothing is pressed or decided by the next one (#4513). Once focus or a press has gone elsewhere, a comparison that finishes
  // minutes later moves nothing.
  const phaseBlock = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const shownPhase = useRef(phase);
  useEffect(() => {
    if (shownPhase.current === phase) return;
    shownPhase.current = phase;
    if (held.current && focusIsLost()) phaseBlock.current?.focus({ preventScroll: true });
  }, [phase]);
  useEffect(() => {
    const gone = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      // A press on a button of the block stays with it; a press anywhere else, bare parts of the block included, leaves it.
      if (phaseBlock.current?.contains(event.target) && (event.type === 'focusin' || event.target.closest('button'))) return;
      held.current = false;
    };
    document.addEventListener('focusin', gone);
    document.addEventListener('pointerdown', gone, true);
    return () => {
      document.removeEventListener('focusin', gone);
      document.removeEventListener('pointerdown', gone, true);
    };
  }, []);
  // The block holds the page's keys only while it has focus itself; the buttons inside pass them through as before.
  const phaseProps = {
    ref: phaseBlock,
    tabIndex: -1,
    onFocus: (event: FocusEvent<HTMLDivElement>) => {
      held.current = true;
      if (event.target === event.currentTarget) event.currentTarget.setAttribute('data-owns-keys', '');
    },
    onBlur: (event: FocusEvent<HTMLDivElement>) => event.currentTarget.removeAttribute('data-owns-keys'),
    // Space on the block would scroll the page, and the block with it, out of sight.
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === ' ' && event.target === event.currentTarget) event.preventDefault();
    },
  };
  return (
    <Panel
      title="Compare the recording with the script"
      actions={
        // The step strip reports the phase; it is not a choice, so it is drawn as numbered steps, not as a segmented toggle a narrator
        // would try to press (alignment audit XPC-14), 28 px so the header keeps every card's height (R3PC-3). The current step is a filled
        // box with the button radius, not a pill: a pill reads as a status badge (badgeShapes.test.ts).
        <ol aria-label="Comparison progress" className="m-0 flex list-none items-center gap-1 p-0">
          {COMPARE_STEPS.map((step, index) => {
            const current = step.value === phase || (phase === 'chapter' && step.value === 'setup');
            return (
              <li
                key={step.value}
                aria-current={current ? 'step' : undefined}
                className={`flex h-7 items-center gap-1.5 rounded-[var(--radius-button)] px-2.5 font-['Barlow_Condensed',sans-serif] text-[0.8rem] font-semibold tracking-[var(--tracking-button)] whitespace-nowrap uppercase ${current ? 'bg-[var(--accent)] text-[var(--accent-contrast)]' : 'text-[var(--text-muted)]'}`}
              >
                <span aria-hidden="true">{index + 1}</span>
                {step.label}
              </li>
            );
          })}
        </ol>
      }
    >
      {phase === 'setup' && (
        <div {...phaseProps} className="space-y-4">
          {/* Each group as wide as its buttons, side by side while they fit, so the model row never wraps beside half-empty columns (XPC-1). */}
          <div className="flex flex-wrap gap-x-8 gap-y-4">
            <div className="max-w-full min-w-0">
              <span className="text-[0.82rem] font-medium text-[var(--text-muted)]">
                Transcription model
                <Tooltip text="Bigger models catch more misreads, but run slower and use more memory" />
              </span>
              <ToggleGroup
                label="Transcription model"
                className="mt-1.5 flex-wrap gap-1.5"
                value={model}
                onChange={selectModel}
                options={MODEL_OPTIONS.map((option) => ({ value: option.value, label: option.label, title: option.caption }))}
              />
            </div>
            <div className="max-w-full min-w-0">
              <span className="text-[0.82rem] font-medium text-[var(--text-muted)]">
                Piece length
                <Tooltip text={CHUNK_LENGTH_TOOLTIP} />
              </span>
              <ToggleGroup
                label="Piece length"
                className="mt-1.5 flex-wrap gap-1.5"
                value={CHUNK_OPTIONS[chunkIndex]}
                onChange={(seconds) => setChunkIndex(CHUNK_OPTIONS.indexOf(seconds))}
                options={CHUNK_OPTIONS.map((seconds, index) => ({
                  value: seconds,
                  label: chunkWord(seconds),
                  disabled: index > CHUNK_LIMIT_INDEX[model],
                  title: index > CHUNK_LIMIT_INDEX[model] ? `Not available for ${modelLabel(model)}` : undefined,
                }))}
              />
            </div>
            <div className="max-w-full min-w-0">
              <span className="text-[0.82rem] font-medium text-[var(--text-muted)]">
                Transcriptions at once
                <Tooltip text="Each transcription loads its own copy of the model into memory" />
              </span>
              <ToggleGroup
                label="Transcriptions at once"
                className="mt-1.5 flex-wrap gap-1.5"
                value={workers}
                onChange={setWorkers}
                options={['Auto', '1', '2', '4'].map((option) => {
                  const allowed = WORKER_LIMITS[model].includes(option);
                  return {
                    value: option,
                    label: option,
                    disabled: !allowed,
                    title: allowed ? undefined : `${modelLabel(model)} needs the full model in memory for each transcription — not available`,
                  };
                })}
              />
            </div>
          </div>
          <div>
            <span className="mb-1.5 block text-[0.82rem] font-medium text-[var(--text-muted)]">
              Vocabulary hints
              <Tooltip text="Names and invented words the transcription may mishear, kept for this project" />
            </span>
            <TagInput
              label="Vocabulary hints"
              inputLabel="Add a vocabulary term"
              placeholder="Add a term…"
              tags={acceptedHints}
              suggestions={pendingHints}
              emptyText="No hints yet — add one, or suggest from the manuscript."
              disabledReason={hintsOff}
              onAdd={addManualHint}
              onRemove={removeHint}
              onAcceptSuggestion={acceptHint}
              actions={
                <>
                  {hintsUnread && (
                    <IconButton
                      ref={focusTerm}
                      action="retry"
                      label="Read the saved hints again"
                      pending={savedHints.again.busy}
                      onClick={() => void readHintsAgain()}
                    />
                  )}
                  {hintsUnread && (
                    <IconButton
                      action="newHintsList"
                      // A read that waits for a new list being saved does not hold the button: the question says the save is still out.
                      disabledReason={savedHints.again.busy && !newHints.isBlockedFor('') ? READING_HINTS : undefined}
                      onClick={() => setNewHintsQuestion(++newHintsAsked.current)}
                    />
                  )}
                  <IconButton label="Suggest from manuscript" disabledReason={hintsOff} onClick={() => void suggestHints()}>
                    <FontAwesomeIcon icon={faWandMagicSparkles} />
                  </IconButton>
                </>
              }
            />
          </div>
          <ProofOptions title="Compare options" group="Proof" tool="TranscriptCompare" keys={COMPARE_OPTION_KEYS} />
          {/* One footer row, no second rule under the hints box (XPC-23): the last run to review on the left, as a button with its
              time as a caption (XPC-16, R3PC-9, R4PC-1), and Start on the right with the reason it is off beside it (XPC-15). */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {lastCompleted ? (
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <Button variant="secondary" onClick={onReviewLast}>
                  Review last run
                </Button>
                <span className="min-w-0 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {lastCompleted.trackName || (dawName === 'Audacity' ? 'Selected Audacity track' : 'Selected REAPER audio')}
                  {lastCompleted.audioItemCount
                    ? ` · ${formatCount(lastCompleted.audioItemCount)} audio ${pluralWord(lastCompleted.audioItemCount, 'item')}`
                    : ''}
                  {lastCompleted.completedAt ? <span className="whitespace-nowrap">{` · ${new Date(lastCompleted.completedAt).toLocaleString()}`}</span> : ''}
                </span>
              </div>
            ) : (
              <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                No narrated take yet
              </span>
            )}
            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {!gate.available && gate.message ? (
                // The reason Start is off, in sight: the gate gives it to a screen reader as the button's description already.
                <span aria-hidden="true" className="min-w-0 text-xs" style={{ color: 'var(--text-muted)' }}>
                  {gate.message}
                </span>
              ) : null}
              <CapabilityGate capability={gate}>
                <Button variant="primary" pending={acting.isPending(startKey(chapterTitle))} onClick={() => void start()}>
                  <FontAwesomeIcon icon={faPlay} />
                  Start comparison
                </Button>
              </CapabilityGate>
            </div>
          </div>
        </div>
      )}
      {phase === 'chapter' && (
        <Panel title="Choose manuscript chapter" subtitle="The track name did not confidently match a chapter.">
          <div {...phaseProps} className="flex flex-wrap gap-2">
            {state.chapters.map((chapter) => (
              <Button variant="secondary" key={chapter} pending={acting.isPending(startKey(chapter))} onClick={() => void start(chapter)}>
                {chapter}
              </Button>
            ))}
          </div>
        </Panel>
      )}
      {phase === 'running' && (
        <div {...phaseProps}>
          <div className="flex justify-between text-sm">
            <span>{state.message}</span>
            <span>
              {state.percent}% · {clock(state.elapsed)}
            </span>
          </div>
          <ProgressBar className="mt-3" label="Comparison progress" value={state.percent} running valueText={`${state.percent}% · ${clock(state.elapsed)}`} />
          <div className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
            <div className="mb-2 flex items-center justify-between">
              <SectionLabel>Live activity</SectionLabel>
              <ToggleGroup
                label="Log detail"
                className="gap-1"
                value={logVerbosity}
                onChange={(mode) => setLogVerbosity(mode as typeof logVerbosity)}
                options={LOG_VERBOSITY_OPTIONS}
              />
            </div>
            {/* The field radius, and no rule under the last line, which the box's own border closes (XPC-18). */}
            <div className="h-36 overflow-y-auto rounded-[var(--radius-button)] border border-[var(--border)] bg-[var(--surface-2)] font-['IBM_Plex_Mono',ui-monospace,monospace] [&>div:last-child]:border-b-0">
              {(logVerbosity === 'Verbose'
                ? state.logs
                : logVerbosity === 'Quiet'
                  ? state.logs.filter((line) => /complete|error|cancel/i.test(line))
                  : state.logs.filter((line) => /Exported|Loaded|Whisper|transcription model|Chunk|complete|error|match|cancel/i.test(line))
              ).map((line) => (
                <div key={line} className="border-b border-[var(--border)] px-[0.45rem] py-1">
                  {line}
                </div>
              ))}
              {state.logs.length === 0 && (
                <div className="border-b border-[var(--border)] px-[0.45rem] py-1" style={{ color: 'var(--text-muted)' }}>
                  Waiting for notable events…
                </div>
              )}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t pt-3" style={{ borderColor: 'var(--border)' }}>
            {import.meta.env.MODE === 'mock' && (
              <Button variant="secondary" onClick={() => void api.transcriptReset().catch((error) => notify(describeApiError(error), 'error'))}>
                Skip to results (demo)
              </Button>
            )}
            <Button variant="danger" pending={stopping.isPending('cancel')} onClick={() => void cancelComparison()}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {phase === 'results' && (
        <div {...phaseProps} className={`space-y-2 text-sm ${ARRIVE_CLASSES}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              {/* The track's name only when it says something the chapter's does not (XPC-9: "Chapter 1: 2 discrepancies in Chapter 1"). */}
              {results.trackName && results.trackName !== chapterTitle ? `${results.trackName}: ` : ''}
              {foundHere === 0 ? `no discrepancies in ${chapterTitle}` : `${plural(foundHere, 'discrepancy', 'discrepancies')} in ${chapterTitle}`}
              {results.rows.length > foundHere ? ` (${results.rows.length - foundHere} more in other chapters)` : ''}.
            </p>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
              {/* What holds Export back, beside it rather than on a row of its own (XPC-9). */}
              {projectMayHaveChanged ? (
                <span role="status" className="flex items-start gap-1 text-xs" style={{ color: 'var(--warn-text)' }}>
                  <FontAwesomeIcon icon={faTriangleExclamation} aria-hidden="true" className="mt-0.5 flex-none" />
                  <span>The REAPER project may have changed since this comparison.</span>
                </span>
              ) : exportBlocked ? (
                <span aria-hidden="true" className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  {exportHint}
                </span>
              ) : null}
              {/* Off with `aria-disabled`, never natively: the press that starts an export would otherwise drop the keyboard on the page
                  (#3318). The outer hint is for when the button is on; off, the button's own says why. */}
              <TooltipTarget text={exportBlocked ? '' : exportHint}>
                <Button
                  variant="primary"
                  pending={exporting || acting.isPending('export')}
                  disabledReason={exportBlocked ? exportHint : ''}
                  onClick={() => void exportMarkers()}
                >
                  <FontAwesomeIcon icon={faFileExport} />
                  {exporting ? 'Exporting…' : `Export ${plural(pendingMarkers, 'marker')}`}
                </Button>
              </TooltipTarget>
              <TooltipTarget text="Return to setup for another comparison">
                <Button variant="secondary" onClick={closeResults}>
                  <FontAwesomeIcon icon={faRotateLeft} />
                  New comparison
                </Button>
              </TooltipTarget>
            </div>
          </div>
          {results.markerExport.phase !== 'idle' && (
            <p
              className={`text-xs ${results.markerExport.phase === 'error' ? 'text-[var(--danger-text)]' : ''}`}
              style={{ color: results.markerExport.phase === 'error' ? undefined : 'var(--text-muted)' }}
            >
              {results.markerExport.message}
            </p>
          )}
        </div>
      )}
      {newHintsQuestion > 0 && (
        <ConfirmDialog
          title="Start a new hints list?"
          body="The saved hints could not be read. The old file is kept beside the new one."
          confirmLabel="Start new list"
          confirm={() => void startNewHints(newHintsQuestion)}
          cancel={() => setNewHintsQuestion(0)}
          pending={newHints.isPending(String(newHintsQuestion))}
          blocked={newHints.isBlockedFor(String(newHintsQuestion)) ? 'The new hints list is still being saved.' : undefined}
          focusCancel
          // The button that asked goes with the question once the new list is saved.
          returnFocus={() => phaseBlock.current?.querySelector<HTMLElement>('input[data-after-retry]') ?? null}
        />
      )}
      {whisperPrompt && (
        <AssetInstallPrompt
          ask={{
            title: 'Download the transcription model?',
            body: `The ${whisperPrompt.model.displayName} model is needed to transcribe this comparison. It is downloaded once and kept on this computer.`,
            confirmLabel: 'Download model',
          }}
          workTitle="Downloading the transcription model"
          install={whisperInstall}
          dismiss={closeWhisperPrompt}
        >
          <AssetFacts
            label="Model"
            name={whisperPrompt.model.displayName}
            version={whisperPrompt.model.version}
            publisher={whisperPrompt.model.publisher}
            license={whisperPrompt.model.license}
            licenseUrl={whisperPrompt.model.licenseUrl}
            modelCardUrl={whisperPrompt.model.modelCardUrl}
            provenanceUrl={whisperPrompt.model.provenanceUrl}
            downloadSize={whisperPrompt.downloadSize}
            diskSize={whisperPrompt.diskSize}
            installPath={whisperPrompt.installPath}
          />
        </AssetInstallPrompt>
      )}
    </Panel>
  );
}
