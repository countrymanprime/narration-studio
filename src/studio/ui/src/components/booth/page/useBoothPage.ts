import { isolatedIfRtl } from '../../../visibleText';
import { shortName } from '../../../studio/drafts/draftSentence';
import type { RecordFrom } from '../../../ports/daw';
import type { RecordedThrough } from '../../../api/contracts/manuscript';
import { afterRecorded } from '../resume/resumeStart';
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { takeKeyChords } from '../../../input/hints';
import { useUserKeymap } from '../../../input/useUserKeymap';
import type { DawResult } from '../../../api/contracts/daw';
import { useTakeKey } from '../../../input/takeKeys';
import { claimFocusForPage } from '../releaseFocusToPage';
import { pageTakesFocusFromLeavingPopups } from '../../primitives/focusReturn';
import { useCommand } from '../../../input/useCommand';
import type { OverlayService } from '../../../overlay/overlayService';
import { stopForNarrator, type DawClient, type DawRecordStart } from '../../../ports/daw';
import { usePort } from '../../../ports/usePort';
import { useContextProvider } from '../../../registries/context';
import type { ContextMenuItem } from '../../primitives/ContextMenu';
import type { Journal } from '../../../studio/journal/createJournal';
import type { StoppedTake } from '../pickups/usePickupSession';
import type { LeaveGuardStore } from '../../../studio/journal/leaveGuard';
import { noAnswerSentence, recordsInApp, recorderName, unreachedSentence } from '../../../studio/dawNames';
import type { TeleprompterLocateResult } from '../../../types';
import { useBoothLeaveGuard } from '../leave/useBoothLeaveGuard';
import { useFullscreenKey } from '../useFullscreenKey';
import { placeOf } from '../passagemap/placeOf';
import { usePassageMapWriter } from '../passagemap/usePassageMapWriter';
import { boothUnits, type ReadingParagraph } from '../reading/boothUnits';
import { TEXT_SIZE } from '../reading/BoothText';
import { backPhrase, nextPhrase, positionOf, stepWord, unitAtPosition, type ReadingPosition, type UnitPosition } from '../reading/readingPosition';
import type { BrowseView } from '../reading/useBrowseView';
import { logUi } from '../../../api/uiLog';
import { apiErrorMessage } from '../../../api/errorMessage';
import { limited, PRESS_NOTE_TOPIC, PRESS_TOPIC } from '../record/pressLimits';
import { pressMadeAt } from '../../primitives/echoGuard';
import { sentenceOr } from '../record/sentenceOr';
import { useStopFailedSentence } from '../listening/useStopFailedSentence';
import { clamp } from '../../../clamp';

/** The toast of a roll the DAW never answered, and of one that landed late: the second replaces the first, and the first goes when the take or the Booth does. */
const ROLL_TIMEOUT_TOPIC = 'booth-roll-timeout';
const ROLL_LANDED_TOPIC = 'booth-roll-landed';
import {
  appTakeChapter,
  appTakeClaimed,
  appTakeRunIsWritten,
  holdLeftTake,
  clearAppTakeRunWritten,
  markAppTakeRunWritten,
  START_GUARD_MS,
  TAKE_TOPIC,
  useRecordControl,
  type RecordBlock,
} from '../record/useRecordControl';
import { TAKE_MESSAGE_TOPIC } from '../record/takeMessage';
import { AFTER_TAKE_MS, RECORDED_STALE_TOPIC, takeEndedIn, TAKE_SAVED, takeUndone } from '../record/takeWords';
import { recordedTakeCommand, TAKE_KIND } from '../record/takeCommand';
import { TOAST_MAX_MS } from '../../primitives/Toast';
import { CHECK_RECORDINGS_LABEL, useCheckRecordingsGate } from '../../recordingcheck/CheckRecordingsButton';
import { openCheckRecordings } from '../../recordingcheck/openCheckRecordings';
import { resumeOfferFor, type KeptResume, type OpenedResume } from '../resume/resumeOfferModel';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { START_BUSY_MOVE, useRoll } from '../roll/useRoll';
import { listeningSessionEpoch, type TeleprompterSession } from '../useTeleprompterSession';
import { bodyParagraphIndex, estimatedSpans, positionAtOffset, positionInScript, scriptWordAt, suspectedFrom, wordRangeOf } from './readingSource';
import type { BoothStart } from './boothQuery';
import { timerText } from '../frame/progressLine';
import { useTakeClock } from './useTakeClock';
import { keepChosenStart, noteTake, tookThisRun, type ChapterPlace } from './lastPlace';
import { loadColdMode, saveColdMode } from './coldMode';
import {
  claimListening,
  joinListening,
  type ListeningClaim,
  ownsListening,
  releaseListening,
  unclaimListening,
  abandonedStart,
  abandonStart,
} from '../listening/listeningClaims';
import { useTextChoices } from './useTextChoices';
import { useHeldToast, useWaitingNote } from '../useHeldToast';
import { calledOffOut, calledOffStopping, callOffSentStart, endCalledOff, sayCalledOffAgain } from '../record/calledOffStart';
import { clock } from '../../../clock';
import { pageNameFor } from '../../layout/railPages';
import {
  CHAPTER_OPENING_SENTENCE,
  CHECK_OFFER,
  START_CALLED_OFF,
  startWaitingSentence,
  KEEP_HOLD_SENTENCE,
  PICK_HOLD_SENTENCE,
  PICK_HOLD_IDLE_SENTENCE,
  listeningFailedSentence,
  KEPT_UNFOLLOWED,
  notFollowingYet,
  rollLandedSentence,
  rollTimeoutSentence,
  TAKE_UNFOLLOWED,
  DROPPED_BY_CHAPTER,
  DROPPED_BY_LEAVING,
  BACK_TO_TOP,
  TOP_ALREADY,
  END_ALREADY,
  END_COMPLETE,
  END_NOTHING,
  END_UNKNOWN,
  GO_TO_END,
  voiceUnsetSentence,
  NOTHING_TO_READ,
} from '../toastSentences';

const START: UnitPosition = { cur: 0, wcur: 0 };
/** The offer stays long enough to Tab to its button, then goes: the narrator is reading on. */
const CHECK_OFFER_TOPIC = 'booth-check-offer';
const LISTENING_SLOW_TOPIC = 'booth-listening-slow';
// When a press says its listening has not answered yet (#3389, about 10 s).
const LISTENING_SLOW_MS = 10_000;
const COLD_SLOW_SENTENCE = 'The cold read has not started yet. Press again to stop waiting.';
// How long after a Stop a failed listening is still said of the stopped take (#4589): later, it is about a take long over.
const STOPPED_UNHEARD_SAYS_MS = 5_000;
// How long the reading is held for the listening to say it is back at the word a take began on.
const SEEK_ECHO_MS = 2000;
/** Something open over the Booth that Escape closes first: a dialog, a menu or a popover. */
const OPEN_OVER = '[role="dialog"],[role="alertdialog"],[role="menu"]';
/** How long after the shell's question closed a page still mounted means the narrator stayed. */
const STAYED_MS = 500;
/** Why Cold read is off during a take (the toggle and its jump-menu entry). */
/** The question for a session that only listens: it names the page the move goes to, as the recording question does (#3529). */
const stopReading = (destination: string | undefined) => ({
  title: 'Stop reading?',
  body: `Reading is still listening. Leaving the Booth${destination ? ` for ${destination}` : ''} stops it; nothing recorded is affected.`,
  confirmLabel: 'Stop and leave',
});
/** How long a menu has to appear after it is asked for before its hold is let go. */
const MENU_GRACE_MS = 1000;

/** The voice a press asked for and the one the project has, read while the choice is out; `nameOf` names the track a take started on. */
export type VoiceChoiceNames = { asked?: string; askedGuid?: string; kept?: string; nameOf: (trackGuid: string) => string | undefined };

/** Its own topic: what a press says of the place must not take its place. */
const VOICE_UNSET_TOPIC = 'booth-voice-unset';

/** A punch in the take: the paragraph rolled from and the seconds into the take. */
type Punch = { paragraph: number; seconds: number };

/** What "Back to top" says; a newer one replaces it. */
const TOP_TOPIC = 'booth-top';
/** A press the narrator moved away from before the DAW had it: it outlives the page that took it. */
const DROPPED_PRESS_TOPIC = 'booth-press-dropped';

export type BoothPageOptions = {
  /** The address asks for a chapter other than the one this session draws: a take key is refused (the chapter is opening) and starts nothing, in the chapter being left or the one arriving. */
  chapterOpening?: () => boolean;
  /** Null once the chapter's text is drawn; else the wait for it, answering whether it came (#4543). */
  textRead?: () => Promise<boolean> | null;
  /** The press that waited was dropped: its wait and its message go with it. */
  dropTextWait?: () => void;
  /** The address is outside the Booth already (the page is going): a start is ignored, a stop never is. */
  leavingBooth?: () => boolean;
  /** Kept by the page across chapters: set when a chapter change ends a cold read, for the page to say. */
  coldReadEnded?: { current: boolean };
  /** The narrator's Undo key, shown on "Take saved"'s Undo as Editing's delete shows it (`ToastAction.keys`, `shortcut`): screen-reader walkthrough of #4253. */
  undoKeys?: readonly string[];
  undoShortcut?: string;
  /** The open project's folder; another project puts the main button back on Record. */
  projectFolder?: string;
  /** The id the take, the passage map and the resume offer use: the chapter's, or `credits-<kind>`. */
  recordId: string;
  /** Something of the chapter is recorded: a chosen start is then not remembered. */
  hasRecording?: boolean;
  title: string;
  credits: boolean;
  paragraphs: readonly ReadingParagraph[];
  session: TeleprompterSession;
  daw: DawClient;
  guard: Pick<LeaveGuardStore, 'setLeaveGuard'>;
  /** The shell's history: a take a DAW stopped is one entry there, which Undo takes back in the DAW (`recordedTakeCommand`). */
  journal?: Pick<Journal, 'act' | 'undo'> & Partial<Pick<Journal, 'has' | 'subscribe'>>;
  overlay: Pick<OverlayService, 'confirm' | 'toast' | 'toastUndo' | 'dismissUndo' | 'dismissTopic' | 'getSnapshot' | 'subscribe'>;
  /** Where Record from here opened the Booth. */
  from?: BoothStart;
  /** Goes to `next`; called only once the leave guard let the narrator go. */
  navigate: (next: string) => void;
  /** Where Exit Booth goes. */
  exitTo: string;
  /**
   * A take stopped: the sentences it began and stopped on. `quiet` when it stopped because the narrator left. Answers how many
   * pickups it marked recorded and suspected lines it added to Pickups, when it says so itself (its toast then says the take is saved).
   * `undoTake` and `entry`, when a DAW stopped it: the toast that says the take is saved offers its Undo, which takes back what the take marked or added to
   * Pickups and then the take in the DAW, and goes when the history entry does.
   */
  onTakeStopped?: (take: StoppedTake) => void | Promise<number>;
  /** The page is going with the app's take still recording: the words it read up to now. */
  onTakeLeft?: (take: { began: number; stopped: number }) => void;
  /**
   * More right-click items for this target, put first (the bookmark items). When the target is a bookmark ribbon
   * (`[data-bm]`), they are the whole menu.
   */
  menuItems?: (target: Element) => ContextMenuItem[];
  /** Escape is the voice sample's first: true when a sample was playing and this press stopped it, so the page is not left on the same press. */
  escapeStoppedSample?: () => boolean;
  /** A press of Record (or R, or a roll) that could not start a take, and why: the page opens the dialog that fixes it or says it with an action. */
  /** `byEnter`: the refused press was Enter, which opens no picker (#4339). */
  onRecordBlocked?: (block: RecordBlock, byEnter: boolean) => void;
  /** With the app's own recorder: the sentence for why no microphone can be used right now (none chosen among several, none listed, the chosen one gone), or null. A take does not begin while it is set. */
  micProblem?: () => string | null;
  /** A voice key's take, owed until the host answers the choice (`BoothVoices.dropOwedTake`): the take key calls it off. */
  dropOwedTake?: () => 'none' | 'ignored' | 'dropped';
  /** The voice choice not yet answered (`BoothVoices.whenChosen`), or null: a take waits for it. */
  voiceChoiceOut?: () => Promise<boolean> | null;
  /** While a choice is out: the voice asked for, and the one the project still has. */
  voiceChoiceNames?: () => VoiceChoiceNames;
  /** A press stopped waiting for that choice, and the track its take then started on (`BoothVoices.giveUp`, `tookOn`). */
  voiceGivenUp?: () => void;
  takeOnVoice?: (trackGuid: string | undefined) => void;
  /** The chapter's recorded words (`recordedThrough`), which say where its recording ends. */
  recordedThrough?: RecordedThrough;
  /** Ends a press that waits on that choice, which the take key called off. */
  dropVoiceWait?: () => void;
  /** True while a voice key is to start a take once the host answers: a take is starting, so the mode is settled. */
  voiceTakeQueued?: () => boolean;
};

// A press outlives the page that began it: a chapter change mounts the next chapter's page, which adopts a take still recording. The press acts on nothing
// then; when its listening ended without following the take (it failed, or was let go) it tells the Booth page that is on screen now (`tellPageUnfollowed`),
// and that page, which reads its own take and session, decides whether the narrator is told. The registry holds the pages' callbacks, not what is true.
// `pressIds` only orders the presses of all pages, so a page can tell that one of its own began after the press that is reporting.
let pressIds = 0;
const pagesOnScreen: Array<(press: number) => void> = [];
const tellPageUnfollowed = (press: number): void => pagesOnScreen[pagesOnScreen.length - 1]?.(press);
/**
 * Waits for a start a stopped press left unanswered (#4589), then for the session it brought up to end. Every start this page asks for goes after it: two
 * starts out at once leave the second refused, or a session nobody stops.
 */
const settleAbandonedStart = async (owed: Promise<unknown>, ended: () => Promise<void>): Promise<void> => {
  await limited('listening', owed);
  await ended();
};

// A start that answers after its page was left must not stop a session a Booth mounted since is following (that page made no claim of its own): the
// Booth on screen that shows that same take takes the claim over, and its take's end lets the session go. False when none does.
// "The same take" is the chapter the start was asked for: a Booth on another chapter follows something else, and the session is then let go as before. A
// newer take of this app is not handed it either: a page that made its own claim for it owns the session (`ownsListening`), and a take that ended and was
// replaced while no Booth was open cannot be told apart (nothing on screen names a DAW take).
const takeOverFollowers: Array<(claim: ListeningClaim, recordId: string) => boolean> = [];
const handListeningToPageOnScreen = (claim: ListeningClaim, recordId: string): boolean =>
  takeOverFollowers[takeOverFollowers.length - 1]?.(claim, recordId) ?? false;
/** How long a report waits for the page to show the take it is about (the next chapter's page adopts a take from the DAW's next word). */
const UNFOLLOWED_WAIT_MS = 10_000;
const UNFOLLOWED_TOPIC = 'booth-take-unfollowed';

/** Why the mode cannot change while a take is starting (#4380). */
export const MODE_SETTLED = 'Choose Record or Cold read after this take.';
/** The same, while a cold read starts or runs. */
export const COLD_SETTLED = 'Choose Record or Cold read after this cold read.';

// The listening session a Booth left with its take still out (`listeningSessionEpoch` then, and its chapter): no later press joins it, while nothing else has started or joined one since.
let leftSession: { epoch: number; chapter: string } | null = null;
/**
 * The Booth page's behaviour over its parts: the reading position (from the voice while listening, else the keys and clicks), one take
 * (the Record control starts and stops it; the listening session, the timer and the passage map's run follow it), the roll, the resume
 * line, the keys (`useCommand`, none listened for here), the right-click menu, and every way out through `useBoothLeaveGuard`.
 */
export function useBoothPage(options: BoothPageOptions) {
  const { chapterOpening, leavingBooth, coldReadEnded: ended } = options;
  const { recordId, title, credits, paragraphs, session, daw, guard, overlay, from, navigate, exitTo, projectFolder = '' } = options;
  const recordedRef = useRef(false);
  recordedRef.current = options.hasRecording ?? false;
  /** Keeps the start the narrator chose (null lets it go), only while nothing in the chapter is recorded, a take of this run included (#3858). */
  const rememberStart = useCallback(
    (place: ChapterPlace | null) => {
      const unrecorded = !recordedRef.current && !tookThisRun(projectFolder, recordId);
      const paragraph = place && unrecorded ? latest.current.paragraphs.find((item) => item.id === place.paragraphId) : undefined;
      keepChosenStart(projectFolder, recordId, place && paragraph ? { ...place, paragraph: paragraph.text } : null);
    },
    [projectFolder, recordId],
  );
  // Read when a take is saved, from the render that saved it.
  const undoHint = useRef<{ keys?: readonly string[]; shortcut?: string }>({});
  useEffect(() => {
    undoHint.current = { ...(options.undoKeys ? { keys: options.undoKeys } : {}), ...(options.undoShortcut ? { shortcut: options.undoShortcut } : {}) };
  }, [options.undoKeys, options.undoShortcut]);
  const extras = useRef({
    onTakeStopped: options.onTakeStopped,
    onTakeLeft: options.onTakeLeft,
    menuItems: options.menuItems,
    escapeStoppedSample: options.escapeStoppedSample,
    onRecordBlocked: options.onRecordBlocked,
    dropOwedTake: options.dropOwedTake,
    voiceChoiceOut: options.voiceChoiceOut,
    voiceChoiceNames: options.voiceChoiceNames,
    voiceGivenUp: options.voiceGivenUp,
    takeOnVoice: options.takeOnVoice,
    textRead: options.textRead,
    dropTextWait: options.dropTextWait,
    dropVoiceWait: options.dropVoiceWait,
    voiceTakeQueued: options.voiceTakeQueued,
  });
  extras.current = {
    onTakeStopped: options.onTakeStopped,
    onTakeLeft: options.onTakeLeft,
    menuItems: options.menuItems,
    escapeStoppedSample: options.escapeStoppedSample,
    onRecordBlocked: options.onRecordBlocked,
    dropOwedTake: options.dropOwedTake,
    voiceChoiceOut: options.voiceChoiceOut,
    voiceChoiceNames: options.voiceChoiceNames,
    voiceGivenUp: options.voiceGivenUp,
    takeOnVoice: options.takeOnVoice,
    textRead: options.textRead,
    dropTextWait: options.dropTextWait,
    dropVoiceWait: options.dropVoiceWait,
    voiceTakeQueued: options.voiceTakeQueued,
  };
  // The Booth changes chapter without changing its address: an Undo toast about the last one's take or pickups is no longer true.
  useEffect(() => overlay.dismissUndo(), [overlay, recordId]);
  // The Check recordings offer is about the take just stopped: another chapter, leaving the Booth and the next take make it untrue (#2833).
  useEffect(() => {
    overlay.dismissTopic(CHECK_OFFER_TOPIC);
    return () => overlay.dismissTopic(CHECK_OFFER_TOPIC);
  }, [overlay, recordId]);
  // A message about a press here (a refusal, the note on a start) is no longer true on the next page, where its Check again would do nothing.
  useEffect(
    () => () => {
      overlay.dismissTopic(PRESS_TOPIC);
      overlay.dismissTopic(LISTENING_SLOW_TOPIC);
      // A start called off and not yet answered says so on every page.
      if (!calledOffOut()) overlay.dismissTopic(PRESS_NOTE_TOPIC);
    },
    [overlay],
  );
  const notify = useCallback((sentence: string, topic?: string) => overlay.toast(sentence, topic ? { topic } : undefined), [overlay]);
  // What ends a press without a take (a refusal, a lookup that failed or ran out) is one message that stays until dismissed or its 20 s are up (`PRESS_TOPIC`: a newer one replaces it),
  // and the press's notes ("Starting from ¶ 3") go with it (`PRESS_NOTE_TOPIC`).
  // True once the narrator went to where the recording ends (End): the next take goes after the last audio, wherever the DAW's cursor stands. A
  // start chosen since, or a take, lets it go.
  const fromEnd = useRef(false);
  const pressRefusal = useCallback(
    (sentence: string) => {
      overlay.dismissTopic(PRESS_NOTE_TOPIC);
      // A host that refuses with no words still ends the press with a sentence: the toast service drops a blank one.
      overlay.toast(sentenceOr(sentence, 'The press was refused, so no take was started.'), {
        tone: 'error',
        topic: PRESS_TOPIC,
      });
    },
    [overlay],
  );

  useStopFailedSentence(overlay, session);
  // A leave that asked for the stop and was refused twice: said on the page the narrator lands on (this page is gone by then).
  // Whether the narrator is leaving (the leave guard's question was answered yes, or the shell asked): set once the guard exists, below.
  const leavingNow = useRef<() => boolean>(() => false);
  // A start called off on a Booth that was left and still unanswered: its notice shows again on the one opened now, even if it was closed (#4533).
  useEffect(sayCalledOffAgain, []);
  const units = useMemo(() => boothUnits(paragraphs), [paragraphs]);
  const script = session.session.script;
  const listening = session.active && !!script;
  // A cold read (#2251 item 13) listens with no take: what it hears is the ghost, never the reading position.
  const coldRead = session.active && session.coldRead;
  // From the press until the take runs and the listening is back at the held word, the reading stays where the take will begin, whatever the listening
  // already hears (#4355, #4425), and after a press that made no take until that listening has gone.
  const [startOut, setStartOut] = useState(false);
  // The same press as state, for Record's pending look.
  const [beginning, setBeginning] = useState(false);
  const following = listening && !coldRead && !startOut;
  // Ids of the suspected lines heard before a take existed: they are of no take (#4355).
  const [heardBeforeTake, setHeardBeforeTake] = useState<ReadonlySet<number>>(new Set());
  const spans = useMemo(() => (script ? script.spans : estimatedSpans(paragraphs)), [script, paragraphs]);

  // Where the narrator is (the real cursor): the voice while a session for a take listens, the keys and clicks otherwise.
  const [local, setLocal] = useState<UnitPosition>(START);
  const heard = following ? positionInScript(spans, paragraphs, session.cursor) : null;
  const heardUnit = heard && unitAtPosition(paragraphs, units, heard);
  const at: UnitPosition = heardUnit ?? clampAt(local, units.length);
  // Stop keeps the place: the word the voice reached stays the real cursor once the take's session ends, so the next take, Resume and
  // Start begin there instead of back where the take began. Going back is the narrator's choice (a click, a punch).
  const heardCur = heardUnit?.cur;
  const heardWcur = heardUnit?.wcur;
  useEffect(() => {
    if (heardCur !== undefined && heardWcur !== undefined) setLocal({ cur: heardCur, wcur: heardWcur });
  }, [heardCur, heardWcur]);
  const position: ReadingPosition | undefined = positionOf(paragraphs, units, at) ?? undefined;
  // The ghost: where a cold read hears the narrator. It writes nothing; it goes the moment the cold read is told to end.
  const [endingColdRead, setEndingColdRead] = useState(false);
  useEffect(() => {
    if (!coldRead) setEndingColdRead(false);
  }, [coldRead]);
  const ghostHeard = listening && coldRead && !endingColdRead ? positionInScript(spans, paragraphs, session.cursor) : null;
  const ghostAt = ghostHeard && unitAtPosition(paragraphs, units, ghostHeard);
  const ghost: ReadingPosition | undefined = (ghostAt && positionOf(paragraphs, units, ghostAt)) ?? undefined;
  const [browse, setBrowse] = useState(false);
  // Where the reading was moved before a take (#3858): the take starts there. It is the only start there is; the reading's own cursor is its mark. It is
  // mirrored in a ref so a Record pressed in the same task as the move (a pedal or a macro) reads it before React has rendered the move, cleared when
  // a take begins or ends (and by a move during a take).
  type Phrase = number | null;
  const movedRef = useRef<Phrase>(null);
  // The word the start was chosen on (the cursor at the move), read by the lookup so a click and a Record pressed in the same task agree.
  const chosenAt = useRef<UnitPosition | null>(null);
  const [movedTo, setMovedToState] = useState<Phrase>(null);
  // Counts what can make an answer about where a chosen word was recorded out of date (`placeKey`): the narrator was away (the DAW's items may
  // have moved), a take started or ended, or one was taken back.
  const [placeStamp, bumpPlaceStamp] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    window.addEventListener('focus', bumpPlaceStamp);
    return () => window.removeEventListener('focus', bumpPlaceStamp);
  }, []);
  const setMovedTo = useCallback((value: Phrase) => {
    movedRef.current = value;
    if (value === null) chosenAt.current = null;
    setMovedToState(value);
  }, []);
  const text = useTextChoices();
  const { setSize } = text;
  const view = useRef<BrowseView>(null);

  // Set by each press that can be refused: true when it was Enter, which opens no picker on a refusal (#4339).
  const enterPress = useRef(false);
  const blocked = useCallback(
    (block: RecordBlock) => (extras.current.onRecordBlocked ?? ((b: RecordBlock) => pressRefusal(b.reason)))(block, enterPress.current),
    [pressRefusal],
  );
  // A take a DAW stopped is one history entry, so the shell's Undo and the take's toast take it back in the DAW; null once the take is told.
  const takeEntry = useRef<number | null>(null);
  const latestJournal = useRef(options.journal);
  latestJournal.current = options.journal;
  const titleRef = useRef(title);
  titleRef.current = title;
  // Whether the take that ended is known to have left something (undo points), and whether the Booth dropped it: what a leave question may claim of it
  // (#4770). The app's own stop and the DAW's "record ended" both say so here; a question already open draws again when it becomes known.
  const takeKept = useRef(false);
  const [, drawKept] = useReducer((n: number) => n + 1, 0);
  const keepTake = useCallback(
    async (result: DawResult) => {
      if (result.ok && result.undoSteps > 0 && !takeKept.current) {
        takeKept.current = true;
        drawKept();
      }
      const journal = latestJournal.current;
      if (!journal) return;
      const done = await journal.act(recordedTakeCommand({ daw, result, title: titleRef.current }));
      takeEntry.current = done.ok ? done.value.id : null;
    },
    [daw],
  );
  const takeDropped = useRef(false);
  // A take the narrator stopped in the DAW itself: the host says how many undo points it left, and it is one history entry like a take stopped here.
  useEffect(
    () =>
      daw.subscribeRecordEnded?.((undoSteps) => {
        void keepTake({ ok: true, changed: true, message: '', undoSteps });
      }),
    [daw, keepTake],
  );
  // What to say if the take now starting goes after the last audio instead of at its chosen place; the next take that starts uses it up (#5060).
  const appendedNote = useRef<(() => void) | null>(null);
  // What to say once the take now starting tells which track it is on, when the voice asked for could not be set in time (#5055).
  const voiceNote = useRef<((trackGuid: string | undefined) => void) | null>(null);
  // Where the take began in the DAW, when it says: the roll counts from there. A plain take starts where the last one stopped, which
  // is not the end of the recording when later audio follows it.
  const takeAt = useRef(0);
  const startedAt = useCallback(
    (result: DawRecordStart) => {
      if (result.position !== undefined) takeAt.current = result.position;
      // Said with the DAW's own answer: the listening may answer much later, and the narrator may have stopped or left by then (#5060).
      const say = appendedNote.current;
      appendedNote.current = null;
      if (result.appended && mounted.current) say?.();
      const voice = voiceNote.current;
      voiceNote.current = null;
      if (mounted.current) voice?.(result.trackGuid);
      // A take is running: what an earlier press said about not starting one (and its Retry, which would stop this take) is no longer true.
      overlay.dismissTopic(PRESS_TOPIC);
    },
    [overlay],
  );
  // Whether the take that runs (or just ran) is one only the DAW had a hand in.
  const takeByDaw = useRef(false);
  // The narrator's own Stop ends the take here, whoever started it: what follows says saved, not that it ended in the DAW (#5052).
  const stoppedHere = useCallback(
    (result: DawResult) => {
      takeByDaw.current = false;
      return keepTake(result);
    },
    [keepTake],
  );
  const control = useRecordControl({ chapterId: recordId, notify, onBlocked: blocked, onStopped: stoppedHere, onStarted: startedAt });
  useLayoutEffect(() => {
    if (!control.recording && (beginning || control.starting || control.calledOffElsewhere)) setStartOut(true);
    else if (!session.active) setStartOut(false);
  }, [beginning, control.starting, control.calledOffElsewhere, control.recording, session.active]);
  const heardFlags = session.session.flags;
  useLayoutEffect(() => {
    // Each listening session starts its ids again.
    if (heardFlags.length === 0) setHeardBeforeTake((before) => (before.size === 0 ? before : new Set()));
    else if (startOut && heardFlags.some((flag) => !heardBeforeTake.has(flag.id)))
      setHeardBeforeTake((before) => new Set([...before, ...heardFlags.map((flag) => flag.id)]));
  }, [heardFlags, startOut, heardBeforeTake]);
  // Whether the take key has called off the start now out, and when the last press that changed it was: a double tap or a key repeat changes nothing.
  const calledOff = useRef(false);
  const startPressedAt = useRef(0);
  // When a start was last called off before the DAW had it: the second tap of a double tap starts nothing.
  const calledOffAt = useRef(0);
  // The narrator said to stop and leave: the start's waiting note is not said over "Stopping the take…".
  const leavingStart = useRef(false);
  // A start that takes long says so in one message, held until it is answered. It covers no control and reserves no space.
  const held = useHeldToast(overlay);
  const dawKind = control.capabilities?.daw;
  const latestKind = useRef(dawKind);
  latestKind.current = dawKind;
  const isCalledOff = useCallback(() => calledOff.current, []);
  useWaitingNote(held, control.starting || control.askingDaw, () => (calledOff.current || leavingStart.current ? null : startWaitingSentence(dawKind)));
  // The press of Record, for what is said before the press itself is defined.
  const { recording, toggle: recordToggle } = control;
  // A take under way has used it: from then on the voice owns the cursor, and R rolls from the word the voice is on.
  // A take the Booth takes back (its listening failed) gives the chosen start back, so `startAtPress` keeps the start the take used; null when
  // the press never recorded (its start was never used up) and once a take has ended.
  const startAtPress = useRef<number | null>(null);
  const wordAtPress = useRef<UnitPosition | null>(null);
  // The phrase a failed lookup let go: choosing it again (a click on it, though the reading is already there) is the retry the message offers.
  const letGoPhrase = useRef<number | null>(null);
  useEffect(() => {
    bumpPlaceStamp();
    if (!recording) return;
    fromEnd.current = false;
    startAtPress.current = movedRef.current;
    wordAtPress.current = chosenAt.current;
    setMovedTo(null);
  }, [recording, setMovedTo]);
  // The take's length is the wall clock's (`useTakeClock`): a question that holds the reading never holds the clock, the DAW records on.
  const takeClock = useTakeClock(recording);
  const { seconds } = takeClock;
  const [paused, setPaused] = useState(false);
  // The takes this visit recorded, each with the journal entry that can take it back: a take undone by any route leaves This session's figure.
  const [takes, setTakes] = useState<{ seconds: number; entry: number | null; stop?: KeptResume }[]>([]);
  const [, journalChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => options.journal?.subscribe?.(journalChanged), [options.journal]);
  useEffect(() => options.journal?.subscribe?.(bumpPlaceStamp), [options.journal]);
  // The note about the last take ("Stopped. Recorded 00:02.") goes once that take is undone, by any route (screen-reader walkthrough of #4253: it stayed after the take went).
  const lastTake = takes.at(-1);
  const lastTakeUndone = lastTake !== undefined && lastTake.entry !== null && options.journal?.has?.(lastTake.entry) === false;
  const recorded = takes.reduce((sum, take) => (take.entry === null || options.journal?.has?.(take.entry) !== false ? sum + take.seconds : sum), 0);
  // What a screen reader hears when a take ends: empty while it records and at the start, so nothing speaks into an open microphone.
  const [takeNote, setTakeNote] = useState('');
  const [punches, setPunches] = useState<Punch[]>([]);
  const [kept, setKept] = useState<KeptResume | null>(null);
  // Where the page opened the chapter (`resumeStart`), offered back once the narrator has looked elsewhere and nothing else is offered.
  const [opened, setOpened] = useState<OpenedResume | null>(null);
  // The sentence the running take began on; null once its stop has been told (`onTakeStopped`), so a take is told once.
  const takeBegan = useRef<number | null>(null);
  // What a Stop and leave says about the take, held until the move (`arrived`): the passage map's run is written between the stop and the move and can take seconds, longer than a toast lives.
  const arrival = useRef<(() => void)[]>([]);
  const released = useRef(false);
  // After the release (`arrived`) nothing is held: a stop that answers late says it at once.
  const later = useCallback((raise: () => void) => (released.current ? raise() : void arrival.current.push(raise)), []);
  const arrived = useCallback(() => {
    released.current = true;
    leavingStart.current = false;
    const raise = arrival.current;
    arrival.current = [];
    for (const say of raise) say();
  }, []);
  const tellStopped = useCallback(
    async (
      quiet: boolean,
      survivesMoves?: number,
      hold?: (raise: () => void) => void,
    ): Promise<{ marked: number; take: Omit<StoppedTake, 'began' | 'stopped'> }> => {
      const began = takeBegan.current;
      const entry = takeEntry.current;
      takeEntry.current = null;
      const journal = latestJournal.current;
      const undo = entry !== null && journal ? { entry, undoTake: () => journal.undo(entry), title: titleRef.current } : {};
      if (began === null) return { marked: 0, take: undo };
      takeBegan.current = null;
      const take = { quiet, survivesMoves, later: hold, byDaw: takeByDaw.current, ...undo };
      return { marked: (await extras.current.onTakeStopped?.({ began, stopped: latest.current.at.cur, ...take })) ?? 0, take };
    },
    [],
  );
  // The take is stopping because the reading reached the end of the chapter: its stop says the take is saved.
  const endOfChapter = useRef(false);

  // The text cut into sentences again (who speaks arrived, or was changed): every place kept as a sentence and a word stays on its word (#4879). The state follows
  // in the same render, before anything reads the new sentences by an old number; the refs once it is drawn.
  const recut = (from: typeof cut, place: UnitPosition): UnitPosition => {
    const word = positionOf(from.paragraphs, from.units, place);
    return (word && unitAtPosition(paragraphs, units, word)) ?? place;
  };
  /** A sentence's number, by the word chosen in it where there is one, else its first. */
  const recutPhrase = (from: typeof cut, phrase: Phrase, ...words: (UnitPosition | null)[]): Phrase =>
    phrase === null ? null : recut(from, words.find((word) => word?.cur === phrase) ?? { cur: phrase, wcur: 0 }).cur;
  const [cut, setCut] = useState({ paragraphs, units });
  if (cut.units !== units) {
    setCut({ paragraphs, units });
    setLocal(recut(cut, local));
    setMovedToState(recutPhrase(cut, movedTo, chosenAt.current, local));
  }
  const drawnCut = useRef({ ...cut, local });
  useLayoutEffect(() => {
    const from = drawnCut.current;
    drawnCut.current = { paragraphs, units, local };
    if (from.units === units) return;
    movedRef.current = recutPhrase(from, movedRef.current, chosenAt.current, from.local);
    startAtPress.current = recutPhrase(from, startAtPress.current, wordAtPress.current);
    letGoPhrase.current = recutPhrase(from, letGoPhrase.current, from.local);
    takeBegan.current = recutPhrase(from, takeBegan.current);
    if (chosenAt.current) chosenAt.current = recut(from, chosenAt.current);
    if (wordAtPress.current) wordAtPress.current = recut(from, wordAtPress.current);
  });
  // False from a take's start until what its stop says has been said ("Take saved"): other messages wait for it.
  const [takeTold, setTakeTold] = useState(true);
  if (recording && takeTold) setTakeTold(false);

  // Which job the main button does (record, or a cold read): chosen in the side menu, kept until the narrator picks the other (`coldMode.ts`).
  const [coldMode, setColdModeState] = useState(() => loadColdMode(projectFolder));
  const setColdMode = useCallback(
    (cold: boolean) => {
      saveColdMode(projectFolder, cold);
      setColdModeState(cold);
    },
    [projectFolder],
  );
  // Another project is another book, with a choice of its own.
  useEffect(() => setColdModeState(loadColdMode(projectFolder)), [projectFolder]);
  const checkGate = useCheckRecordingsGate();
  // The offer was made while the DAW could check; once it cannot, the offer goes, as the other pages' buttons go off at once.
  useEffect(() => {
    if (checkGate) overlay.dismissTopic(CHECK_OFFER_TOPIC);
  }, [checkGate, overlay]);
  const latest = useRef({
    checkGate,
    at,
    position,
    units,
    paragraphs,
    spans,
    listening,
    following,
    coldRead,
    coldMode,
    endingColdRead,
    session,
    recording,
    startedByApp: true,
    stoppedListening: false,
    takeOut: recording,
    elapsed: takeClock.read,
  });
  latest.current = {
    checkGate,
    at,
    position,
    units,
    paragraphs,
    spans,
    listening,
    following,
    coldRead,
    coldMode,
    endingColdRead,
    session,
    recording,
    startedByApp: control.startedByApp,
    stoppedListening: control.stoppedListening,
    takeOut: recording || control.starting,
    elapsed: takeClock.read,
  };

  /** Puts the reading position on a sentence and word; a listening session for a take is moved there too (a cold read's ghost is not). */
  const moveTo = useCallback((next: UnitPosition) => {
    const now = latest.current;
    setLocal(next);
    setBrowse(false);
    const target = positionOf(now.paragraphs, now.units, next);
    // A take that runs is listened to even while the reading is still held for the seek back (#4425): a move made then is sought too, and ends the hold.
    const sought = now.following || (now.recording && now.listening && !now.coldRead);
    const word = target && sought ? scriptWordAt(now.spans, now.paragraphs, target) : null;
    if (word !== null) now.session.seek(word);
  }, []);

  /** The script word the real cursor is on, where a take's (or a cold read's) session starts; null is the top. */
  const realWord = useCallback((): number | null => {
    const now = latest.current;
    return now.position ? scriptWordAt(now.spans, now.paragraphs, now.position) : null;
  }, []);
  /** Ends a cold read and answers once its session has gone, so the take's own session can start; the ghost goes at once. */
  const coldClaim = useRef<ListeningClaim | null>(null);
  // The session being ended is the cold read's: its claim goes with it. A newer claim (the adopted take's, made before the cold read is ended) keeps the
  // session in the claims, so the cold read's is removed by itself and never lingers as a stale owner.
  const endColdClaim = useCallback(() => {
    if (!releaseListening(coldClaim.current)) unclaimListening(coldClaim.current);
    coldClaim.current = null;
  }, []);
  const endColdRead = useCallback(async (): Promise<boolean> => {
    const now = latest.current;
    if (!now.coldRead) return false;
    setEndingColdRead(true);
    endColdClaim();
    await now.session.stopAndWait();
    return true;
  }, [endColdClaim]);

  // Record from here: the place the Script named is where the reading starts and the next take begins.
  const startedFrom = useRef(false);
  useEffect(() => {
    // With no paragraphs yet the units are a placeholder's: the start waits for the text.
    if (startedFrom.current || !from || paragraphs.length === 0) return;
    const target = positionAtOffset(paragraphs, from.paragraphId, from.offset);
    const unit = target && unitAtPosition(paragraphs, units, target);
    startedFrom.current = true;
    if (!unit) return;
    setLocal(unit);
    // An explicit entry chooses the start (#3858): Record from here, and a bookmark jump from another chapter.
    setMovedTo(unit.cur);
    rememberStart(positionOf(paragraphs, units, unit));
  }, [from, paragraphs, units, setMovedTo, rememberStart]);

  // The next listening session starts at the reading position (docs/guides/using-the-app/booth.md#where-you-stopped: a choice only sets where Start begins).
  const startWord = position && !listening ? scriptWordAt(spans, paragraphs, position) : null;
  const { setStartWord } = session;
  useEffect(() => {
    if (!session.active) setStartWord(startWord);
  }, [startWord, session.active, setStartWord]);

  // The resume line: one lookup per chapter while no take runs; it also says where the recording ends, for the punch rule.
  const teleprompter = usePort('teleprompter');
  const voiceTracks = usePort('voiceTracks');
  const model = useRef(session.model);
  model.current = session.model;
  // How many takes this visit has seen begin: a lookup answered before the last of them says where the audio used to end.
  const adoptedTakes = useRef(0);
  const [located, setLocated] = useState<{ id: string; takes: number; takenBack: number; result: TeleprompterLocateResult } | null>(null);
  const standing = takes.filter((take) => take.entry === null || options.journal?.has?.(take.entry) !== false);
  const takenBack = takes.length - standing.length;
  useEffect(() => {
    if (recording || credits) return;
    let live = true;
    const takes = adoptedTakes.current;
    void teleprompter
      .teleprompterLocate(recordId, { model: model.current })
      .then((result) => live && setLocated({ id: recordId, takes, takenBack, result }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [teleprompter, recordId, recording, credits, takenBack]);
  // A take taken back leaves nothing behind it: neither where it stopped nor an end of the audio looked up while it was there (#5041).
  const keptStanding = lastTakeUndone ? (standing.at(-1)?.stop ?? null) : kept;
  const result = located?.id === recordId && located.takenBack === takenBack ? located.result : null;
  const recordedEnd = result && 'recordedEnd' in result ? (result.recordedEnd?.projectTime ?? 0) : 0;
  const resume = resumeOfferFor({ spans, recording, kept: keptStanding, result, opened });
  // Where End takes the text (#5041), with the chapter's recorded words: where the DAW's audio ends, as the lookup answered since the last take; with no such answer, where the
  // chapter opened, if its recording ends there and no take was made since. The reading place is not the end, so it never moves the text.
  const takesBegun = adoptedTakes.current;
  const fromAudio = resumeOfferFor({ spans, recording, result: located?.takes === takesBegun ? result : null });
  const endRef = useRef<{ paragraphId: string; word: number } | null>(null);
  endRef.current =
    fromAudio.kind === 'offer' && fromAudio.offer.source !== 'booth' ? fromAudio.offer : takesBegun === 0 && opened?.why === 'recording' ? opened : null;

  // The passage map's run follows the take.
  const writer = usePassageMapWriter({
    chapterId: recordId,
    current: () => ({
      at: placeOf(latest.current.paragraphs, latest.current.units, latest.current.at) ?? { pid: '', word: 0 },
      elapsed: latest.current.elapsed(),
    }),
    notify,
  });

  const pause = useCallback(() => {
    setPaused(true);
    if (latest.current.listening) latest.current.session.pause(true);
  }, []);
  const resumeTake = useCallback(() => {
    setPaused(false);
    if (latest.current.listening) latest.current.session.pause(false);
  }, []);

  // listenStarting: a take's listening session is being started by the press, so the recording's own start must not start a second one.
  // unheard: the take stopping now is one whose listening failed, dropped without a word (dropUnheardTake).
  const listenStarting = useRef(false);
  // The claim of the press whose take is running: the take's end lets it go (its session is stopped there), and a press still waiting keeps its own.
  const takeClaim = useRef<ListeningClaim | null>(null);
  // The claim of the newest press, for a leave that calls its start off.
  const pressClaim = useRef<ListeningClaim | null>(null);
  const endTakeClaim = useCallback(() => {
    releaseListening(takeClaim.current);
    takeClaim.current = null;
  }, []);
  const unheard = useRef(false);
  /** Stops a recording whose listening failed and takes back what the DAW recorded of it. False, with the reason said, when either did not go through. */
  const { stopped: markTakeStopped, appStop } = control;
  const recorderLabel = recorderName(control.capabilities?.daw);
  const dropUnheardTake = useCallback(async (): Promise<boolean> => {
    unheard.current = true;
    const failed = (message: string): DawResult => ({ ok: false, changed: false, message, undoSteps: 0 });
    // Both host calls are bounded (a stop that never answers must not hold the press, and Record, for good): past the limit the take is treated as one
    // that could not be stopped.
    const stopAsked = await limited(
      'recordStop',
      appStop(() => daw.recordStop()).catch(() => failed(unreachedSentence(recorderLabel))),
      // A stop that lands after the limit changes nothing more: the narrator was told to stop it in the DAW, and a short recording is not undone behind that
      // message (the project is theirs to look at). It is written to the run log.
      (late) =>
        logUi(
          'ui.record',
          `A late stop of a dropped take answered ${late.ok ? 'ok' : 'refused'}; its short recording (${late.undoSteps} undo steps) was left in the DAW.`,
        ),
    );
    const stopped = stopAsked.timedOut ? failed(noAnswerSentence(recorderLabel)) : stopAsked.value;
    markTakeStopped();
    if (!stopped.ok) {
      // Still unheard: the Booth stops holding the take (markTakeStopped), but a take its text could not follow is not mapped or told as saved.
      overlay.toast(`The take could not be stopped: ${stopped.refused ?? `${stopped.message} Stop it in ${recorderLabel}.`}`, { tone: 'error' });
      return false;
    }
    if (stopped.undoSteps < 1) return true;
    const undoAsked = await limited(
      'undoLast',
      daw.undoLast(TAKE_KIND, stopped.undoSteps).catch(() => failed(unreachedSentence(recorderLabel))),
    );
    const undone = undoAsked.timedOut ? failed(noAnswerSentence(recorderLabel)) : undoAsked.value;
    if (!undone.ok)
      overlay.toast(`The short recording could not be taken back: ${undone.refused ?? `${undone.message} Undo it in ${recorderLabel}.`}`, { tone: 'error' });
    return undone.ok;
  }, [daw, markTakeStopped, overlay, recorderLabel, appStop]);

  /**
   * Waits for the voice pressed and not yet answered, `VOICE_WAIT_MS` at most; the press goes on either way (#5055). A choice refused or not in
   * time is given up, and what is said of it waits for the take's own answer: the host may have kept the choice after all, and the take is then
   * on the voice asked for, so nothing is said.
   */
  const waitForVoice = async (choice: Promise<boolean>): Promise<void> => {
    // Read before the answer puts the control back.
    const names = extras.current.voiceChoiceNames?.();
    const chosen = await limited('voiceChoice', choice);
    if (!chosen.timedOut && chosen.value) return void (voiceNote.current = null);
    extras.current.voiceGivenUp?.();
    voiceNote.current = (trackGuid) => {
      extras.current.takeOnVoice?.(trackGuid);
      if (trackGuid && names?.askedGuid && trackGuid.toLowerCase() === names.askedGuid.toLowerCase()) return;
      const name = (text: string | undefined) => (text ? isolatedIfRtl(shortName(text, 18)) : undefined);
      const kept = (trackGuid ? names?.nameOf(trackGuid) : undefined) ?? names?.kept;
      // In front too, unless a note about where the take goes already is: one answer takes another's place, and both are to be read.
      const answer = !overlay.getSnapshot().toasts.some((toast) => toast.topic === PRESS_NOTE_TOPIC);
      overlay.toast(voiceUnsetSentence(name(names?.asked), name(kept)), { tone: 'error', topic: VOICE_UNSET_TOPIC, answer });
    };
  };

  /** One press of Record: listening and the DAW together (or listening first for the app's own recorder). True when the take is running. */
  const beginOnce = async (punch: RecordFrom | undefined, current: () => boolean): Promise<boolean> => {
    // The echo of a Stop (the second click of a double click on it) is refused before anything else runs: the waits below (the model check, the listening
    // session's stop) can outlast the guard's window, and a take must never restart by a double click (#3633).
    if (control.echoesStop()) return false;
    stoppedWhileStarting.current = false;
    // A new press says its own outcome: an earlier press's refusal (and its Retry) goes.
    overlay.dismissTopic(PRESS_TOPIC);
    const press = ++pressIds;
    newestPress.current = press;
    // A voice just pressed is shown before the DAW has answered for it (#3657): the take waits for that answer.
    const choice = extras.current.voiceChoiceOut?.();
    if (choice) {
      await waitForVoice(choice);
      if (!current()) return false;
    }
    // The live speech model is checked before anything records: a missing one opens its install question here, and no take begins
    // behind it (the DAW would otherwise record while the narrator is still being asked, and while it downloads).
    // A check the press gave up on never opens the question (`over`): one press has one outcome.
    const modelChecked = await limited('modelCheck', (over) => {
      // Given up on by the limit, or left by a chapter change: a question opened now would arrive over another chapter.
      const abandoned = () => over() || !current();
      return latest.current.session.ensureModel(undefined, undefined, abandoned);
    });
    if (!current()) return false;
    // A check that has not answered by its limit claims nothing, as a list that cannot be read claims nothing: the press goes on, and the listening start
    // (which says `asset_required` for a missing model) is the authority. A slow check means files to read, so the model is there (#3432).
    if (!modelChecked.timedOut && !modelChecked.value) return false;
    // Each wait can outlast the narrator's stay: a press whose Booth was left, or whose chapter changed, ends quietly (no take, no cue, no message).
    if (!current()) return false;
    // With the app's own recorder the page knows, from the one list Record options shows, when no microphone can be used (none chosen among several, none listed, the
    // chosen one unplugged): the take does not begin on a guess, and the sentence is the one the host gives (#2810).
    const micProblem = options.micProblem?.();
    if (micProblem) {
      overlay.dismissTopic(PRESS_NOTE_TOPIC);
      overlay.toast(micProblem, { tone: 'error', topic: PRESS_TOPIC });
      return false;
    }
    // A cold read ends first: its session is not the take's (it keeps no reading and its flags are not the take's), and the take
    // starts from the real cursor, never from the ghost. Its stop is not waited for before the DAW is asked: the sidecar can take
    // seconds to let go (up to its kill at 8 s), and the take's listening starts once it has (#3221).
    const from = realWord();
    const endedColdRead = latest.current.coldRead;
    const ended = endColdRead();
    takeAt.current = typeof punch === 'number' ? punch : recordedEnd;
    // Listening and the DAW start together: loading the speech model takes seconds (docs/research/record-press-timeline.md), and the
    // DAW's pre-roll runs meanwhile instead of after it. A take is still never kept without listening, unless the
    // narrator stopped it first: a session that fails stops the recording at once, and what it recorded is taken back (inside REAPER's pre-roll it
    // has recorded nothing). A take the narrator stopped while the listening was starting is kept (`stoppedWhileStarting`).
    // The app's own recorder has no pre-roll and keeps its file from the first instant, so it starts once listening has.
    // A session whose stop is still in flight is not one to join (a take would record unheard behind it): wait for it to end, then start its own.
    // A stop the host never finishes (`stopAndWait` gives up) leaves a session that will not listen: the press starts its own, and if the host refuses
    // that, the take is dropped with the usual sentence, never recorded unheard in silence.
    // Nor is the session of a take a Booth was left with: that take is over, or this press would have been refused (#3452).
    const leftOver = leftSession?.epoch === listeningSessionEpoch();
    const waitedForStop = leftOver || latest.current.session.phase === 'stopping';
    if (waitedForStop) {
      await latest.current.session.stopAndWait();
      if (!current()) return false;
    }
    // A start a stopped press left unanswered is waited for first, whatever the host says of it so far.
    const owed = abandonedStart();
    const listen = endedColdRead || waitedForStop || owed !== null || !latest.current.session.active;
    // The session this press owns (`listeningClaims.ts`): one it starts, or one a cancelled press began that this press joined. It lets the session go
    // only while it is still the owner, so a press that outlived its Booth never ends the listening of the press after it.
    // While a start is still owed, the claim waits until it has answered: that start's session is then still its own press's to let go, wherever this one is.
    let claim = !listen ? joinListening() : owed ? null : claimListening();
    pressClaim.current = claim;
    // The press now holds the session (a join with no claim included, which no start tells the hook of): a stop-failed sentence from before it no longer describes it, and its Retry would stop the take's listening.
    latest.current.session.sessionJoined();
    // Past its limit the start has not answered: the session may still come up, and a stop sent now would reach a host that is not listening yet. The
    // claim is kept for the late answer (below), which is the one that lets it go.
    let unanswered = false;
    let stoppedEarly = false;
    let stoppedAt = 0;
    // The listening of a take the narrator stopped failed: the take stays (nothing they stopped is taken back), and they are told while it is still news.
    const sayStoppedUnheard = (reason: string) => {
      // The host's own reason goes to the run log, not onto the screen.
      logUi('ui.record', `Listening did not start for a take the narrator stopped: ${reason || 'no reason given'}`);
      // Nor once a newer press has begun: it would stand over that take and speak of another one.
      if (newestPress.current !== press || (stoppedEarly && Date.now() - stoppedAt > STOPPED_UNHEARD_SAYS_MS)) return;
      overlay.toast('The take you stopped is kept, but the text could not follow your voice during it.', { tone: 'error', topic: PRESS_TOPIC });
    };
    const letGo = () => {
      if (!unanswered && releaseListening(claim)) latest.current.session.stop();
    };
    // A session another press is still starting (its Booth may be gone): this press waits for its answer, so a start that then fails does not leave a
    // take recording with nothing following it.
    const joinsStarting = !listen && latest.current.session.phase === 'starting';
    const together = !recordsInApp(control.capabilities?.daw);
    listenStarting.current = listen;
    // A Stop ends the wait for the listening, whichever press began it (#4589): the narrator ended this take, so Record is not held for it. The
    // session may still come up, and then its claim lets it go.
    // Kept so that only this press clears its own: an older press settling later leaves a newer one's alone.
    let endMine: (() => void) | null = null;
    const stopped = (abandon?: () => void) =>
      new Promise<{ ok: true; reason: string }>((resolve) => {
        endMine = () => {
          endMine = null;
          stoppedEarly = true;
          stoppedAt = Date.now();
          unanswered = true;
          abandon?.();
          resolve({ ok: true, reason: '' });
        };
        stopEndsWait.current = endMine;
      });
    const clearMine = () => {
      if (stopEndsWait.current === endMine) stopEndsWait.current = null;
    };
    const hearing = listen
      ? (() => {
          const startOwn = async () => {
            await ended;
            if (owed) await settleAbandonedStart(owed, () => latest.current.session.stopAndWait());
            // Stopped, or the Booth left or the chapter changed, before it was asked (a cold read, or an earlier start, still ending): nothing is started.
            if (stoppedEarly || !mounted.current || !current()) {
              unclaimListening(claim);
              return { ok: true, reason: '' };
            }
            if (owed) pressClaim.current = claim = claimListening();
            const listening = await limited(
              'listening',
              latest.current.session.start({ ...(endedColdRead ? { startWord: from } : {}), forRecord: true }).then((answer) => {
                if (stoppedEarly && !answer.ok) {
                  unclaimListening(claim);
                  if (mounted.current && current()) sayStoppedUnheard(answer.reason);
                } else if (stoppedEarly && releaseListening(claim)) latest.current.session.stop();
                return answer;
              }),
              // The session came up after the press gave up on it: let it go, unless a newer press owns it now. The take that was kept is not
              // followed (#3389), so one still running is let go too. One that failed owns nothing.
              (late) => {
                if (!late.ok) return unclaimListening(claim);
                if (releaseListening(claim)) latest.current.session.stop();
              },
            );
            return listening.timedOut ? { ok: false, reason: 'no answer in time', timedOut: true as const } : listening.value;
          };
          const own = startOwn();
          return Promise.race([own, stopped(() => abandonStart(own))]).finally(clearMine);
        })()
      : joinsStarting
        ? (() => {
            const session = latest.current.session;
            const up = session.whenUp();
            void up.then((answer) => {
              if (!answer.ok) return unclaimListening(claim);
              if (stoppedEarly && releaseListening(claim)) session.stop();
            });
            return Promise.race([
              limited('listening', up).then((waited) => (waited.timedOut ? { ok: false, reason: 'no answer in time', timedOut: true as const } : waited.value)),
              stopped(),
            ]).finally(clearMine);
          })()
        : Promise.resolve({ ok: true, reason: '' });
    // A listening that has not answered by now is said, and from then on the take is kept whatever the listening does (#3389).
    let slow = false;
    const slowTimer =
      listen || joinsStarting
        ? setTimeout(() => {
            if (!current() || newestPress.current !== press || stoppedWhileStarting.current || calledOff.current) return;
            slow = true;
            // With a DAW the sentence is about the take that records; with none running there is nothing to say.
            if (together && !latest.current.recording) return;
            const recorder = together ? recorderName(control.capabilities?.daw) : null;
            overlay.toast(notFollowingYet(recorder), { topic: LISTENING_SLOW_TOPIC, durationMs: TOAST_MAX_MS });
          }, LISTENING_SLOW_MS)
        : undefined;
    const answered = hearing.finally(() => {
      clearTimeout(slowTimer);
      if (newestPress.current === press) overlay.dismissTopic(LISTENING_SLOW_TOPIC);
    });
    const [heard, started] = await (
      together
        ? Promise.all([answered, control.toggle(punch, { current, calledOff: isCalledOff })])
        : answered.then(async (answer) => [answer, answer.ok && (await control.toggle(punch, { current, calledOff: isCalledOff }))] as const)
    ).finally(() => {
      // A press that was called off and replaced leaves the newer press's own flag alone.
      if (newestPress.current === press) listenStarting.current = false;
    });
    // A start the host refused or failed owns nothing: the session still running, if any, stays with whoever began it. (One that has not answered
    // by its limit keeps the claim: its late answer is let go by the owner.)
    const heardTimedOut = 'timedOut' in heard && heard.timedOut === true;
    unanswered = unanswered || (listen && heardTimedOut);
    // A joiner that gave up waiting (its limit passed with no word from the host) while it was the owner: a session that came up unheard is stopped here,
    // since no answer will reach anyone (the press that began it was answered before this one owned the session, or its Booth is gone).
    const gaveUpAsOwner = !listen && heardTimedOut && ownsListening(claim);
    if (!heard.ok && !unanswered) unclaimListening(claim);
    if (gaveUpAsOwner) void latest.current.session.stopIfRunning();
    // Cancelled while it waited (the Booth was left, the chapter changed): nothing is said on whatever page the narrator is on now.
    if (!current()) {
      // The listening this press owns is let go, once; one a newer press joined is that press's now.
      letGo();
      // The listening ended without following the take and this press no longer owns the take: it acts on nothing, and the page on screen decides.
      if (started) tellPageUnfollowed(press);
      return started;
    }
    // Called off, and no take runs: the listening goes, and what there is to say has been said.
    if (calledOff.current && !started) {
      letGo();
      return false;
    }
    if (stoppedWhileStarting.current) {
      // The narrator pressed Stop while the listening was starting and the DAW stopped at once: the listening, if it came up, is let go and nothing is said.
      stoppedWhileStarting.current = false;
      letGo();
      if (!heard.ok) sayStoppedUnheard(heard.reason);
      return false;
    }
    // A listening that hung while the DAW records keeps the take, unfollowed (#3389): nothing recorded is taken back. A quick failure still is.
    // A claim still unanswered is left to the late answer above, which lets the session go; one that failed has been given back already.
    if (!heard.ok && together && started && (slow || heardTimedOut)) {
      logUi('ui.record', `Listening ${slow ? 'did not follow' : 'failed'} for a take that is kept: ${heard.reason || 'no reason given'}`);
      overlay.dismissTopic(PRESS_NOTE_TOPIC);
      // Said only of a take still running: one already ended (a Stop in the DAW) has nothing left to keep.
      if (latest.current.recording) overlay.toast(KEPT_UNFOLLOWED, { topic: LISTENING_SLOW_TOPIC, durationMs: TOAST_MAX_MS });
      return true;
    }
    if (!heard.ok) {
      const kept = started && !(await dropUnheardTake());
      if (!kept && startAtPress.current !== null) {
        setMovedTo(startAtPress.current);
        chosenAt.current = wordAtPress.current;
      }
      // A report only: the narrator fixes the microphone or the model (Levels, Settings) and presses Record, which is the retry (#5046).
      const timedOut = 'timedOut' in heard && heard.timedOut;
      // A listening that never answered is its own sentence: the take ran meanwhile, so it is not said to have not started (the reason goes to the run log).
      if (timedOut) logUi('ui.record', 'Listening did not answer in time; the take it belonged to was dropped.');
      overlay.dismissTopic(PRESS_NOTE_TOPIC);
      overlay.toast(
        timedOut
          ? kept
            ? 'The text could not follow your voice in time, and the take is still in the DAW.'
            : 'The take was taken back because the text could not follow your voice in time.'
          : listeningFailedSentence(heard.reason, kept),
        { tone: 'error', topic: PRESS_TOPIC },
      );
      return false;
    }
    if (!started) letGo();
    // The take that runs now ends the claim with itself (the take-ended effect stops the session), so no stale owner outlives it.
    else takeClaim.current = claim;
    return started;
  };
  // The press under way, settled with whether its take is running: a second press, or a Stop that waits for listening, reads it.
  const starting = useRef<Promise<boolean> | null>(null);
  /** The press whose punch is starting on the passage's own voice; a press called off or left behind holds nothing. */
  const passageVoiceHeld = useRef<number | null>(null);
  // A Stop was pressed while this press's listening was still starting.
  const stoppedWhileStarting = useRef(false);
  // Set while a press waits for its listening; an accepted Stop ends the wait.
  const stopEndsWait = useRef<(() => void) | null>(null);
  // Which press is current: leaving the Booth or changing chapter makes every press in flight stale (see `beginOnce`).
  const pressToken = useRef(0);
  // Which take is running: a roll's answer is for the take it was asked in.
  const takeSeq = useRef(0);
  // The take runs: listening that moved on while the press waited is put back on the held word, and the reading is held until it says it is there
  // (or, should the seek be lost, for SEEK_ECHO_MS).
  const seeking = useRef(false);
  const heardElsewhere = useCallback((): boolean => {
    const now = latest.current;
    if (!now.session.active || !now.session.session.script) return false;
    // The tracker's own word, not the paced one, which is still a step behind just after a report.
    const heard = positionInScript(now.spans, now.paragraphs, now.session.session.cursor);
    const unit = heard && unitAtPosition(now.paragraphs, now.units, heard);
    return Boolean(unit && (unit.cur !== now.at.cur || unit.wcur !== now.at.wcur));
  }, []);
  useEffect(() => {
    if (!recording) return;
    const word = realWord();
    if (word === null || !heardElsewhere()) return setStartOut(false);
    seeking.current = true;
    latest.current.session.seek(word);
    const giveUp = setTimeout(() => setStartOut(false), SEEK_ECHO_MS);
    return () => {
      seeking.current = false;
      clearTimeout(giveUp);
    };
  }, [recording, realWord, heardElsewhere]);
  useEffect(() => {
    if (!seeking.current || heardElsewhere()) return;
    seeking.current = false;
    setStartOut(false);
  }, [session.session.cursor, heardElsewhere]);
  useEffect(() => {
    takeSeq.current += 1;
    // The roll's timeout advice (press R again) is stale once the take is over.
    if (!recording) overlay.dismissTopic(ROLL_TIMEOUT_TOPIC);
    // What was said of the voice a take started on goes with that take (#5055).
    if (!recording) overlay.dismissTopic(VOICE_UNSET_TOPIC);
    // A new take is under way: the sentence about a past roll has been read.
    else overlay.dismissTopic(ROLL_LANDED_TOPIC);
  }, [recording, overlay]);
  // How many rolls the DAW answered ok: a late refusal is dropped when a later roll went through.
  const rollsOk = useRef(0);
  const mounted = useRef(true);

  const roll = useRoll(
    {
      capabilities: control.capabilities,
      recording,
      startedByApp: control.startedByApp,
      phraseCount: units.length,
      phrase: at.cur,
      punchAt: movedTo,
      chosen: () => movedRef.current,
      cold: coldMode,
      placeKey: (phrase) => {
        const word = chosenAt.current?.cur === phrase ? chosenAt.current : latest.current.at;
        return { word: `${recordId}:${phrase}:${word.cur === phrase ? word.wcur : 0}`, stamp: placeStamp };
      },
      paragraphOf: (phrase) => bodyParagraphIndex(paragraphs, units[phrase]?.paragraphIndex ?? 0),
      hasAudio: () => recordedRef.current || tookThisRun(projectFolder, recordId),
      punchTarget: (phrase) => {
        // The word the narrator chose, in its paragraph: the take records exactly there, not at the start of its sentence. The word is asked for alone, so
        // where the host puts the end of a sentence never matters. `chosenAt` is read before `at`: a click and Record in one task see the click.
        const { at, paragraphs: text, units: phrases } = latest.current;
        const unit = phrases[phrase];
        const word = chosenAt.current?.cur === phrase ? chosenAt.current : at.cur === phrase ? at : null;
        const here = word && positionOf(text, phrases, word);
        // No word to start from is never guessed at (as the sentence's first word): the narrator is asked to choose one.
        if (!unit || !here || here.paragraphId !== unit.paragraphId) {
          return Promise.resolve({ outcome: 'refused' as const });
        }
        const range = wordRangeOf(text, unit, here.word);
        if (!range) return Promise.resolve({ outcome: 'refused' as const });
        const ask = (from: number, to: number) => voiceTracks.boothPunchTarget(recordId, range.paragraphId, from, to);
        const asked = ask(range.from, range.from);
        if (range.from <= 0) return asked;
        // The chosen word was never heard (it was dropped): the take still goes where it was chosen, right after the last word heard before it in its
        // paragraph, not at the end of the chapter's audio. Nothing heard before it either: the take goes on from the end of the audio.
        return asked.then(async (answer) => {
          if (answer.outcome !== 'never_recorded') return answer;
          const before = await ask(0, range.from - 1);
          // The start of the chapter's audio is no "last word heard": it is where the chapter's first word is, not what comes before this one (#5039).
          const heard = before.outcome === 'found' && before.reason !== 'chapter_start' && before.end !== undefined;
          return heard ? { ...before, start: before.end } : answer;
        });
      },
      takeSeconds: seconds,
    },
    {
      roll: async (_phrase, { confirmed }) => {
        // Bounded: a roll the DAW never answers must not hold R, and the take under it, for good. Past the limit the take may still be recording
        // from before the roll, or already rolling; the sentence says to look. A roll that lands later is checked against the take it was for (#3409).
        // A roll starts the take again: what was said about following the one before goes with it.
        overlay.dismissTopic(LISTENING_SLOW_TOPIC);
        const rollsBefore = rollsOk.current;
        const take = takeSeq.current;
        /** One short sentence for a roll that lands when its press is no longer current: it replaces the roll's timeout sentence, whose advice is stale. */
        const landed = () => {
          overlay.dismissTopic(ROLL_TIMEOUT_TOPIC);
          overlay.toast(rollLandedSentence(control.capabilities?.daw), {
            tone: 'error',
            topic: ROLL_LANDED_TOPIC,
          });
        };
        const asked = await limited('roll', daw.roll(recordId, takeAt.current + latest.current.elapsed(), { confirmed }), (late) => {
          // The app does nothing to the DAW for an answer it stopped waiting for: it cannot tell the roll's recording from the narrator's own, so a stale
          // continuation never stops one (#3320). The narrator is told, and decides in the DAW.
          if (!late.ok) {
            // A refusal means no roll happened. It is said only for the take it was about, and not over a later roll that went through.
            if (!(mounted.current && latest.current.recording) || rollsOk.current !== rollsBefore) return;
            return void overlay.toast(`A roll the Booth stopped waiting for was refused, so nothing was rolled: ${late.refused ?? late.message}`, {
              tone: 'error',
            });
          }
          landed();
        });
        if (!asked.timedOut) {
          if (!asked.value.ok) return asked.value;
          // Landed ok after the take it was for is over (Stop, Stop and leave, left the Booth, a newer take): nothing is logged or moved, and the narrator is told,
          // because the DAW's roll is stop, move, record again and may have left it recording.
          if (!mounted.current || !latest.current.recording || take !== takeSeq.current || control.stopping()) {
            landed();
            return { ok: false, changed: false, undoSteps: 0, message: '' };
          }
          rollsOk.current += 1;
          return asked.value;
        }
        // The take ended meanwhile (the DAW's own stop was announced): the sentence about a take that may still be recording would contradict it.
        if (!mounted.current || !latest.current.recording) return { ok: false, changed: false, undoSteps: 0, message: '' };
        // Said here as an error, like the other limits; the empty message tells the roll hook there is nothing more to say.
        overlay.toast(rollTimeoutSentence(control.capabilities?.daw), {
          tone: 'error',
          topic: ROLL_TIMEOUT_TOPIC,
        });
        return { ok: false, changed: false, undoSteps: 0, message: '' };
      },
      pause,
      resume: resumeTake,
      echoesStop: control.echoesStop,
      beginTake: async (punch) => {
        // One start at a time: a second press while this one runs (a double tap, a pedal's bounce) starts nothing more.
        if (starting.current) return;
        const token = pressToken.current;
        let kept = (_value: boolean) => {};
        const mine = new Promise<boolean>((resolve) => (kept = resolve));
        starting.current = mine;
        calledOff.current = false;
        setBeginning(true);
        try {
          const started = await beginOnce(punch ?? (fromEnd.current ? 'end' : undefined), () => token === pressToken.current);
          // A press that started no take leaves nothing to say of its voice to a later one.
          if (!started) voiceNote.current = null;
          kept(started);
        } finally {
          kept(false);
          // A press called off before the DAW had it gave its place up: a newer one may hold it now.
          if (starting.current === mine) {
            starting.current = null;
            calledOff.current = false;
            setBeginning(false);
          }
        }
      },
      whenAppended: (say) => {
        appendedNote.current = say;
      },
      releaseVoice: () => {
        passageVoiceHeld.current = null;
      },
      settleText: () => extras.current.textRead?.() ?? null,
      dropTextWait: () => extras.current.dropTextWait?.(),
      settleVoice: () => {
        const out = extras.current.voiceChoiceOut?.();
        if (!out) return null;
        const token = pressToken.current;
        overlay.dismissTopic(PRESS_TOPIC);
        return waitForVoice(out).then(() => token === pressToken.current);
      },
      chooseVoice: async (trackGuid) => {
        const token = pressToken.current;
        // From here to the press's end the take's voice is the passage's: a voice key meanwhile would move the punch to another track (#4380).
        passageVoiceHeld.current = token;
        // A voice pressed and not yet answered goes first, so the host never gets it after the passage's own voice.
        const out = extras.current.voiceChoiceOut?.();
        if (out) await limited('voiceChoice', out);
        if (token !== pressToken.current) return false;
        const chosen = await limited(
          'voiceChoice',
          voiceTracks.boothVoiceSet(recordId, trackGuid).catch(() => null),
        );
        if (chosen.timedOut) return false;
        const answer = chosen.value;
        // The narrator has left (or changed chapter) since: the press is over.
        if (token !== pressToken.current) return false;
        // A flat chapter has one track and nothing to choose. Anything else not chosen: the take goes after the last audio instead (useRoll).
        return Boolean(answer) && (answer!.outcome !== 'refused' || answer!.reason === 'flat');
      },
      clearStart: () => {
        letGoPhrase.current = movedRef.current;
        setMovedTo(null);
        rememberStart(null);
      },
      moveTo: (phrase) => {
        const now = latest.current;
        const keep = phrase === now.at.cur ? now.at.wcur : 0;
        const to = placeOf(now.paragraphs, now.units, { cur: phrase, wcur: keep });
        const prev = placeOf(now.paragraphs, now.units, now.at);
        if (to && prev) writer.roll(to, prev, now.elapsed());
        // The roll goes back in the DAW from the take's time; the cursor stays on the word the voice is on, it is not sent to the sentence's start.
        moveTo({ cur: phrase, wcur: keep });
      },
      logPunch: (punch) => setPunches((list) => [...list, punch]),
      // What is said of the take that is starting stands in front of what the last take left, its "Take saved" and Undo included.
      notify: (sentence, topic) => void overlay.toast(sentence, topic ? { topic, answer: topic === PRESS_NOTE_TOPIC } : undefined),
      refuse: pressRefusal,
      dropRefusal: () => overlay.dismissTopic(PRESS_TOPIC),
    },
    { overlay },
  );
  const { hold } = roll;
  /**
   * The one way a narrator's control moves the reading: the arrow keys, Next and Back one phrase, a word click, a find jump and the
   * toolbar. While a press is under way (the lookup, the checks, the record start) the take is about to record at the spot the press chose, so
   * the reading stays there and one sentence says why; the overlay merges a repeated message, so a held key is one toast. A take's own moves (`roll.moveTo`, the voice
   * following) use `moveTo` and are not asked.
   */
  const { pressUnderway } = roll;
  const moveBlocked = useCallback((): boolean => {
    if (!pressUnderway()) return false;
    notify(START_BUSY_MOVE);
    return true;
  }, [pressUnderway, notify]);
  const moveReading = useCallback(
    (next: UnitPosition, choose = true, force = false, remember = true) => {
      if (moveBlocked()) return;
      fromEnd.current = false;
      overlay.dismissTopic(TOP_TOPIC);
      // One rule for where a take starts (#3858): before a take, a move that changes the reading's phrase IS the narrator's choice of start (a click,
      // an arrow, Next phrase, a find or bookmark jump, a pickup line), so Record starts where the text shows, also on the phrase where the
      // recording ends. Where the Booth itself puts the reading (`choose` false: the resume point on opening) nothing is chosen. During a take the voice owns the cursor: a move there only drops a start chosen earlier. One that
      // does not move the reading (an arrow at the end) changes nothing, unless `force` (a pickup line is an explicit entry even on the phrase the
      // cursor is on).
      const now = latest.current;
      const phrase = clamp(next.cur, 0, now.units.length - 1);
      const retry = letGoPhrase.current === phrase;
      letGoPhrase.current = null;
      // A word of the sentence the reading is on is a choice too: the take records where the narrator pointed, not where the last one stopped.
      if (phrase !== now.at.cur || next.wcur !== now.at.wcur || force || retry) {
        setMovedTo(choose && !now.recording ? phrase : null);
        chosenAt.current = choose && !now.recording ? { cur: phrase, wcur: next.wcur } : null;
        const kept = remember && chosenAt.current ? positionOf(now.paragraphs, now.units, chosenAt.current) : null;
        if (!now.recording) rememberStart(kept);
      }
      moveTo(next);
    },
    [moveBlocked, moveTo, setMovedTo, rememberStart, overlay],
  );
  // Back to the top (#5039): the chapter's first word, chosen as a click on it chooses it, so Record starts there. It starts no take and touches no
  // audio; what Record will do there is the line beside Record.
  const backToTop = useCallback(() => {
    const now = latest.current;
    if (now.recording) return notify(NOT_WHILE_RECORDING, TOP_TOPIC);
    if (now.units.length === 0) return notify(NOTHING_TO_READ, TOP_TOPIC);
    if (moveBlocked()) return;
    const atTop = now.at.cur === 0 && now.at.wcur === 0;
    moveReading(START, true, true);
    if (atTop && !recordedRef.current && !tookThisRun(projectFolder, recordId)) notify(TOP_ALREADY, TOP_TOPIC);
  }, [notify, moveBlocked, moveReading, projectFolder, recordId]);
  // Where the recording ends (#5041): why there is nowhere to go, or null.
  const through = options.recordedThrough;
  // A chapter recorded to the end has no end to go to, but End still lets a start chosen there go: the one key back (#5061).
  const endOff = through?.complete
    ? movedTo === null
      ? END_COMPLETE
      : null
    : recordedRef.current || through || endRef.current || tookThisRun(projectFolder, recordId)
      ? null
      : END_NOTHING;
  /** The furthest word known to be where the recording ends: the chapter's recorded words, and where the DAW's audio ends. */
  const endOfRecording = (): UnitPosition | null => {
    const { paragraphs: text, units: phrases } = latest.current;
    // With no take since the chapter opened, the recorded words say it, as they chose where it opened; after one, whichever reaches furthest, where
    // that take stopped included: it may have read on past the old end while the audio's end is still being looked up.
    const recorded = through && !through.complete ? afterRecorded(text, through) : null;
    // Every take of this visit taken back: where the chapter opened, whatever was followed since (the host still counts the words followed).
    const before = takes.length > 0 && standing.length === 0 && opened?.why === 'recording' ? opened : null;
    const places = before ? [before] : recorded && adoptedTakes.current === 0 ? [recorded] : [recorded, endRef.current, keptStanding];
    return places.reduce<UnitPosition | null>((furthest, place) => {
      const unit = place && unitAtPosition(text, phrases, { paragraphId: place.paragraphId, word: place.word });
      return unit && (!furthest || unit.cur > furthest.cur || (unit.cur === furthest.cur && unit.wcur > furthest.wcur)) ? unit : furthest;
    }, null);
  };
  // Go to where the recording ends (#5041, End): the text goes there with no start chosen, as when the chapter opens, so Record goes on from there.
  const goToEnd = () => {
    const now = latest.current;
    if (now.recording) return notify(NOT_WHILE_RECORDING, TOP_TOPIC);
    if (now.units.length === 0) return notify(NOTHING_TO_READ, TOP_TOPIC);
    if (moveBlocked()) return;
    if (through?.complete) {
      // Back to where the chapter opened, with nothing chosen.
      if (movedRef.current !== null) {
        const unit = opened && unitAtPosition(now.paragraphs, now.units, { paragraphId: opened.paragraphId, word: opened.word });
        moveReading(unit ?? START, false, true);
      }
      fromEnd.current = true;
      return notify(END_COMPLETE, TOP_TOPIC);
    }
    if (endOff) return notify(endOff, TOP_TOPIC);
    const end = endOfRecording();
    const there = movedRef.current === null && end !== null && end.cur === now.at.cur && end.wcur === now.at.wcur;
    moveReading(end ?? now.at, false, true);
    // After the move, which lets it go: the next take goes after the last audio, never over what follows the DAW's cursor.
    fromEnd.current = true;
    if (there) notify(END_ALREADY, TOP_TOPIC);
    else if (!end) notify(END_UNKNOWN, TOP_TOPIC);
  };
  const endOffNow = useRef(endOff);
  endOffNow.current = endOff;
  const endCommand = useRef(goToEnd);
  endCommand.current = goToEnd;
  // The notice is about this chapter, so a take that starts or ends, another chapter and leaving the Booth take it away ("Not while recording"
  // goes with its take).
  useEffect(
    () => () => {
      overlay.dismissTopic(TOP_TOPIC);
    },
    [overlay, recordId, recording],
  );
  // A start still waiting for the host or a check must not begin a take once the chapter has changed or the Booth is left. It does not go
  // silently either: the press is answered where the narrator is now (#5027). Filled below, where what is under way is known.
  const droppedPress = useRef<() => string | null>(() => null);
  const { cancelStart } = roll;
  useEffect(
    () => () => {
      const dropped = droppedPress.current();
      if (dropped) overlay.toast(dropped, { tone: 'error', topic: DROPPED_PRESS_TOPIC });
      cancelStart();
      pressToken.current += 1;
    },
    [recordId, cancelStart, overlay],
  );
  // The newest press this page began, and the report of a press left behind by a chapter change whose listening ended without following its take.
  const newestPress = useRef(0);
  const [unfollowed, setUnfollowed] = useState<number | null>(null);
  // The session this page started for a take it adopted: in flight, and whether it came up. Either way the take is this page's to follow, not the report's.
  const ownStart = useRef(false);
  const ownFollowed = useRef(false);
  const ownFailed = useRef(false);
  // The takes that have begun on this page so far: a continuation that waits checks its take is still the newest.
  const recordIdNow = useRef(recordId);
  recordIdNow.current = recordId;
  const handedClaim = useRef<ListeningClaim | null>(null);
  const [ownStarted, setOwnStarted] = useState(0);
  const unfollowedSaid = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const report = (press: number) => setUnfollowed((last) => Math.max(last ?? 0, press));
    pagesOnScreen.push(report);
    const takeOver = (claim: ListeningClaim, recordId: string): boolean => {
      if (!latest.current.recording || recordIdNow.current !== recordId) return false;
      takeClaim.current = claim;
      handedClaim.current = claim;
      // The session is this take's now: a stop of its own that failed earlier is not to be retried under it, nor its sentence kept.
      latest.current.session.sessionJoined();
      return true;
    };
    takeOverFollowers.push(takeOver);
    return () => {
      mounted.current = false;
      // A claim handed to this Booth ends with it: the take can end while the narrator is away, and nothing would then release the session.
      if (handedClaim.current !== null && releaseListening(handedClaim.current)) latest.current.session.stop();
      handedClaim.current = null;
      pagesOnScreen.splice(pagesOnScreen.indexOf(report), 1);
      takeOverFollowers.splice(takeOverFollowers.indexOf(takeOver), 1);
      overlay.dismissTopic(ROLL_TIMEOUT_TOPIC);
    };
  }, [overlay]);
  // Record shows a press at once: from the press (the lookup of a chosen start, the checks, the start tone) until the take starts or is refused.
  const startPending = !recording && (roll.lookingUp || beginning);
  // While a press is starting its mode is settled: the menu's choice is locked, and the jump menu and the mode switch change nothing (#4380).
  const startPendingRef = useRef(startPending);
  startPendingRef.current = startPending;
  const modeSettled = useCallback(() => startPendingRef.current || Boolean(extras.current.voiceTakeQueued?.()), []);
  // A take that records has its voice: a key from here switches the recording, whatever the press is still waiting for.
  useEffect(() => {
    if (recording) passageVoiceHeld.current = null;
  }, [recording]);

  // The listening this page starts for a take it adopted from the DAW: in flight, whether it came up, whether it failed (null: nothing was asked for).
  const followAdoptedTake = (take: number, begin: () => Promise<{ ok: boolean; reason: string } | null>, owed: Promise<unknown> | null = null): void => {
    ownStart.current = true;
    ownFollowed.current = false;
    // The session this start brings up is this page's, through a claim (`listeningClaims.ts`), so a late answer lets go only what it started.
    // With a start still owed, the claim is made once that one has answered, as a Record press makes it.
    const ask = () => {
      const claim = claimListening();
      const forChapter = recordIdNow.current;
      return begin()
        .then((result) => {
          if (result === null || !result.ok) unclaimListening(claim);
          // The take ended, or the Booth was left, while the start was out (a host answers a start it was asked to stop once it is up): the session it
          // brought up follows nothing, and nothing else would stop it. The take that is still this one keeps the claim, and its end lets the session go.
          else if (!mounted.current || !latest.current.recording || adoptedTakes.current !== take) {
            // A Booth mounted since (the narrator left and came back while the take recorded) follows that take: it takes the claim over, stops nothing here.
            const handedOver = !mounted.current && ownsListening(claim) && handListeningToPageOnScreen(claim, forChapter);
            if (!handedOver && releaseListening(claim)) latest.current.session.stop();
          } else takeClaim.current = claim;
          ownFollowed.current = result?.ok === true && ownsListening(claim);
          // A start refused because the host's session is already up (the press's own, still starting) is not a failure of this page's listening.
          ownFailed.current = result !== null && !result.ok && !/already running/i.test(result.reason);
        })
        .catch((error: unknown) => {
          unclaimListening(claim);
          ownFailed.current = true;
          logUi('ui.record', `The listening for an adopted take could not be asked for: ${apiErrorMessage(error)}`);
        });
    };
    void (owed ? settleAbandonedStart(owed, () => latest.current.session.stopAndWait()).then(ask) : ask()).finally(() => {
      ownStart.current = false;
      setOwnStarted((n) => n + 1);
    });
  };
  // The adopted take whose listening could not be asked for yet (the microphone not read, or none to use): asked once it can be (#4430).
  const owedListening = useRef<number | null>(null);
  const startOwed = (take: number, options?: { startWord: number | null }) => {
    if (latest.current.session.canStart) return latest.current.session.start(...(options ? [options] : [])); /* adopted take */
    owedListening.current = take;
    return null;
  };
  useEffect(() => {
    const take = owedListening.current;
    if (take === null || !recording || !session.canStart) return;
    owedListening.current = null;
    // A press or the page's own session got there first: nothing more is asked.
    if (adoptedTakes.current !== take || latest.current.stoppedListening || session.active || listenStarting.current) return;
    followAdoptedTake(take, () => latest.current.session.start() /* adopted take */);
  });
  // A take started or ended: the timer, the listening session and the passage map's run follow the Record control.
  const was = useRef(recording);
  useEffect(() => {
    if (was.current === recording) return;
    was.current = recording;
    // What was said about following is about the take that just ended: it never stands, or comes back, over no take or the next one (#3389).
    if (!recording) overlay.dismissTopic(LISTENING_SLOW_TOPIC);
    owedListening.current = null;
    const now = latest.current;
    const place = placeOf(now.paragraphs, now.units, now.at);
    if (recording) {
      const take = ++adoptedTakes.current;
      takeKept.current = false;
      takeDropped.current = false;
      overlay.dismissTopic(CHECK_OFFER_TOPIC);
      // A take the DAW started is not the app's to have saved: its toasts say it ended, not "Take saved".
      takeByDaw.current = !now.startedByApp;
      // The last take's "Take saved" and its Undo are about a take that is over: a take started in the DAW takes them away; the app's own press leaves them to expire.
      if (!now.startedByApp) overlay.dismissUndo();
      setTakeNote('');
      setPaused(false);
      setBrowse(false);
      takeBegan.current = now.at.cur;
      // A take adopted from another chapter (opened with it still running) is that chapter's: it writes no run here (#3712).
      const takeOf = appTakeChapter();
      if (takeOf === undefined || takeOf === recordIdNow.current) noteTake(projectFolder, recordId);
      // The same chapter opened again with its take still running does not start a second run: the page that was left already wrote this take's (#3720).
      if (place && (takeOf === undefined || takeOf === recordIdNow.current) && !appTakeRunIsWritten()) writer.begin(place, takeAt.current);
      // A take begun while a session runs (the DAW's own Record joins it, with no claim and no start) holds that session: a stop that failed before it is
      // not to be retried under it, nor its sentence kept.
      // Except the session a Booth left on another chapter, for a take the DAW started: it is ended for a listening of this take's own (#3452). On its own chapter it has
      // the right text, and the take may be the same one. One still starting is left to its press, which reports a listening that never follows (#3409).
      const leftOver =
        !now.startedByApp && now.session.phase !== 'starting' && leftSession?.epoch === listeningSessionEpoch() && leftSession.chapter !== recordIdNow.current;
      // A stop of the app's may be out, from before this take (a press joins the session it meant): it is not kept on that session until the stop has answered,
      // and a stop the host takes leaves the take to start its own listening (below; #5046).
      const appStop = now.session.appStopOut();
      if (now.session.active && !leftOver && !appStop) now.session.sessionJoined();
      // The press starts this take's listening itself (beginOnce), after any cold read it is ending.
      if (listenStarting.current) return;
      // A take that began some other way (the DAW's own Record) during a cold read: the cold read ends and the take's session starts.
      // Either way the page asks for a listening of its own for the take it adopted, and a report about a left-behind press waits for the answer
      // (`ownStart` is set before the cold read's stop is awaited, so the gap between the two sessions is not read as nothing following the take).
      if (now.coldRead) {
        const from = realWord();
        followAdoptedTake(take, async () => {
          await endColdRead();
          // The cold read's stop can take seconds: the take may have ended meanwhile (the DAW stopped it, or Stop was pressed), another may have begun, or the
          // Booth may have been left. This continuation then owns no take, and starts nothing (it would leave a session running with nothing to follow).
          if (!mounted.current || !latest.current.recording || adoptedTakes.current !== take) return null;
          return startOwed(take, { startWord: from });
        });
      } else if (abandonedStart() || (now.session.active && leftOver)) {
        const owed = abandonedStart();
        const begin = async () => {
          if (!owed) await latest.current.session.stopAndWait();
          if (!mounted.current || !latest.current.recording || adoptedTakes.current !== take) return null;
          return startOwed(take);
        };
        followAdoptedTake(take, begin, owed);
      } else if (appStop) {
        followAdoptedTake(take, async () => {
          const took = await appStop;
          if (!mounted.current || !latest.current.recording || adoptedTakes.current !== take) return null;
          if (took) return startOwed(take);
          latest.current.session.sessionJoined();
          return null;
        });
      } else if (!now.session.active) {
        if (now.session.canStart) followAdoptedTake(take, () => now.session.start() /* adopted take */);
        else owedListening.current = take;
      }
      return;
    }
    if (unheard.current) {
      // A take whose listening failed (dropUnheardTake): it is not a take, so nothing is said, mapped or offered back.
      unheard.current = false;
      takeDropped.current = true;
      takeBegan.current = null;
      takeEntry.current = null;
      if (now.session.active) now.session.stop();
      endTakeClaim();
      setTakeTold(true);
      return;
    }
    // The Booth only stopped listening to a take the DAW is still recording (another lane or project): it did not end, so nothing is said of an end, no pickup is marked and no
    // check is offered. What this page wrote of it is closed, and the listening goes; the take is followed again when its lane answers again.
    if (now.stoppedListening) {
      if (place) void writer.stop(place, now.elapsed());
      if (now.session.active) now.session.stop();
      endTakeClaim();
      takeBegan.current = null;
      setTakeTold(true);
      return;
    }
    // A start chosen before the take is for the take that just ended: the next Record press starts where the recording ends, and does not
    // look the old spot up again or punch over it. A take that was refused or dropped never got here, so its start stays.
    setMovedTo(null);
    startAtPress.current = null;
    // A take the Booth only followed was not stopped here: the status says it ended, not that this window recorded it.
    const followed = takeByDaw.current;
    setTakeNote(followed ? takeEndedIn(recorderLabel) : `Stopped. Recorded ${timerText(now.elapsed())}.`);
    if (place) void writer.stop(place, now.elapsed());
    // A take ended by "Stop and leave" ends its listening for the same leave: retried after this page is gone.
    if (now.session.active) {
      if (leavingNow.current()) now.session.stopForLeave();
      else now.session.stop();
    }
    endTakeClaim();
    const said = endOfChapter.current;
    endOfChapter.current = false;
    const seconds = now.elapsed();
    // The notes of the press that started the take are about the running take: they go with it, so none covers what the stop says (#4455).
    if (!calledOffOut()) overlay.dismissTopic(PRESS_NOTE_TOPIC);
    const stop = now.position && { paragraphId: now.position.paragraphId, word: now.position.word };
    void tellStopped(false)
      .then(({ marked, take }) => {
        setTakes((all) => [...all, { seconds, entry: take.entry ?? null, stop }]);
        // A take that marked or added pickups says so in that toast, with its Undo; else the take says so here. For a take the DAW started that toast says it ended, so the
        // record control's own sentence that it ended goes: one message, not two saying the same.
        if (marked > 0) {
          if (followed) overlay.dismissTopic(TAKE_TOPIC);
          return;
        }
        // Undoing the take takes its check offer away too: there is no recording left to check (#4246).
        if (take.undoTake && take.entry !== undefined)
          overlay.toastUndo(TAKE_SAVED, take.undoTake, {
            entry: take.entry,
            topic: TAKE_MESSAGE_TOPIC,
            clears: [CHECK_OFFER_TOPIC, RECORDED_STALE_TOPIC],
            undone: takeUndone(take.title),
            ...undoHint.current,
          });
        else if (said) notify(TAKE_SAVED);
        // One low-key offer once the take has stopped, never while one runs (#2833): the same Check recordings the other pages open, off for the same reasons.
        if (!latest.current.checkGate) {
          overlay.toast(CHECK_OFFER, {
            topic: CHECK_OFFER_TOPIC,
            action: { label: CHECK_RECORDINGS_LABEL, onAction: () => void openCheckRecordings([recordId]) },
            durationMs: AFTER_TAKE_MS,
          });
        }
      })
      .finally(() => setTakeTold(true));
    if (now.position) setKept({ paragraphId: now.position.paragraphId, word: now.position.word });
  }, [recording, writer, tellStopped, notify, overlay, realWord, endColdRead, endTakeClaim, recordId, recorderLabel, setMovedTo, projectFolder]);
  // This page's own state at this moment decides (a take recording here, no session following it, no press of its own after the reporting one), and a
  // session still starting or stopping is waited out: the effect runs again when it settles. A report about a take this page never shows is forgotten.
  const { active: sessionActive } = session;
  // This effect is declared after the one that starts a take's session, so in the commit that adopts a take it already sees that session in flight.
  useEffect(() => {
    if (!recording) {
      overlay.dismissTopic(UNFOLLOWED_TOPIC);
      ownFollowed.current = false;
      ownFailed.current = false;
      unfollowedSaid.current = false;
    }
    if (unfollowed === null) return;
    if (newestPress.current > unfollowed) return setUnfollowed(null);
    if (!recording) {
      const forget = setTimeout(() => setUnfollowed(null), UNFOLLOWED_WAIT_MS);
      return () => clearTimeout(forget);
    }
    if (ownStart.current) return;
    if (ownFollowed.current) return setUnfollowed(null);
    if (sessionActive) return;
    setUnfollowed(null);
    // The page's own listening for the take failed too and said so: one sentence is enough.
    if (!ownFailed.current && !unfollowedSaid.current) sayTakeUnfollowed(overlay);
    unfollowedSaid.current = true;
  }, [unfollowed, recording, sessionActive, ownStarted, overlay]);

  // The end of the chapter (BO-1 item 2): the listening session heard the last word ("done") and then stopped itself, and
  // the take stops with it, through the Record control's own stop. Reading on past the end clears "done", and a session that stops
  // any other way leaves the take running.
  const reachedEnd = useRef(false);
  const heardStatus = session.session.position?.status;
  useEffect(() => {
    reachedEnd.current = recording && heardStatus === 'done';
  }, [recording, heardStatus]);
  const wasListening = useRef(session.active);
  useEffect(() => {
    const ended = wasListening.current && !session.active;
    wasListening.current = session.active;
    if (!ended || !reachedEnd.current || !latest.current.recording) return;
    reachedEnd.current = false;
    endOfChapter.current = true;
    void recordToggle(undefined, { automatic: true });
  }, [session.active, recordToggle]);

  // Leaving. The question holds the take while it is open; Yes stops the recording the app started and the listening with it.
  const markStopped = control.stopped;
  const { noteStop } = control;
  const latestDaw = useRef(control.capabilities?.daw);
  latestDaw.current = control.capabilities?.daw;
  const stopRecording = useCallback(
    async (options?: { deferTell?: boolean; dawTake?: boolean }): Promise<DawResult> => {
      const hold = options?.deferTell ? later : undefined;
      if (hold) {
        arrival.current = [];
        released.current = false;
      }
      // Set before the stop is asked, as the DAW's word that it ended can come first; put back if the stop is refused.
      const byDaw = takeByDaw.current;
      takeByDaw.current = false;
      // A stop that throws (the bridge is down) is a stop that did not go through, not an unhandled error.
      const stopAsked = await limited(
        'recordStop',
        // `dawTake`: the narrator's own yes to stopping a take they started in the DAW (#5052).
        appStop(() => stopForNarrator(daw, options?.dawTake)).catch((): DawResult => ({
          ok: false,
          changed: false,
          undoSteps: 0,
          message: unreachedSentence(recorderName(latestDaw.current)),
        })),
      );
      const result: DawResult = stopAsked.timedOut
        ? { ok: false, changed: false, undoSteps: 0, message: noAnswerSentence(recorderName(latestDaw.current)) }
        : stopAsked.value;
      if (!result.ok) takeByDaw.current = byDaw;
      // Undoable from the next page: a DAW's take is in the history before the page goes.
      if (result.ok && !recordsInApp(latestDaw.current)) await keepTake(result);
      // The take is over now: the leave guard that asked is waiting to go, and it must not see a take still running until the DAW's next heartbeat.
      if (result.ok) markStopped();
      // The Stop and leave / Stop and open press is a stop like any other: its second Enter or Space must not start a take on the page it opens (#3633).
      if (result.ok) noteStop();
      if (result.ok && latest.current.session.active) latest.current.session.stop();
      // Stopped on the way out: the take is told as saved, with its Undo, as after a plain Stop, and the toast outlives the move (#3529). A take that marked pickups, or added suspected
      // lines, says it was saved in their toast ("Take saved · N pickups marked recorded", raised by the same stop with the same `survivesMoves`), so this page adds nothing then.
      if (result.ok) {
        const { marked, take } = await tellStopped(true, 1, hold);
        if (marked === 0 && take.undoTake && take.entry !== undefined) {
          const { undoTake, entry, title: takeTitle } = take;
          const say = () =>
            overlay.toastUndo(TAKE_SAVED, undoTake, {
              entry,
              topic: TAKE_MESSAGE_TOPIC,
              survivesMoves: 1,
              undone: takeUndone(takeTitle),
              ...undoHint.current,
            });
          if (hold) hold(say);
          else say();
        }
      }
      return result;
    },
    [daw, tellStopped, later, markStopped, noteStop, keepTake, appStop, overlay],
  );
  // Leaving while the start is out and the wait for it ran out: called off, and the narrator told on the page they land on (no topic:
  // the Booth's own go with it). The start's answer stops the take, wherever the Booth is then.
  const callOffForLeave = useCallback(() => {
    calledOff.current = true;
    callOffSentStart(overlay, daw, latestKind.current);
    // No take was made, so what is heard from here must not move the reading: the listening ends now, not at the start's answer.
    unclaimListening(pressClaim.current);
    latest.current.session.stopForLeave();
  }, [overlay, daw]);
  const quietForLeave = useCallback(() => {
    leavingStart.current = true;
    held.release(PRESS_NOTE_TOPIC);
  }, [held]);
  const askedByShell = useRef(false);
  const shellGuard = useMemo<Pick<LeaveGuardStore, 'setLeaveGuard'>>(
    () => ({
      setLeaveGuard: (next) =>
        guard.setLeaveGuard(
          next &&
            ((path, options) => {
              // A peek is a render reading whether a question would be asked: nothing is under way, so nothing is marked.
              if (!options?.peek) askedByShell.current = true;
              const verdict = next(path, options);
              // The narrator stayed (Keep recording, Cancel): no leave is under way, so a take that ends soon is not a leave's.
              if (verdict !== 'allow' && verdict.decide) {
                const decide = verdict.decide;
                return {
                  ...verdict,
                  decide: async () => {
                    const go = await decide();
                    if (!go) askedByShell.current = false;
                    return go;
                  },
                };
              }
              return verdict;
            }),
        ),
    }),
    [guard],
  );
  const heldConfirm = useMemo<Pick<OverlayService, 'confirm' | 'toast' | 'dismissTopic'>>(
    () => ({
      toast: (text, toastOptions) => overlay.toast(text, toastOptions),
      dismissTopic: (topic) => overlay.dismissTopic(topic),
      confirm: async (spec, until) => {
        const release = latest.current.takeOut ? hold() : null;
        try {
          return await overlay.confirm(spec, until);
        } finally {
          release?.();
        }
      },
    }),
    [overlay, hold],
  );
  // The question names what records from the capability report, the way every other Booth sentence does.
  const dawName = recorderName(control.capabilities?.daw);
  const keymap = useUserKeymap();
  const { leave, handled, leaving } = useBoothLeaveGuard(
    {
      recording: recording || control.starting,
      startPending: control.starting && !recording,
      startedByApp: control.startedByApp,
      daw: { name: dawName },
      takeKeys: takeKeyChords(keymap),
      stopRecording,
      settle: control.settle,
      callOffStart: callOffForLeave,
      quiet: quietForLeave,
      endConfirmed: control.endConfirmed,
      endUnconfirmed: control.endUnconfirmed,
      // The built-in recorder keeps every take's audio; a DAW's take is saved when it said what the take left.
      takeKept: () => !takeDropped.current && (recordsInApp(latestDaw.current) || takeKept.current),
      dawRecordingNow: () => daw.projectState().then((state) => state.playState === 'recording'),
      flush: writer.flush,
      arrived,
    },
    { guard: shellGuard, overlay: heldConfirm },
  );
  leavingNow.current = () => leaving() || askedByShell.current;

  // A move the shell asked about and the narrator let go of unmounts the page mid-take: the take stops then, and only then. A page
  // still here a moment after the shell's question closed means the narrator stayed.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = overlay.subscribe(() => {
      if (!askedByShell.current || overlay.getSnapshot().dialogs.length > 0) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        askedByShell.current = false;
      }, STAYED_MS);
    });
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [overlay]);
  const onGone = useRef({ stopRecording, flush: writer.flush, unsent: writer.unsent });
  onGone.current = { stopRecording, flush: writer.flush, unsent: writer.unsent };
  useEffect(
    () => () => {
      // `decide` already answered for the take the narrator was asked about: stopped once, or left running by their choice ("Leave anyway"). A take
      // started since (the page was still here while the map's run was written) is a new one, and the narrator who said yes to leaving gets it stopped.
      if (!latest.current.recording) return;
      // The app's take, still out as the page goes: what it flagged waits for whatever ends it (#4560).
      if (takeBegan.current !== null && latest.current.startedByApp && appTakeClaimed())
        extras.current.onTakeLeft?.({ began: takeBegan.current, stopped: latest.current.at.cur });
      // Its listening is held for the take, however the page goes: let go when the take is known to be over, wherever the narrator is then (#3452).
      const { active, stopForLeave } = latest.current.session;
      if (active) {
        const claim = takeClaim.current;
        const epoch = listeningSessionEpoch();
        leftSession = { epoch, chapter: recordIdNow.current };
        holdLeftTake(() => {
          releaseListening(claim);
          if (listeningSessionEpoch() === epoch) stopForLeave();
        });
      }
      // Left with the take still running by the narrator's choice ("Leave anyway", "Open anyway"): what this page saw of it is closed and written now, for this chapter,
      // since the page that opens next is not this take's and writes none (#3712).
      if (handled()) {
        if (appTakeChapter() === recordIdNow.current) markAppTakeRunWritten();
        const held = appTakeChapter() === recordIdNow.current;
        // A run the host refuses stays unsent and dies with this page: the take is then not written, and the chapter opened again begins a run of its own.
        void onGone.current.flush().then(() => {
          if (held && onGone.current.unsent() > 0) clearAppTakeRunWritten();
        });
        return;
      }
      // A take the DAW started is never the app's to stop, however the page goes (#3666): only what this page saw of it is written.
      if (!latest.current.startedByApp) {
        void onGone.current.flush();
        return;
      }
      if (!askedByShell.current && !leaving()) return;
      void onGone.current.stopRecording().then((done) => (done.ok ? onGone.current.flush() : undefined));
    },
    [handled, leaving],
  );

  // Exit Booth. A take asks "Stop recording?" (the leave guard); a session that only listens asks "Stop reading?" and stops it (docs/guides/using-the-app/booth.md:
  // leaving by the nav keeps it running, Exit and Escape stop it).
  const exit = useCallback(() => {
    // A take, or a start the host has, is asked about whatever else is going on (`takeOut`, not `recording`: the start is not a take for a moment).
    // A cold read records nothing and keeps nothing: leaving ends it without a question.
    if (!latest.current.takeOut && latest.current.coldRead) {
      // The leave's own stop: the claims on the session end with it, so the retry is not held back by them.
      endColdClaim();
      endTakeClaim();
      latest.current.session.stopForLeave();
      navigate(exitTo);
      return;
    }
    if (latest.current.takeOut || !latest.current.session.active) {
      void leave(exitTo, navigate);
      return;
    }
    void overlay.confirm(stopReading(pageNameFor(exitTo))).then((yes) => {
      if (!yes) return;
      // A take may have begun while the question was open (the start was out, or the narrator pressed Record): it is read again now, and asked about.
      if (latest.current.takeOut) {
        void leave(exitTo, navigate);
        return;
      }
      endColdClaim();
      endTakeClaim();
      latest.current.session.stopForLeave();
      navigate(exitTo);
    });
  }, [leave, exitTo, navigate, overlay, endColdClaim, endTakeClaim]);
  const goTo = useCallback((next: string) => leave(next, navigate), [leave, navigate]);

  // Cold read (#2251 item 13): listen and follow with the ghost, record nothing. Off by default, unavailable during a take; only this
  // toggle, a take or leaving the Booth ends it (it never stops itself).
  const coldWhy = NOT_WHILE_RECORDING;
  const coldWhyRef = useRef(coldWhy);
  coldWhyRef.current = coldWhy;
  const coldReadReason = recording ? coldWhy : undefined;
  const coldReadStarting = useRef(false);
  // The same fact as a state, so the Main button choice locks from the press, not only once the listening is up.
  const [coldStarting, setColdStarting] = useState(false);
  const { echoesStop } = control;
  // The refusals every start shares, a take and a cold read, whichever way it is asked (the key, the button, the mode switch, the jump menu): the address is outside the Booth already (the narrator left: nothing is said),
  // or asks for another chapter than the one drawn (a chapter is opening: the press says so and starts nothing). They share PRESS_TOPIC, so a take that starts takes the message away.
  const startRefused = useCallback((): boolean => {
    if (leavingBooth?.()) return true;
    // A start called off before the Booth was left is still with the DAW: its message is the answer.
    if (calledOffOut() && !starting.current) {
      sayCalledOffAgain();
      return true;
    }
    if (chapterOpening?.()) {
      notify(CHAPTER_OPENING_SENTENCE, PRESS_TOPIC);
      return true;
    }
    return false;
  }, [leavingBooth, chapterOpening, notify]);
  // The cold read now being started, the moment it was pressed, and its listening start once asked (#4614).
  const coldRun = useRef(0);
  const coldPressedAt = useRef(0);
  const coldOut = useRef<Promise<unknown> | null>(null);
  // Set from a call off until the start it left out has answered: the host says a cold read is starting before it answers, maybe only after the call off.
  // The claim is kept: the host ignores a stop sent before its sidecar is up, so the start's answer stops the session again.
  const coldUnwanted = useRef<object | null>(null);
  const endUnwantedColdRead = useCallback(() => {
    if (!coldUnwanted.current) return;
    setEndingColdRead(true);
    latest.current.session.stop();
  }, []);
  useEffect(() => {
    if (coldRead) endUnwantedColdRead();
  }, [coldRead, session.phase, endUnwantedColdRead]);
  // A start given up on, by a second press or at its limit: the next press waits for it, and whatever it brings up is stopped.
  const giveUpColdStart = useCallback(
    (out: Promise<unknown>) => {
      const unwanted = {};
      coldUnwanted.current = unwanted;
      abandonStart(out);
      const answered = () => {
        if (coldUnwanted.current === unwanted) coldUnwanted.current = null;
      };
      void out.then(answered, answered);
      if (latest.current.coldRead) endUnwantedColdRead();
    },
    [endUnwantedColdRead],
  );
  // A second press while it starts: nothing is left listening (a start still out is waited for by whatever asks next, and stopped when it answers).
  const callOffColdRead = useCallback(() => {
    coldRun.current += 1;
    coldReadStarting.current = false;
    setColdStarting(false);
    overlay.dismissTopic(LISTENING_SLOW_TOPIC);
    const out = coldOut.current;
    coldOut.current = null;
    if (out) giveUpColdStart(out);
    // The second click of a double click on this one is no new cold read.
    noteStop();
  }, [overlay, noteStop, giveUpColdStart]);
  const toggleColdRead = useCallback(async () => {
    const now = latest.current;
    // While it starts the button is busy, whatever the host already says of the session: a press calls it off, never stops or starts another.
    if (coldReadStarting.current) {
      // The second click of a double click that started it calls nothing off, as for a take.
      if (pressMadeAt() - coldPressedAt.current >= START_GUARD_MS) callOffColdRead();
      return;
    }
    if (now.recording) return notify(coldWhyRef.current);
    if (now.coldRead) {
      setEndingColdRead(true);
      // The cold read's own stop: its claim ends with it.
      endColdClaim();
      now.session.stop();
      // The second click of a double click on Stop lands on the Cold read this button turns into (#3633).
      noteStop();
      return;
    }
    // Every way a cold read starts (the button, Space, the jump menu, the mode switch) is a start: the second click of a double click on Stop is not one (#3633).
    if (echoesStop()) return;
    if (startRefused()) return;
    if (now.session.active) return notify('The Booth is already listening. Stop reading first.');
    coldReadStarting.current = true;
    setColdStarting(true);
    // Leaving the Booth or changing chapter while the cold read waits ends it before it begins (a model check that answers then starts nothing).
    const token = pressToken.current;
    const run = ++coldRun.current;
    coldPressedAt.current = Date.now();
    const gone = () => token !== pressToken.current || run !== coldRun.current;
    const slow = window.setTimeout(() => {
      if (!gone()) overlay.toast(COLD_SLOW_SENTENCE, { topic: LISTENING_SLOW_TOPIC, durationMs: TOAST_MAX_MS });
    }, LISTENING_SLOW_MS);
    try {
      // A check the cold read gave up on never opens the install question (`over`), as for a Record press.
      const modelChecked = await limited('modelCheck', (over) => {
        const abandoned = () => over() || gone();
        return now.session.ensureModel(undefined, undefined, abandoned);
      });
      // Said only where the narrator still is: a Booth left or a chapter changed meanwhile ends the cold read quietly.
      if (gone()) return;
      if (!modelChecked.timedOut && !modelChecked.value) return;
      const owed = abandonedStart();
      if (owed) {
        await settleAbandonedStart(owed, () => latest.current.session.stopAndWait());
        // A take begun in the DAW meanwhile is the adopted take's to follow: no cold read starts over it.
        if (gone() || latest.current.recording) return;
      }
      // As Record does, an empty microphone is the host's to refuse: its sentence is the message.
      const mine = claimListening();
      const letGo = () => {
        if (releaseListening(mine)) latest.current.session.stop();
      };
      // This one's session is its own: nothing left of an earlier call off stops it.
      coldUnwanted.current = null;
      const listening = await limited(
        'listening',
        (coldOut.current = latest.current.session.start({ coldRead: true, startWord: realWord() })),
        // It came up after the press gave up on it: let it go, unless a take began meanwhile or a newer press owns the session.
        (late) => {
          if (!late.ok) return unclaimListening(mine);
          if (!mounted.current || !latest.current.recording) letGo();
        },
      );
      if (!listening.timedOut && !listening.value.ok) unclaimListening(mine);
      // Left, or the chapter changed, while it started: nobody is there to see or stop this cold read.
      if (!listening.timedOut && gone()) {
        letGo();
        return;
      }
      if (listening.timedOut) {
        logUi('ui.record', 'Listening did not answer in time; the cold read was not started.');
        if (gone()) return;
        if (coldOut.current) giveUpColdStart(coldOut.current);
        return overlay.toast('The cold read was not started because the text could not follow your voice in time.', { tone: 'error' });
      }
      const started = listening.value;
      if (started.ok) {
        coldClaim.current = mine;
        overlay.dismissTopic(PRESS_TOPIC);
      } else if (!gone()) overlay.toast(`Cold read did not start: ${(started.reason || 'listening failed').replace(/[.\s]+$/, '')}.`, { tone: 'error' });
    } finally {
      window.clearTimeout(slow);
      // One called off has been tidied already, and a newer one may be starting.
      if (run === coldRun.current) {
        coldReadStarting.current = false;
        coldOut.current = null;
        setColdStarting(false);
        overlay.dismissTopic(LISTENING_SLOW_TOPIC);
      }
    }
  }, [endColdClaim, notify, overlay, realWord, noteStop, echoesStop, startRefused, callOffColdRead, giveUpColdStart]);
  // Another chapter is another text: the cold read of this one ends. Leaving the Booth ends it too, however the Booth is left.
  // A cold read that ends by any road (a chapter change, another project, the host ending it) is a stop too: the next press must not start a take or a cold read (#3633).
  const coldWasOn = useRef(false);
  useEffect(() => {
    if (coldWasOn.current && !coldRead) noteStop();
    coldWasOn.current = coldRead;
  }, [coldRead, noteStop]);
  useEffect(
    () => () => {
      const cold = latest.current.coldRead;
      // Another chapter ends a cold read, running or still starting, and the page says so (`coldReadEnded`); one the narrator already stopped is not news.
      if (ended && !latest.current.endingColdRead && latest.current.session.phase !== 'stopping' && (cold || coldReadStarting.current)) ended.current = true;
      if (!cold) return;
      latest.current.session.stop();
      // The page remounts for the next chapter, so the effect above is not there to see this end: it is a stop too (#3633).
      noteStop();
    },
    [recordId, noteStop, ended],
  );

  // F11: the window's fullscreen; a window the Booth made fullscreen goes back when the Booth is left.
  useFullscreenKey();

  // The keys: every one is a catalogue command; the router keeps a field's own keys and any modified press away from them.
  // A press that cannot start a take says so before anything else runs: no model question, no listening session, no start tone.
  // The take key while a start is out (#4355): it calls that start off, and pressed again takes it back. It never sends a second start. Before the
  // DAW has the start the press simply ends here; after, the take is stopped if the DAW reports it running.
  const { cancelStart: dropStart } = roll;
  const { startSent } = control;
  const callOffStart = useCallback(() => {
    startPressedAt.current = Date.now();
    overlay.dismissTopic(LISTENING_SLOW_TOPIC);
    if (!startSent()) {
      pressToken.current += 1;
      starting.current = null;
      setBeginning(false);
      dropStart();
      extras.current.dropVoiceWait?.();
      calledOffAt.current = Date.now();
      overlay.toast(START_CALLED_OFF, { topic: PRESS_NOTE_TOPIC });
      return;
    }
    // The DAW records it: it is being stopped.
    if (calledOffStopping()) return;
    calledOff.current = !calledOff.current;
    held.release(PRESS_NOTE_TOPIC);
    if (calledOff.current) callOffSentStart(overlay, daw, latestKind.current);
    else {
      endCalledOff();
      held.toast(startWaitingSentence(latestKind.current), { topic: PRESS_NOTE_TOPIC, returns: true });
    }
  }, [startSent, dropStart, overlay, held, daw]);
  const owedTakeTaken = useCallback((): boolean => {
    const owed = extras.current.dropOwedTake?.() ?? 'none';
    if (owed === 'dropped') {
      calledOffAt.current = Date.now();
      overlay.toast(START_CALLED_OFF, { topic: PRESS_NOTE_TOPIC });
    }
    return owed !== 'none';
  }, [overlay]);
  const lookingUp = useRef(false);
  lookingUp.current = roll.lookingUp;
  /** Whether a take is being started and has not been answered: a voice key then changes nothing. */
  const takeStarting = useCallback(() => !latest.current.recording && (starting.current !== null || lookingUp.current || calledOffOut()), []);
  // Only a press the DAW has not got: one it has is called off or asked about by the leave guard, and answers for itself.
  droppedPress.current = () => {
    const under = starting.current !== null || lookingUp.current;
    if (!under || latest.current.recording || calledOff.current || startSent()) return null;
    return leavingBooth?.() ? DROPPED_BY_LEAVING : DROPPED_BY_CHAPTER;
  };
  // When a press was last left unanswered because a called-off take was being stopped.
  const ignoredWhileStopping = useRef(0);
  // Pressed twice to make REC go away: the second press can land after the stop, and must not start a new take.
  const noteIgnoredWhileStopping = useCallback(() => {
    if (!latest.current.recording && calledOffStopping()) ignoredWhileStopping.current = Date.now();
  }, []);
  /** A double tap or a key repeat: on the press that called a start off, or on one ignored while its take was being stopped. */
  const justCalledOff = useCallback(() => pressMadeAt() - Math.max(calledOffAt.current, ignoredWhileStopping.current) < START_GUARD_MS, []);
  // Record pressed: what Back to the top or End said is about the narrator's last move, and left up it hid a refusal and its button at 960 (#5039).
  const dropTopNotice = useCallback(() => {
    overlay.dismissTopic(TOP_TOPIC);
  }, [overlay]);
  // When the voice key that asks for the press now being made was pressed, or null for every other press.
  const keyAt = useRef<number | null>(null);
  const toggleTake = useCallback(
    async (byEnter?: unknown) => {
      if (!latest.current.recording) dropTopNotice();
      enterPress.current = byEnter === true;
      noteIgnoredWhileStopping();
      if (latest.current.recording) {
        // Stop at once, even while the take's listening is still starting: the narrator asked to stop, so the DAW is not left recording until the
        // listening answers (up to its limit). The press then lets that listening go when it answers (`stoppedWhileStarting`) and does not drop a take
        // the narrator already stopped.
        if (starting.current) {
          // Marked before the stop is asked (the press may end meanwhile) and taken back unless the DAW accepted it: a stop the start guard ignored or the
          // DAW refused leaves the take running, so its listening must go on.
          stoppedWhileStarting.current = true;
          const endWait = stopEndsWait.current;
          if (!(await control.stop())) stoppedWhileStarting.current = false;
          else endWait?.();
        } else await control.toggle();
      } else if ((starting.current || roll.lookingUp) && pressMadeAt() - startPressedAt.current >= START_GUARD_MS) callOffStart();
      else if (justCalledOff() || owedTakeTaken()) return;
      else if (startRefused()) return;
      else if (control.gate) blocked(control.gate);
      else {
        // A press that only joins the start already out (a double tap) leaves that start's time alone.
        if (!starting.current && !roll.lookingUp) {
          overlay.dismissTopic(DROPPED_PRESS_TOPIC);
          startPressedAt.current = keyAt.current ?? Date.now();
          overlay.dismissTopic(PRESS_NOTE_TOPIC);
        }
        await roll.startTake();
      }
    },
    [control, roll, blocked, startRefused, callOffStart, owedTakeTaken, justCalledOff, noteIgnoredWhileStopping, overlay, dropTopNotice],
  );
  // The jump menu's cold read: it picks the Cold read mode and starts one (or stops the one that listens), so the button says what is happening.
  const coldReadFromJump = useCallback(async () => {
    const now = latest.current;
    if (modeSettled()) return;
    // Right after a stop it starts nothing, so it does not change the mode either (#3633).
    if (!now.coldRead && echoesStop()) return;
    if (!now.coldRead && !now.recording) setColdMode(true);
    await toggleColdRead();
  }, [toggleColdRead, echoesStop, modeSettled, setColdMode]);
  // The main button's press, and Space's: a take, or, while the mode is Cold read, a cold read (a take that already runs is always stopped).
  const pressMain = useCallback(
    async (byEnter?: unknown) => {
      const now = latest.current;
      if (now.coldMode && !now.recording) {
        // R starts a take in Cold read mode too: while it is starting, the main button starts no cold read over it, and a later press calls it off
        // as it does in Record mode (#4355).
        if (modeSettled()) {
          if ((starting.current || lookingUp.current) && pressMadeAt() - startPressedAt.current >= START_GUARD_MS) return toggleTake(byEnter);
          return notify(MODE_SETTLED);
        }
        if (justCalledOff()) return;
        await toggleColdRead();
      } else await toggleTake(byEnter);
    },
    [toggleColdRead, toggleTake, modeSettled, notify, justCalledOff],
  );
  // A voice key with no track behind it stops the take before it asks who is in it (#2839): the narrator's own Stop, so the take is kept as
  // a Stop press keeps it. Answers whether no take runs afterwards.
  const stopTake = useCallback(async (): Promise<boolean> => {
    if (!latest.current.recording) return true;
    const pending = starting.current;
    // A take whose listening is still starting: its own failure takes it back, and then there is nothing left to stop.
    if (pending && !(await pending)) return true;
    return control.stop();
  }, [control]);
  const punchAndRoll = useCallback(() => {
    if (!latest.current.recording) dropTopNotice();
    enterPress.current = false;
    noteIgnoredWhileStopping();
    if (!latest.current.recording && (justCalledOff() || (!starting.current && calledOffOut()))) return;
    // R before a take is Record, so pressed again while one is starting it calls the start off, as Space does (#4355).
    if (!latest.current.recording && (starting.current || roll.lookingUp) && pressMadeAt() - startPressedAt.current >= START_GUARD_MS) return callOffStart();
    if (!latest.current.recording && control.gate) return blocked(control.gate);
    // R before a take is Record (#3858) and during one it rolls again: either way a popup still leaving hands focus to the page, as for Space (#4181), not to its trigger (a ring and a tooltip over the text). R always
    // starts a take, never a cold read; a start under way is refused, so it takes nothing.
    if (latest.current.recording || !starting.current) claimFocusForPage();
    if (!latest.current.recording && !starting.current && !roll.lookingUp) startPressedAt.current = Date.now();
    void roll.punchAndRoll();
  }, [control.gate, roll, blocked, justCalledOff, noteIgnoredWhileStopping, callOffStart, dropTopNotice]);
  // Ctrl+Alt+Space (#3445, #3744): the main button's other mode, started at once by the same press Record and Cold read use (toggleTake, toggleColdRead):
  // from Record a cold read, from Cold read a take. Nothing new while a take or a cold read runs or is starting. A popup that is open closes first (`takeKeys.ts`), and a question has the key.
  const switchMode = useCallback(async () => {
    const now = latest.current;
    if (modeSettled()) return notify(MODE_SETTLED);
    if (now.takeOut || now.coldRead || coldReadStarting.current || starting.current) return;
    // A mode switch right after a stop starts nothing, so it does not change the mode either (#3633).
    if (echoesStop()) return;
    // A chapter that is opening (or a Booth that is left) starts nothing in either mode, and the mode stays as it was.
    if (startRefused()) return;
    claimFocusForPage();
    const cold = !now.coldMode;
    setColdMode(cold);
    if (cold) await toggleColdRead();
    else await toggleTake();
  }, [toggleColdRead, toggleTake, echoesStop, startRefused, modeSettled, notify, setColdMode]);
  // The take keys (`takeKeys.ts`): the router asks before the focused control has acted on the key, and the take runs after the open popup has closed. The main button's own press does not go through here.
  // A popup the take key closes hands the page its focus (`claimFocusForPage(true)`), not its trigger: the trigger would show its focus ring and tooltip over the text for the whole take.
  const closingPopup = useCallback(() => claimFocusForPage(true), []);
  // A popup that is already leaving (Escape a moment ago) hands focus to its trigger once its exit ends, after the take has begun: told the page has focus, it hands it to <main>.
  // A take key pressed while a chapter change is under way is refused, never queued: the address asks for one chapter and this session draws another, so a take started now would be in the
  // chapter being left (or, started later, after the narrator had left the Booth). Nothing is held and nothing waits: the next press, once the chapter is drawn, acts at once.
  const pressMainByKey = useCallback(
    async (code: string) => {
      pageTakesFocusFromLeavingPopups();
      return pressMain(code === 'Enter' || code === 'NumpadEnter');
    },
    [pressMain],
  );
  const keptTheTake = useCallback(() => notify(KEEP_HOLD_SENTENCE), [notify]);
  // One message per burst: the topic replaces its own.
  const takeRunning = useCallback(() => Boolean(latest.current.recording || latest.current.coldRead), []);
  const pressHeld = useCallback(() => {
    notify(takeRunning() ? PICK_HOLD_SENTENCE : PICK_HOLD_IDLE_SENTENCE, PRESS_TOPIC);
  }, [notify, takeRunning]);
  const toggleKey = useTakeKey(pressMainByKey, closingPopup, undefined, keptTheTake, pressHeld, takeRunning);
  useCommand('reading.toggle', toggleKey.run, true, toggleKey.claims);
  const switchKey = useTakeKey(switchMode, closingPopup, pressMainByKey, keptTheTake, undefined, takeRunning);
  useCommand('booth.mode.switch', switchKey.run, true, switchKey.claims);
  useCommand('booth.top', backToTop);
  useCommand('booth.end', () => endCommand.current());
  useCommand('booth.phrase.next', () => moveReading(nextPhrase(latest.current.units, latest.current.at)));
  useCommand('booth.phrase.prev', () => moveReading(backPhrase(latest.current.at)));
  useCommand('booth.word.next', () => moveReading(stepWord(latest.current.units, latest.current.at, 1)));
  useCommand('booth.word.prev', () => moveReading(stepWord(latest.current.units, latest.current.at, -1)));
  useCommand('booth.roll', punchAndRoll);
  useCommand('booth.view.down', () => view.current?.down(0.8));
  useCommand('booth.view.up', () => view.current?.up(0.8));
  useCommand('booth.text.larger', () => setSize((s) => Math.min(TEXT_SIZE.max, s + TEXT_SIZE.step)));
  useCommand('booth.text.smaller', () => setSize((s) => Math.max(TEXT_SIZE.min, s - TEXT_SIZE.step)));
  useCommand('booth.exit', () => {
    // A dialog, menu or popover closes on its own Escape first; the side panel's drawer takes Escape before it reaches here.
    if (document.querySelector(OPEN_OVER)) return;
    // A voice sample that is playing takes the press: it stops, and the next Escape leaves.
    if (extras.current.escapeStoppedSample?.()) return;
    exit();
  });

  // Right-click: a running take is held while the menu is open, and every way it closes lets go of it.
  const root = useRef<HTMLDivElement>(null);
  const menu = useMemo(
    () => ({
      match: (target: Element) => !!root.current?.contains(target),
      items: (target: Element) => {
        const release = latest.current.recording ? holdWhileMenuOpen(hold) : () => {};
        const run = (action: () => void) => () => {
          release();
          action();
        };
        const larger = () => setSize((s) => Math.min(TEXT_SIZE.max, s + TEXT_SIZE.step));
        const smaller = () => setSize((s) => Math.max(TEXT_SIZE.min, s - TEXT_SIZE.step));
        const more = (extras.current.menuItems?.(target) ?? []).map((item) => ({ ...item, onSelect: run(item.onSelect) }));
        // A ribbon and a page marker offer only their own items.
        if (target.closest('[data-bm], [data-page-break]')) return more;
        return [
          ...more,
          { key: 'next', label: 'Next phrase', onSelect: run(() => moveReading(nextPhrase(latest.current.units, latest.current.at))) },
          { key: 'back', label: 'Back one phrase', onSelect: run(() => moveReading(backPhrase(latest.current.at))) },
          {
            key: 'top',
            label: BACK_TO_TOP,
            onSelect: run(backToTop),
            ...(latest.current.recording ? { unavailable: NOT_WHILE_RECORDING } : {}),
          },
          {
            key: 'end',
            label: GO_TO_END,
            onSelect: run(() => endCommand.current()),
            ...(latest.current.recording ? { unavailable: NOT_WHILE_RECORDING } : endOffNow.current ? { unavailable: endOffNow.current } : {}),
          },
          // Before a take Record is the press that starts one, so the roll is offered only while a take runs (#3858).
          ...(latest.current.recording ? [{ key: 'roll', label: 'Roll again', onSelect: run(punchAndRoll) }] : []),
          { key: 'larger', label: 'Larger text', onSelect: run(larger) },
          { key: 'smaller', label: 'Smaller text', onSelect: run(smaller) },
          { key: 'exit', label: 'Exit Booth', onSelect: run(exit) },
        ];
      },
    }),
    [hold, punchAndRoll, moveReading, backToTop, exit, setSize],
  );
  useContextProvider(menu);

  const flags = useMemo(
    () =>
      script
        ? suspectedFrom(
            session.session.flags.filter((flag) => !heardBeforeTake.has(flag.id)),
            spans,
            paragraphs,
            recordId,
          )
        : [],
    [script, session.session.flags, heardBeforeTake, spans, paragraphs, recordId],
  );
  const lastPunch = punches.at(-1);

  return {
    root,
    view,
    units,
    at,
    position,
    /** Where a cold read hears the narrator; absent when none runs. */
    ghost,
    coldRead: {
      on: coldRead,
      toggle: coldReadFromJump,
      disabledReason: coldReadReason ?? (startPending ? MODE_SETTLED : undefined),
      mode: coldMode,
      setMode: setColdMode,
      starting: coldStarting || startPending,
      // The cold read's own start is out: the main button is busy, and a press calls it off.
      out: coldStarting,
      lockedReason: coldRead || coldStarting ? COLD_SETTLED : recording || startPending ? MODE_SETTLED : undefined,
    },
    browse,
    setBrowse,
    text,
    control,
    paused,
    // The last take's length beside Record goes with it once it is undone (screen-reader and designer reviews of 2145a9bfe: it still read 00:02).
    seconds: lastTakeUndone && !recording ? 0 : seconds,
    takeNote: lastTakeUndone ? '' : takeNote,
    resume,
    /** Says where the page opened the chapter, for the resume line to offer back. */
    setOpened,
    flags,
    dawName,
    numbers: {
      recordedSeconds: recorded + (recording ? seconds : 0),
      punches: punches.length,
      lastPunch: lastPunch ? `Rolled from ¶ ${lastPunch.paragraph + 1} · ${clock(lastPunch.seconds)}` : undefined,
    },
    seek: (paragraphId: string, word: number) => {
      const unit = unitAtPosition(paragraphs, units, { paragraphId, word });
      if (unit) moveReading(unit);
    },
    /** A pickup line: an explicit entry, chosen even when the cursor is already on its phrase. The session brings it back, so it is not remembered. */
    pick: (paragraphId: string, word: number) => {
      const unit = unitAtPosition(paragraphs, units, { paragraphId, word });
      if (unit) moveReading(unit, true, true, false);
    },
    /** The start the narrator had chosen here before leaving, chosen again. */
    choose: (paragraphId: string, word: number) => {
      const unit = unitAtPosition(paragraphs, units, { paragraphId, word });
      if (unit) moveReading(unit, true, true);
    },
    /** Where the Booth puts the reading itself (the resume point on opening): nothing is chosen, so the take continues from there. */
    place: (paragraphId: string, word: number) => {
      const unit = unitAtPosition(paragraphs, units, { paragraphId, word });
      if (unit) moveReading(unit, false);
    },
    /** True (and says why, once) while a press is under way: a control that would move the reading or the chosen place asks this first and changes nothing. */
    moveBlocked,
    /** True while a press is under way, without a word: the find jump scrolls to a hit and leaves the reading. */
    readingHeld: pressUnderway,
    exit,
    goTo,
    leave,
    toggleTake,
    pressMain,
    /** The press a voice key makes for its own take: a further press calls it off from a second after the key, not after the start (#5082). */
    pressFromKey: (pressedAt: number) => {
      keyAt.current = pressedAt;
      try {
        // The press reads it before its first wait.
        return pressMain();
      } finally {
        keyAt.current = null;
      }
    },
    /** A press is starting a take and nothing has answered yet: Record shows it. */
    startPending: startPending || (control.calledOffElsewhere && !recording),
    /** No take runs and the last one's messages have been said. */
    takeTold,
    passageVoiceHeld: () => passageVoiceHeld.current === pressToken.current,
    stopTake,
    takeStarting,
    /** R: roll again from the chosen phrase, or the current one; says why when no take runs. */
    punchAndRoll,
    backToTop,
    /** Go to where the recording ends (End), and why it has nowhere to go. */
    goToEnd: () => endCommand.current(),
    endOff,
    /** Where the next press of Record puts the take, when it will not simply go on. */
    recordPlace: roll.place,
    /** Moves the reading one phrase on or back, as the Down and Up keys do. */
    movePhrase: (direction: 1 | -1) => moveReading(direction === 1 ? nextPhrase(latest.current.units, latest.current.at) : backPhrase(latest.current.at)),
  };
}

const clampAt = (at: UnitPosition, count: number): UnitPosition => (count === 0 ? START : { cur: clamp(at.cur, 0, count - 1), wcur: Math.max(0, at.wcur) });

/**
 * Holds the take while the context menu that is opening stays open: the menu is the document's `role="menu"` once it renders, and
 * the hold is let go when it leaves the document (an item, Escape, a click outside), or when none appears. Returns the release.
 */
function holdWhileMenuOpen(hold: () => () => void): () => void {
  const release = hold();
  let seen = false;
  const check = () => {
    const open = !!document.querySelector('[role="menu"]');
    if (open) seen = true;
    else if (seen) done();
  };
  const observer = new MutationObserver(check);
  const grace = setTimeout(() => {
    if (!seen) done();
  }, MENU_GRACE_MS);
  function done() {
    observer.disconnect();
    clearTimeout(grace);
    release();
  }
  observer.observe(document.body, { childList: true, subtree: true });
  queueMicrotask(check);
  return done;
}

/** The listening of a take ended without following it after its press was left behind by a chapter change, and the take still records here. */
function sayTakeUnfollowed(overlay: Pick<OverlayService, 'toast'>): void {
  overlay.toast(TAKE_UNFOLLOWED, {
    tone: 'error',
    topic: UNFOLLOWED_TOPIC,
  });
}
