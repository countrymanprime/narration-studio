import { STOP_FIRST_FOR_VOICE, footerHints } from '../../../input/hints';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { openContextMenu } from '../../primitives/openContextMenu';
import { mouseDownIsClickThrough, pressIsClickThrough } from '../../primitives/echoGuard';
import { CHAPTER_PICKER_OR_ROW } from '../releaseFocusToPage';
import { ariaKeyShortcuts, takeKeyChords } from '../../../input/hints';
import { EditorKeysContext } from '../../../input/editorKeys';
import { editorPlace } from '../reading/editorPlace';
import { isolatedIfRtl, shortened } from '../../../visibleText';
import { AFTER_TAKE_MS } from '../record/takeWords';
import { holdUnreadReports, useReadAgain } from '../../layout/useReadAgain';
import { TOAST_ERROR_MAX_CHARS, useOwnToasts } from '../../../hooks/useErrorToast';
import { cantTell } from '../record/useRecordControl';
import { checkedText } from '../../primitives/CheckedStamp';
import { coldReadNoVoice, useBoothVoices, VOICE_CONTROL_ID } from '../voices/useBoothVoices';
import { createdSentence, destinationFor } from '../../engine/destination';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { VoiceControl } from '../voices/VoiceControl';
import { WhoIsInDialog, type WhoAsk } from '../voices/WhoIsInDialog';
import { chapterCast } from '../voices/chapterCast';
import { afterPrompt } from '../voices/afterPrompt';
import { hasVoiceFolder, inCastOrder, madeTracks, withoutTrack } from '../voices/whoIsIn';
import type { PickupItem } from '../../../api/contracts/pickups';
import { useSearchParams } from 'react-router-dom';
import { readAddress } from '../../../navigation/address';
import { headingName } from '../../../chapterHeading';
import { chapterName } from '../../../chapterName';
import { useUserKeymap } from '../../../input/useUserKeymap';
import { gestureAriaShortcut, gestureKeys } from '../../../input/hints';
import { gestureFromKeyboardEvent, serializeGesture } from '../../../input/gestures';
import { CommandScope } from '../../../input/router';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { useCommand } from '../../../input/useCommand';
import { useCommandRegistry } from '../../../input/router';
import { escapeJustStoppedASample } from '../../voicesamples/samplePlayerStore';
import { SamplePlayerAnnouncement } from '../../voicesamples/SamplePlayButton';
import { NARRATION_SPEAKER } from '../samples/boothSamples';
import { BoothSamplesProvider } from '../samples/BoothSamplesContext';
import { useBoothSamples } from '../samples/useBoothSamples';
import type { MeasurementsPort } from '../../../ports/measurements';
import { usePort } from '../../../ports/usePort';
import { recorderName, recorderNameCapital, recordsInApp } from '../../../studio/dawNames';
import { dawShortName, useJournal } from '../../../studio/StudioProvider';
import { ContextMenuHost } from '../../layout/ContextMenuHost';
import { useOneToast, type ToastAction } from '../../primitives/Toast';
import type { ContextMenuItem } from '../../primitives/ContextMenu';
import { ChapterStepper } from '../../primitives/ChapterStepper';
import { NeedManuscript } from '../../layout/NeedManuscript';
import { BookmarkRibbons } from '../bookmarks/BookmarkRibbons';
import { useBoothBookmarks } from '../bookmarks/useBoothBookmarks';
import { PageBreaks } from '../pages/PageBreaks';
import { pageBreaks } from '../pages/pageBreakLayout';
import { useWordsPerPage } from '../pages/useWordsPerPage';
import { BoothFooter, useRoomTone } from '../frame/BoothFooter';
import { recordPlaceWords } from '../roll/recordPlace';
import { voiceName } from '../voices/whoIsIn';
import { GIVES_WAY_IN_A_SHORT_WINDOW } from '../frame/shortWindow';
import { KeysButton } from '../../keys/KeysButton';
import { KeysLayer } from '../../keys/KeysLayer';
import { useKeysShown, useKeysUnderAlt } from '../../../input/useKeysShown';
import { BoothTop } from '../frame/BoothTop';
import { progressLine } from '../frame/progressLine';
import { PickupSessionProvider, registerPickupSession } from '../pickups/PickupSession';
import { pickupsLabel } from '../pickups/pickupBars';
import { usePickupSession } from '../pickups/usePickupSession';
import { ListeningModelPrompt } from '../listening/ListeningModelPrompt';
import { listeningProblem } from '../listening/listeningProblem';
import { useListeningMic } from '../listening/useListeningMic';
import { useListeningModelState } from '../listening/useListeningModelState';
import { CREDITS_LABEL } from '../readerModel';
import { BoothText } from '../reading/BoothText';
import { UNKNOWN_SPEAKER, wordCount } from '../reading/boothUnits';
import { calledOffStopping, subscribeCalledOff } from '../record/calledOffStart';
import { RecordControl } from '../record/RecordControl';
import { NoticeSlot, RecordSetup } from '../record/RecordSetup';
import { ChapterLinkNotice, type Created } from '../record/ChapterLinkNotice';
import { ChapterLinkDialog } from '../../connection/ChapterLinkDialog';
import { usePrefetchMatch } from '../../connection/usePrefetchMatch';
import { recordSetupFor } from '../record/recordSetupModel';
import { NOT_WHILE_RECORDING } from '../../voicesamples/samplePlayerStore';
import { HELD_TOPIC, type RecordBlock } from '../record/useRecordControl';
import { COLD_READ_CHAPTER_CHANGED, startWaitingSentence, TEXT_NOT_READ, WAITING_FOR_MICROPHONE, WAITING_FOR_TEXT, BACK_TO_TOP } from '../toastSentences';
import { PRESS_NOTE_TOPIC, PRESS_TOPIC } from '../record/pressLimits';
import { useStaleToasts } from './useStaleToasts';
import { SetupChip, type SetupProblem } from '../record/SetupChip';
import { useProjectDawChoiceState } from '../../settings/data/useProjectDaw';
import { useCurrentProjectTool } from '../../engine/useProjectTool';
import { useSuspectedPickups } from '../suspected/useSuspectedPickups';
import { holdLeftLines, takeLeftLines, useLeftLinesAfterTake } from '../suspected/leftTakeLines';
import { keptLines, suspectedLines, type SuspectedFlag } from '../suspected/suspectedLinesModel';
import { BoothSidePanel, useBoothSideOpen } from '../side/BoothSidePanel';
import { boothDecorations, marksAtWord } from '../side/decorations';
import { comingUpWords } from '../side/nearby';
import { useBoothMarks } from '../side/useBoothMarks';
import { referenceOf } from '../side/referenceOf';
import { useBoothReference } from '../side/useBoothReference';
import { useTeleprompterSession } from '../useTeleprompterSession';
import { boothQuery, readBoothQuery, readPickupIds, type BoothStart, type BoothChapterTarget } from './boothQuery';
import { LoadError, LoadErrorPanel } from '../../layout/LoadError';
import { BoothSkeleton } from './BoothSkeleton';
import { LoadingRegion, Skeleton } from '../../primitives/Skeleton';
import { BoothUnavailable } from './BoothUnavailable';
import { BoothGutter, BoothMessage } from './BoothMessage';
import { creditsFixAnchor } from '../../../creditsFix';
import { CreditsWarning } from './CreditsWarning';
import { bodyParagraphIndex, creditsParagraphs, entityAtWord, headingParagraphs, readingParagraphsOf } from './readingSource';
import type { ReadingPosition } from '../reading/readingPosition';
import { useMoveTarget } from './useMoveTarget';
import { useFollowChapterInDaw } from '../../../hooks/useDawGoesToChapter';
import { useArmBoothOnOpen, useFollowDawOnOpen, useLatchOnce, useMoveDawOnOpen, useReleaseBoothMonitorOnLeave } from './useDawFollow';
import { useDawSoloesChapter } from '../../../hooks/useDawSoloesChapter';
import { useDawPullBack } from '../../../hooks/useDawPullBack';
import { useIsRecording } from '../../../daw/useIsRecording';
import { useHoldDawDialog } from '../../connection/useDawToast';
import { useBoothData, type BoothSource } from './useBoothData';
import { useHeldInTake } from './useHeldInTake';
import { keepFocusOnRemoval } from '../../layout/keepFocusOnRemoval';
import { IconButton } from '../../primitives/IconButton';
import { useHeldToast, useWaitingNote } from '../useHeldToast';
import { dialogChapterName } from '../../chapterTracks/useChapterLinkActions';
import { handFocusToPage } from '../../primitives/focusReturn';
import { MODE_SETTLED, useBoothPage, type VoiceChoiceNames } from './useBoothPage';
import type { StoppedTake } from '../pickups/usePickupSession';
import { loadLastPlace, tookThisRun, type LastPlace } from './lastPlace';
import { saveSharedChapter } from '../../../sharedChapter';
import { openingChapter } from '../openingChapter';
import { useBoothSpeakers } from './useBoothSpeakers';
import { useChapterNavigation } from './useChapterNavigation';
import { useChapterResume } from './useChapterResume';
import { RecordedThroughChip } from '../resume/RecordedThroughChip';
import { recordedAtDetail, recordedThroughLabel, hasAudio } from '../../../recordedThrough';
import { useBoothFind } from './useBoothFind';
import { useBoothPageCommands } from './useBoothPageCommands';
import { cueSpeakerEntries } from '../../manuscript/dialogueCues.selectors';
import { HISTORY_RESTORED } from '../../../pageBoundaryKey';
import { PageGuide } from '../../../tips/PageGuide';

/** Where the Booth's links go. The page is mounted at `/booth` (SN-O10); every one of them passes the leave guard. */
const BOOTH_LINKS = { script: '/script', settings: '/settings', storyBible: '/story-bible', pickups: '/pickups' } as const;

/**
 * In the medium layout (1280 and below, where the side panel is a drawer) the chapter picker is as wide as its name, up to the wide
 * layout's 340 px, and cut with an ellipsis only past that. The mock's fixed 190 px (`.md .booth .chapbar .chapsel`) cut a short name
 * while the bar had hundreds of pixels free (alignment audit XBO-22). From 860 px (the smallest supported window is 960) the name is also cut where the row would
 * otherwise break (#4897): it takes what the row has left before the book title does (its far larger grow). Narrower than that the bar wraps as before.
 */
const MEDIUM_PICKER =
  "min-[860px]:max-w-max min-[860px]:flex-[1000_1_14rem] [&_[aria-label^='Chapter:']]:!w-auto [&_[aria-label^='Chapter:']]:!max-w-[21.25rem] [&_[aria-label^='Chapter:']]:!min-w-0";

// In a pickup session the lines are the side panel's first section.
registerPickupSession();

type Props = {
  /** False until a manuscript is imported: the page asks for one. */
  hasManuscript: boolean;
  /** Goes to an app path once the leave guard let the narrator go (the router's `navigate`). */
  navigate: (next: string) => void;
  /** Opens the import flow, from the need-a-manuscript state. */
  onImport?: () => void;
  /** Where Exit Booth goes outside a pickup session; in one it goes to Pickups. */
  exitTo?: string;
  /** The open project, which the Booth's last place is kept under; left out: no place is kept. */
  projectFolder?: string;
  /** The book's name, shown in the top bar so the narrator knows which one is open (#4099). */
  projectName?: string;
  /** The top bar's place for a recording check's chip (BoothTop). */
  checkSlot?: (element: HTMLElement | null) => void;
};

/**
 * The Booth (the research mock's `pages/Booth.tsx`): the top bar with the chapter, progress, resume line and setup chip, the text that
 * follows the voice, the side panel's sections, and the footer with Record, the timer, the levels and the key hints. What it reads is in
 * the address (`?chapter=`, which also names the credits chapters, `&para=&at=` for Record from here, and `&pickups=` for a pickup session opened from Pickups).
 */

/** The topic of the message that says the chapter is linked (or its track was added): gone once a take starts. */
const LINKED_TOPIC = 'booth-linked';

/** Under this window height the Booth shows one toast at a time. */
const BOOTH_ONE_TOAST_BELOW_PX = 700;
/** How long the voice prompt takes to leave (its exit waits a frame, then returns focus to its button): the link dialog opens after that. */
const LINK_AFTER_POPUP_MS = 250;

export function BoothNextPage({ hasManuscript, navigate, onImport, exitTo = BOOTH_LINKS.script, projectFolder = '', projectName, checkSlot }: Props) {
  // One toast at a time in a window under 700 px tall: three stood over the line being read and its marker (small-window walkthrough of #4253).
  useOneToast(BOOTH_ONE_TOAST_BELOW_PX);
  // The page title is visually hidden: the reading surface is the page (as the old Booth's).
  return (
    <>
      <h1 className="sr-only">Booth</h1>
      {/* The second click of the double click that opened the Booth changes nothing in it: no start point moved, no word selected, no card opened (#4276). */}
      <div
        className="contents"
        onClickCapture={(event) => {
          if (event.currentTarget.contains(event.target as Node) && pressIsClickThrough(event.currentTarget)) event.stopPropagation();
        }}
        onMouseDownCapture={(event) => {
          if (!event.currentTarget.contains(event.target as Node) || !mouseDownIsClickThrough(event, event.currentTarget)) return;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {hasManuscript ? (
          <BoothLoaded navigate={navigate} exitTo={exitTo} projectFolder={projectFolder} projectName={projectName} checkSlot={checkSlot} />
        ) : (
          <NeedManuscript title="Booth" onImport={onImport} />
        )}
      </div>
    </>
  );
}

const BOOTH_KEY_PLACES = { text: '[data-booth-text]', current: '[data-current]', line: '[data-paragraph]', keepClear: '[data-heading]' };

/** Escape leaves the Booth while there is nothing to read yet (the session's own Escape takes over once there is). */
function BoothExit({ onExit, children }: { onExit: () => void; children: ReactNode }) {
  useCommand('booth.exit', onExit);
  return <CommandScope kind="booth">{children}</CommandScope>;
}

/** The chapter bar control the narrator is on (a row of its list counts as the picker), as a selector that finds it again; empty when focus is elsewhere. */
function chapterControlInUse(): string {
  const at = document.activeElement;
  if (at?.closest(CHAPTER_PICKER_OR_ROW)) return '[data-chapter-picker]';
  const arrow = at?.getAttribute('aria-label');
  return arrow === 'Previous chapter' || arrow === 'Next chapter' ? `[aria-label="${arrow}"]` : '';
}

const NONE: never[] = [];
const NOT_WHILE_STARTING = 'Not while a take is starting.';
/** The credits are no manuscript chapter, so nothing read in them is a suspected line to save (#3320). */
const NO_FLAGS: readonly SuspectedFlag[] = [];
const TEXT_WAIT_TOPIC = 'booth-text-wait';
const TEXT_WAIT_SAYS_MS = 1000;
const COLD_ENDED_TOPIC = 'booth-cold-read-ended';

function BoothLoaded({
  navigate,
  exitTo,
  projectFolder,
  projectName,
  checkSlot,
}: {
  navigate: (next: string) => void;
  exitTo: string;
  projectFolder: string;
  projectName?: string;
  checkSlot?: Props['checkSlot'];
}) {
  // Leaving the Booth puts back the input monitoring it turned on; stepping through chapters inside it does not.
  const overlay = useOverlay();
  // Whether the DAW records a take the app did not start, set where the control is known: the leave sends the DAW nothing then.
  const dawHoldsTake = useRef(false);
  // Set by the session once the app's take has started or run, and kept for this visit to the Booth: the narrator has acted here, so a late answer from the DAW (even after the take) does not choose their chapter.
  const takeBusy = useRef(false);
  // A chapter change ended a cold read (the session sets this as it unmounts): said here, which outlives the chapter, so it is said even when the
  // next chapter has nothing to read (#4210). Leaving the Booth drops it.
  const coldReadEnded = useRef(false);
  useEffect(() => {
    if (!coldReadEnded.current) return;
    coldReadEnded.current = false;
    overlay.toast(COLD_READ_CHAPTER_CHANGED, { topic: COLD_ENDED_TOPIC });
  });
  useReleaseBoothMonitorOnLeave(
    (sentence) => sayDawArming(overlay, sentence),
    () => dawHoldsTake.current,
  );
  const [params, setParams] = useSearchParams();
  // An address that cannot be read is no request: the gate in front of the page says so (it holds the page while a take records), and the page does not act on a half-read chapter.
  const asked = useMemo(() => (readAddress('booth', { search: `?${params.toString()}`, hash: '' }).kind === 'bad' ? null : readBoothQuery(params)), [params]);
  // The pickup session the address opened; opening the Booth any other way is no session. It stays across chapter changes.
  const pickupKey = readPickupIds(params).join(',');
  const pickupIds = useMemo(() => (pickupKey ? pickupKey.split(',') : []), [pickupKey]);
  // The line the session is on, kept here so it survives the chapter change a jump to another chapter's line makes.
  const [pickAt, setPickAt] = useState<string | null>(null);
  // What the page shows; it follows the address unless a take runs, when the session asks first (`BoothSession`).
  const [shown, setShown] = useState(asked);
  // True from the first commit of a session: until then the page reads what the address says, so a chapter chosen at open (the kept one, the DAW's) is the first one
  // read, never the first chapter of the book drawn for a moment before `shown` catches up with the address.
  const sessionUp = useRef(false);
  // The chapter the narrator left the Booth on (browser storage, so it survives an app restart). Read once, when the Booth opens.
  const [kept] = useState<LastPlace | null>(() => (projectFolder ? loadLastPlace(projectFolder) : null));
  const data = useBoothData(sessionUp.current ? shown : asked, kept);
  // The Booth opens on the chapter the DAW is on when the address names none, and moves the DAW to the chapter the address names.
  const openedByAddress = useRef(asked !== null);
  // The chapters the Booth opened on by itself (the one it opened on with no address, the one it followed the DAW to): the DAW is already there, so
  // it is not moved. A chapter the narrator goes to is moved to (BoothSession is keyed by the chapter), and one left stops being exempt, so going
  // back to it moves the DAW.
  const selfOpened = useRef(new Set<string>());
  const firstChapter = useRef(false);
  const shownChapter = data.source?.chapter.id ?? '';
  if (shownChapter !== '' && !firstChapter.current) {
    firstChapter.current = true;
    // The chapter the Booth opens on because the narrator left it there is not exempt: the DAW has been somewhere else since (a restart), so it is
    // moved to it once it can follow (#3428, A12). Only a chapter that nothing remembered is one the DAW is assumed to be on.
    if (!openedByAddress.current && kept?.chapterId !== shownChapter) selfOpened.current.add(shownChapter);
  }
  const lastChapter = useRef('');
  useEffect(() => {
    if (lastChapter.current !== '' && lastChapter.current !== shownChapter) selfOpened.current.delete(lastChapter.current);
    lastChapter.current = shownChapter;
  }, [shownChapter]);
  // The chapter the narrator left the Booth on is read first: the DAW may already be on it (a return from another page), and then it is not moved.
  const readDawFirst = !openedByAddress.current && kept !== null && kept.chapterId === shownChapter;
  const moveDaw = openedByAddress.current || (shownChapter !== '' && !selfOpened.current.has(shownChapter));
  const chapterIds = useMemo(() => data.chapters?.map((item) => item.id), [data.chapters]);
  // With no chapter asked for, the Booth opens on the chapter the narrator last left in this project, at the place they left; the DAW's chapter
  // is the way in only when none is kept (or the chapter is gone). The place is read once, when the Booth opens.
  const [returning, setReturning] = useState<LastPlace | null>(null);
  // A reload (or a link naming the chapter with no line) keeps the chapter in the address: the place kept for that chapter is still where it opens.
  const [reloaded, setReloaded] = useState<LastPlace | null>(() => (asked && !asked.from && kept?.chapterId === asked.chapter ? kept : null));
  // The one order for the chapter to open on (`openingChapter`, the Companion's too): a running session, then the kept place, then the DAW's chapter, then the
  // last read. Known once the chapters are read; until then the Booth cannot say, and holds its save.
  const opening = openingChapter({ asked: asked?.chapter ?? null, host: data.host, kept, chapters: data.chapters, lastRead: data.lastRead, daw: 'unasked' });
  const planned = asked === null && opening !== 'ask-daw' && opening.by === 'kept' ? kept : null;
  const undecided = asked === null && kept !== null && chapterIds === undefined;
  useEffect(() => {
    if (!planned) return;
    setReturning(planned);
    setParams(new URLSearchParams(boothQuery({ chapter: planned.chapterId }, pickupIds).slice(1)), { replace: true });
  }, [planned, pickupIds, setParams]);
  const goingBackTo = returning ?? reloaded ?? planned ?? (undecided ? kept : null);
  const followingDaw = useFollowDawOnOpen({
    // Asked only when the order reaches the DAW: a running session or a kept place before it means the DAW is not asked where it is.
    enabled: opening === 'ask-daw',
    chapterIds,
    busy: () => takeBusy.current,
    onChapter: (chapterId) => {
      selfOpened.current.add(chapterId);
      setParams(new URLSearchParams(boothQuery({ chapter: chapterId }, pickupIds).slice(1)), { replace: true });
    },
  });
  // With nothing to read there is no session, so no take to protect: the page follows the address (the panel's way back changes it).
  const nothingToRead = !data.source;
  useEffect(() => {
    if (nothingToRead || !sessionUp.current) setShown(asked);
  }, [nothingToRead, asked]);
  const holding = followingDaw || (asked === null && planned !== null);
  useEffect(() => {
    if (data.source && !holding) sessionUp.current = true;
  }, [data.source, holding]);
  const measurements = usePort('measurements');
  // The chapter's session is built afresh for each chapter, so the arrow or the picker the narrator used is gone with the old one: the new one takes the focus back (#4339).
  const chapterControl = useRef('');
  const drawnChapter = useRef('');
  drawnChapter.current = shownChapter;
  useEffect(() => {
    const selector = chapterControl.current;
    if (!selector) return;
    chapterControl.current = '';
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (!active || active === document.body || active.tagName === 'MAIN') document.querySelector<HTMLElement>(selector)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [shownChapter]);
  // A chapter is changed in the address (replacing it, so Back leaves the Booth rather than stepping through chapters).
  const restore = useCallback(
    (target: BoothChapterTarget) => setParams(new URLSearchParams(boothQuery(target, pickupIds).slice(1)), { replace: true }),
    [setParams, pickupIds],
  );
  const choose = useCallback(
    (target: BoothChapterTarget) => {
      // Back to the chapter already drawn changes nothing, so nothing is left to hand back later.
      chapterControl.current = target.chapter === drawnChapter.current ? '' : chapterControlInUse();
      // The narrator's own pick or step is the one place the Booth makes a chapter the project's last (the DAW's, the kept one and a link's address are not written here).
      saveSharedChapter(projectFolder, target.chapter);
      restore(target);
    },
    [restore, projectFolder],
  );

  const { source } = data;
  // The Booth fills the window, so a read that failed or has not ended has no rail to leave by: both leave as Escape does elsewhere (for
  // Pickups when the address names a pickup session, else the page the Booth was opened from).
  const leave = () => navigate(pickupIds.length > 0 ? BOOTH_LINKS.pickups : exitTo);
  if (data.error)
    return (
      <BoothExit onExit={leave}>
        <BoothGutter>
          <LoadError title="Booth" message={data.error} details={data.errorDetails} retry={data.retry} exit={{ label: 'Leave the Booth', onClick: leave }} />
        </BoothGutter>
      </BoothExit>
    );
  if (data.chapters?.length === 0)
    return (
      <BoothMessage title="This manuscript has no chapters to read">
        The Booth reads narration chapters. Import a manuscript with at least one narration chapter first.
      </BoothMessage>
    );
  // Nothing asked, nothing kept and the DAW's first answer not in: no chapter is drawn yet, so the narrator never sees one the Booth then leaves.
  if (holding)
    return (
      <BoothExit onExit={leave}>
        <BoothSkeleton status="Opening your chapter…" />
      </BoothExit>
    );
  if (!source) {
    // Still reading the chapters (or the credits): the page's frame, drawn as blocks. A failed read is the alert above, never this.
    if (!data.unavailable)
      return (
        <BoothExit onExit={leave}>
          <BoothSkeleton />
        </BoothExit>
      );
    return (
      <BoothUnavailable
        why={data.unavailable}
        onSetUpCredits={() => navigate(`${BOOTH_LINKS.settings}#credits`)}
        onChapters={() => navigate(BOOTH_LINKS.script)}
        onExit={leave}
      />
    );
  }
  const key = source.chapter.id;
  return (
    <>
      <BoothSession
        key={key}
        source={source}
        from={shown?.from}
        requested={asked}
        moveDaw={moveDaw}
        readDawFirst={readDawFirst}
        projectFolder={projectFolder}
        projectName={projectName}
        checkSlot={checkSlot}
        returnTo={goingBackTo ?? undefined}
        onReturned={() => {
          setReturning(null);
          setReloaded(null);
        }}
        adopt={setShown}
        data={data}
        choose={choose}
        restore={restore}
        navigate={navigate}
        exitTo={pickupIds.length > 0 ? BOOTH_LINKS.pickups : exitTo}
        pickupIds={pickupIds}
        pickAt={pickAt}
        onPick={setPickAt}
        measurements={measurements}
        holdsTake={dawHoldsTake}
        takeBusy={takeBusy}
        coldReadEnded={coldReadEnded}
      />
    </>
  );
}

type SessionProps = {
  /** Set by the session: the DAW records a take the app did not start (the leave sends it nothing then). */
  holdsTake: { current: boolean };
  /** Set by the session: the app's take is starting or running, or the DAW records. */
  takeBusy: { current: boolean };
  coldReadEnded: { current: boolean };
  source: BoothSource;
  from?: BoothStart;
  /** What the address asks for now, and how the page takes it on. */
  requested: BoothChapterTarget | null;
  /** The Booth was opened at a chapter: the DAW is moved to it too. */
  moveDaw: boolean;
  readDawFirst: boolean;
  /** The project the place is kept under, and the place to go back to (the Booth opened on the chapter the narrator left). */
  projectFolder: string;
  projectName?: string;
  checkSlot?: (element: HTMLElement | null) => void;
  returnTo?: LastPlace;
  /** The place is back (or there was none): the page stops offering it, so a later visit to this chapter in the same Booth opens where it is. */
  onReturned: () => void;
  adopt: (target: BoothChapterTarget) => void;
  data: ReturnType<typeof useBoothData>;
  choose: (target: BoothChapterTarget) => void;
  restore: (target: BoothChapterTarget) => void;
  navigate: (next: string) => void;
  exitTo: string;
  /** The pickup session's lines (empty: none), the line it is on, and how the page is told it moved. */
  pickupIds: readonly string[];
  pickAt: string | null;
  onPick: (id: string) => void;
  /** Where the footer's room tone is read. */
  measurements: Pick<MeasurementsPort, 'roomTone'>;
};

/** One chapter in the Booth (the credits are chapters, read from their rendered text). Keyed by it, so a new chapter starts with a clean take, position and session. */
function BoothSession({
  source,
  from,
  requested,
  moveDaw,
  readDawFirst,
  projectFolder,
  projectName,
  checkSlot,
  returnTo,
  onReturned,
  adopt,
  data,
  choose,
  restore,
  navigate,
  exitTo,
  pickupIds,
  pickAt,
  onPick,
  measurements,
  holdsTake,
  takeBusy,
  coldReadEnded,
}: SessionProps) {
  const overlay = useOverlay();
  const journal = useJournal();
  const keymap = useUserKeymap();
  const daw = usePort('daw');
  // The chapter whose paragraphs are read; the credits chapters have none, so everything that works on paragraphs of the manuscript is off for them.
  const chapter = source.kind === 'chapter' ? source.chapter : undefined;
  const chapterId = source.chapter.id;
  const session = useTeleprompterSession({
    chapterId: chapter?.id ?? '',
    chapter,
    credits: source.kind === 'credits' ? { kind: source.credits, text: source.preview.text } : undefined,
  });
  const title = source.kind === 'credits' ? CREDITS_LABEL[source.credits] : headingName(source.chapter);
  // Whether a take runs or is starting, one step behind the control below: nothing is added to the page then, so what the Story Bible answers meanwhile waits for its end.
  const [taking, setTaking] = useState(false);
  const { storyBible } = data;
  const entities = useHeldInTake(taking, storyBible.entities ?? NONE);
  const types = useHeldInTake(taking, storyBible.types ?? NONE);
  // Cues the take began with still follow the narrator's own corrections and Undo.
  const cuesUnread = useHeldInTake(taking, storyBible.cues === undefined);
  const cues = (cuesUnread ? undefined : storyBible.cues) ?? NONE;
  const namesNotRead = useHeldInTake(taking, storyBible.namesNotRead);
  const castNotRead = useHeldInTake(taking, storyBible.castNotRead);
  const paragraphs = useMemo(
    () =>
      source.kind === 'credits'
        ? creditsParagraphs(source.credits, source.preview.text)
        : // The chapter's title and subtitle are its first lines, read like any other (#2251 item 7); the credits' name is not read. They
          // come with the paragraphs, so the text is empty until it has loaded and a place waiting for it (the last place, a line from Script) still waits.
          session.paragraphs?.length
          ? [...headingParagraphs(source.chapter), ...readingParagraphsOf(session.paragraphs, cues, cueSpeakerEntries(entities, types))]
          : [],
    [source, session.paragraphs, cues, entities, types],
  );
  const recordId = chapterId;
  // The chapter's text is drawn (the credits' comes with their preview): until then nothing stands in for it, and a take waits for it (#4543).
  const textReady = source.kind === 'credits' || session.paragraphs !== undefined;
  const textFailed = !textReady && session.textError !== undefined;
  const textState = useRef({ ready: textReady, failed: textFailed, retry: session.retryText });
  textState.current = { ready: textReady, failed: textFailed, retry: session.retryText };
  const textWaiters = useRef<((read: boolean) => void)[]>([]);
  const sayTextNotRead = () => overlay.toast(TEXT_NOT_READ, { tone: 'error', topic: TEXT_WAIT_TOPIC });
  // The page keeps its Retry (the whole-page error); the app reads the text again by itself too (#5046).
  const textAgain = useReadAgain(textFailed, () => Promise.resolve(textState.current.retry()));
  // A take waits for two reads of a chapter just opened, the text and the microphone: the press is kept until both are in (#4543, #5019).
  const textRead = () => {
    if (textState.current.ready && listeningReady.current) return null;
    if (textState.current.failed) {
      sayTextNotRead();
      return Promise.resolve(false);
    }
    const waiting = setTimeout(
      () => overlay.toast(textState.current.ready ? WAITING_FOR_MICROPHONE : WAITING_FOR_TEXT, { topic: TEXT_WAIT_TOPIC }),
      TEXT_WAIT_SAYS_MS,
    );
    return new Promise<boolean>((resolve) => textWaiters.current.push(resolve)).finally(() => clearTimeout(waiting));
  };
  const dropTextWait = () => {
    overlay.dismissTopic(TEXT_WAIT_TOPIC);
    textWaiters.current.splice(0).forEach((resolve) => resolve(false));
  };
  // Leaving the chapter drops a press that still waits for its text.
  useEffect(() => dropTextWait, []); // eslint-disable-line react-hooks/exhaustive-deps
  // The pickup session and the bookmarks need the page's reading position, and the page tells them of takes and right-clicks.
  const parts = useRef<{
    takeStopped?: (take: StoppedTake) => Promise<number>;
    takeLeft?: (take: { began: number; stopped: number }) => void;
    menuItems?: (target: Element) => ContextMenuItem[];
    escapeStoppedSample?: () => boolean;
    recordBlocked?: (block: RecordBlock, byEnter: boolean) => void;
  }>({});
  // Whether the address asks for a chapter other than the one this session draws: a chapter is opening. Read from the address the browser holds right now, at every press: it is ahead of this render while
  // the page draws a big chapter at low priority (the router's own state is not, and a press then saw the old address), and it clears itself the moment the two agree, so no timer can release it early.
  const drawn = source.chapter.id;
  const chapterOpening = () => {
    if (typeof window === 'undefined') return false;
    const asked = readBoothQuery(new URLSearchParams(window.location.search))?.chapter ?? null;
    return asked !== null && asked !== drawn;
  };
  // The address path this session was drawn at (the Booth's own, `/booth`): any other path means the page is going (a route change to Production, the palette, the rail, a project switch), and a start is ignored.
  const homePath = useRef(typeof window === 'undefined' ? '' : window.location.pathname);
  // Drawn while a held Back was still being put back, the line above read the entry behind: read again once history is here (#4317).
  useEffect(() => {
    const again = () => (homePath.current = window.location.pathname);
    window.addEventListener(HISTORY_RESTORED, again);
    return () => window.removeEventListener(HISTORY_RESTORED, again);
  }, []);
  const micProblem = useRef<string | null>(null);
  // Set below with the listening microphone: whether the reads it is resolved from are in.
  const listeningReady = useRef(false);
  const undoGesture = keymap['undo.last']?.find((gesture) => gesture.source === 'keyboard');
  // The voices are made below, from the page; the page asks them at a press whether a voice key's take is owed or a choice is still out.
  const dropOwedTake = useRef<() => 'none' | 'ignored' | 'dropped'>(() => 'none');
  const voiceChoiceOut = useRef<() => Promise<boolean> | null>(() => null);
  const voiceChoiceNames = useRef<() => VoiceChoiceNames>(() => ({ nameOf: () => undefined }));
  const voiceChoiceEnds = useRef({ giveUp: () => {}, tookOn: (_trackGuid: string | undefined) => {} });
  const dropVoiceWait = useRef<() => void>(() => undefined);
  const voiceTakeQueued = useRef(false);
  const page = useBoothPage({
    dropOwedTake: () => dropOwedTake.current(),
    dropVoiceWait: () => dropVoiceWait.current(),
    chapterOpening,
    textRead,
    dropTextWait,
    coldReadEnded,
    leavingBooth: () => typeof window !== 'undefined' && window.location.pathname !== homePath.current,
    undoKeys: undoGesture ? gestureKeys(undoGesture) : undefined,
    undoShortcut: undoGesture ? gestureAriaShortcut(undoGesture) : undefined,
    micProblem: () => micProblem.current,
    projectFolder,
    recordId,
    // Audio on the track counts too: the host names no end for a take that reached no further than the title.
    hasRecording: chapter ? data.recorded[chapter.id] !== undefined || hasAudio(chapter.recordedSeconds) : false,
    title,
    credits: source.kind === 'credits',
    paragraphs,
    session,
    daw,
    guard: journal,
    journal,
    overlay,
    from,
    navigate,
    exitTo,
    onTakeStopped: (take) => parts.current.takeStopped?.(take),
    onTakeLeft: (take) => parts.current.takeLeft?.(take),
    menuItems: (target) => parts.current.menuItems?.(target) ?? [],
    escapeStoppedSample: () => parts.current.escapeStoppedSample?.() ?? false,
    onRecordBlocked: (block, byEnter) => parts.current.recordBlocked?.(block, byEnter),
    voiceChoiceOut: () => voiceChoiceOut.current(),
    voiceChoiceNames: () => voiceChoiceNames.current(),
    voiceGivenUp: () => voiceChoiceEnds.current.giveUp(),
    takeOnVoice: (trackGuid) => voiceChoiceEnds.current.tookOn(trackGuid),
    recordedThrough: chapter ? data.recorded[chapter.id] : undefined,
    voiceTakeQueued: () => voiceTakeQueued.current,
  });
  const { control, at, units } = page;
  // Why a change that waits for the take to end is off: a take REAPER started is stopped there, not here.
  const stoppingCalledOff = useSyncExternalStore(subscribeCalledOff, calledOffStopping);
  const whileRecording = NOT_WHILE_RECORDING;

  const chapterLabels = useMemo(() => (data.chapters ?? []).map((item) => ({ id: item.id, name: chapterName(item, 'short') })), [data.chapters]);
  const chapterLabel = useCallback((id: string) => chapterLabels.find((item) => item.id === id)?.name ?? id, [chapterLabels]);
  const { seek, pick } = page;
  const jumpToLine = (line: PickupItem) => {
    onPick(line.id);
    if (line.chapterId !== chapterId) choose({ chapter: line.chapterId });
    else if (line.paragraphId) pick(line.paragraphId, 0);
  };
  const pickups = usePickupSession({
    ids: pickupIds,
    chapterId: chapter?.id ?? '',
    units,
    recording: control.recording,
    taking,
    hush: storyBible.hush,
    reading: page.position?.paragraphId,
    onReached: onPick,
    onJump: jumpToLine,
    blocked: page.moveBlocked,
    initialAt: pickAt,
    whileRecording,
  });
  // A take that read over a suspected line puts it on the shared pickup list; it also raises the take's message, the pickups named in it.
  const suspected = useSuspectedPickups({ chapterId: recordId, flags: source.kind === 'credits' ? NO_FLAGS : page.flags });
  const readBetween = ({ began, stopped }: { began: number; stopped: number }) =>
    new Set(units.slice(Math.min(began, stopped), Math.max(began, stopped) + 1).map((unit) => unit.paragraphId));
  // Left with the app's take still recording: what it has flagged so far is held for whatever ends the take (#4560).
  parts.current.takeLeft = (take) =>
    holdLeftLines(projectFolder, source.kind === 'credits' ? NO_FLAGS : keptLines(suspectedLines(page.flags, readBetween(take))));
  // The take that was left ended with this page not following it.
  useLeftLinesAfterTake(projectFolder, control.recording, (left) => void suspected.takeStopped({ paragraphIds: new Set(), left, survivesMoves: 1 }));
  parts.current.takeStopped = async (take) => {
    // Taken before any wait: this stop is the one that says them.
    const left = takeLeftLines(projectFolder);
    const marks = await pickups.takeStopped(take);
    // One message for the stop: it names the marked pickups and the added lines, with one Undo for all of it.
    const added = await suspected.takeStopped({
      paragraphIds: readBetween(take),
      left,
      quiet: take.quiet,
      survivesMoves: take.survivesMoves,
      later: take.later,
      before: marks,
      byDaw: take.byDaw,
      undoTake: take.undoTake,
      entry: take.entry,
      title: take.title,
    });
    return (marks?.count ?? 0) + added;
  };
  // The reading starts on the session's line when it is in this chapter: opened from Pickups, or after a jump to another chapter. A place the address names
  // is kept when the chapter has it.
  const startLine = pickups.lines.find((line) => line.id === pickups.at);
  const placed = useRef(false);
  const { startOn } = pickups;
  // Where the text was first drawn: the list is being read since then, and however late it comes it does not take a narrator who has moved or recorded back to
  // the first line.
  const openedAt = useRef<ReadingPosition>(undefined);
  const spot = page.position;
  useEffect(() => {
    if (placed.current || units.length === 0 || paragraphs.length === 0) return;
    openedAt.current ??= spot;
    const moved = spot?.paragraphId !== openedAt.current?.paragraphId || spot?.word !== openedAt.current?.word;
    if (taking || moved || paragraphs.some((paragraph) => paragraph.id === from?.paragraphId)) placed.current = true;
    if (placed.current || !startLine) return;
    placed.current = true;
    if (startLine.chapterId !== chapter?.id || !startLine.paragraphId) return;
    startOn(startLine.id);
    onPick(startLine.id);
    pick(startLine.paragraphId, 0);
  }, [startLine, units.length, chapter?.id, pick, startOn, onPick, spot, paragraphs, from, taking]);

  const bookmarkUndoKey = useMemo(
    () => (undoGesture ? { keys: gestureKeys(undoGesture), shortcut: gestureAriaShortcut(undoGesture) } : undefined),
    [undoGesture],
  );
  const bookmarks = useBoothBookmarks({
    undoKey: bookmarkUndoKey,
    chapterId: chapter?.id ?? '',
    openChapterId: chapterId,
    chapters: chapterLabels,
    paragraphs,
    units,
    // The credits chapters have no paragraphs: nothing there can be bookmarked.
    position: chapter ? page.position : undefined,
    recording: control.recording,
    whileRecording,
    paragraphIndex: (id) => session.paragraphs?.find((item) => item.id === id)?.index ?? null,
    seek,
    blocked: page.moveBlocked,
    goToChapter: (chapterId, at) => choose({ chapter: chapterId, from: at }),
  });
  // A page break after the paragraph that brings a page to Booth.words_per_page words; the credits chapters have no paragraphs and so none.
  const wordsPerPage = useWordsPerPage();
  const breaks = useMemo(() => (chapter ? pageBreaks(paragraphs, units, wordsPerPage) : []), [chapter, paragraphs, units, wordsPerPage]);
  const pageStarts = useMemo(() => new Set(breaks.map((pageBreak) => pageBreak.paragraphId)), [breaks]);
  // Shift+F10 and the Menu key open the right-click menu of the word you are on (on a bookmark's flag, the flag's own; no other control has one). Only there does the menu
  // also offer "Read to page N", the next page's label's own item: the labels are no tab stops, so it is their keyboard route (#3299).
  const menuByKey = useRef(false);
  parts.current.menuItems = chapter
    ? (target) => {
        const items = bookmarks.menuItems(target);
        const at = paragraphs.findIndex((paragraph) => paragraph.id === page.position?.paragraphId);
        const next = menuByKey.current ? breaks.find((pageBreak) => paragraphs.findIndex((p) => p.id === pageBreak.paragraphId) > at) : undefined;
        if (!next) return items;
        const spot = { chapterId: chapter.id, paragraphId: next.paragraphId, offset: next.offset };
        return [...items, { key: 'read-to-page', label: `Read to page ${next.page.toLocaleString()}`, onSelect: () => void bookmarks.readToHere(spot) }];
      }
    : undefined;
  useCommand('booth.menu', () => {
    const own = document.activeElement?.closest<HTMLElement>('[data-bm]');
    const target = own ?? page.root.current?.querySelector<HTMLElement>('[data-booth-text] [data-current]');
    if (!target) return;
    // "Here" is never a word nobody can see: a view that has left the word (scrolled) goes back to it first.
    const area = page.root.current?.querySelector('[data-booth-text]')?.getBoundingClientRect();
    const at = target.getBoundingClientRect();
    if (!own && area && (at.top < area.top || at.bottom > area.bottom)) page.view.current?.back();
    menuByKey.current = !own;
    openContextMenu(target, target.getBoundingClientRect());
    menuByKey.current = false;
  });

  // Ctrl+F opens the jump menu; its search finds the text in this chapter and brings the match into view (during a take, without moving the reading).
  const find = useBoothFind({ chapterId: recordId, paragraphs, recording: control.recording, held: page.readingHeld, seek, view: page.view });

  const recordedThrough = chapter ? data.recorded[chapter.id] : undefined;
  useChapterResume({
    chapter,
    paragraphs,
    unitCount: textReady ? units.length : 0,
    projectFolder,
    returnTo,
    explicit: !!from || pickupIds.length > 0,
    recordedThrough,
    hasAudio: hasAudio(chapter?.recordedSeconds),
    nothingRecorded: chapter ? data.nothingRecorded.has(chapter.id) && !tookThisRun(projectFolder, chapter.id) : false,
    position: page.position,
    listening: session.active,
    refreshRecorded: data.refreshRecorded,
    recordedStale: data.recordedStale,
    forgetRecordedStale: data.forgetRecordedStale,
    seek: page.seek,
    choose: page.choose,
    place: page.place,
    setOpened: page.setOpened,
    onReturned,
  });
  const recordedLabel = recordedThroughLabel(chapter ? data.recordedAt[chapter.id] : undefined, paragraphs);

  const side = useBoothSideOpen();
  const pressGestures = keymap['booth.focused.press'];
  const pressKey = useMemo(() => {
    const [first] = pressGestures ?? [];
    if (!first) return undefined;
    const bound = new Set(pressGestures?.map(serializeGesture));
    return {
      label: gestureKeys(first).join('+'),
      aria: gestureAriaShortcut(first),
      matches: (event: KeyboardEvent) => bound.has(serializeGesture(gestureFromKeyboardEvent(event))),
    };
  }, [pressGestures]);
  // A take (the Booth's, one it is starting, or the DAW's own) or a cold read: the text is being read.
  const reading = control.recording || control.dawRecords || control.starting || page.coldRead.on;
  useHoldDawDialog(reading);
  const startedInDaw = control.recording ? !control.startedByApp : control.dawRecords && !control.starting;
  // What a bookmark's editor says of its keys, the take keys that act in a box (Space types there) and the press key, and where it may stand.
  const editorKeys = useMemo(() => {
    if (!pressKey) return undefined;
    // Space types in a box, as a letter does. To the narrator the numpad's Enter is Enter: it is named only where Enter is not.
    const acts = takeKeyChords(keymap).filter((chord) => !(chord.length === 1 && (chord[0] === 'Space' || chord[0]?.length === 1)));
    const enter = acts.some((chord) => chord.join('+') === 'Enter');
    const take = acts.filter((chord) => !(enter && chord.join('+') === 'Num Enter'));
    return { take, press: pressKey, reading, startedInDaw, place: () => editorPlace(reading) };
  }, [keymap, pressKey, reading, startedInDaw]);
  const marks = useBoothMarks((message) => overlay.toast(message, { tone: 'error' }));
  const decorated = useMemo(
    () => (source.kind === 'chapter' ? boothDecorations(paragraphs, entities, marks, types) : { decorations: [], notes: [] }),
    [source, paragraphs, entities, marks, types],
  );
  // The names and marks, and the search's matches over them; the same array until one of them changes, since the text re-cuts its words on a new one.
  const textDecorations = useMemo(
    () => (find.decorations.length > 0 ? [...decorated.decorations, ...find.decorations] : decorated.decorations),
    [decorated.decorations, find.decorations],
  );
  // What the side panel's Reference shows: a clicked Story Bible name, a marked word or a note under a paragraph, read-only.
  const referenced = useBoothReference(recordId);
  const reference = useMemo(() => referenceOf(referenced.target, entities, marks, types), [referenced.target, entities, marks, types]);

  // Opened at a chapter, the DAW goes there too: to the end of its track. A place the narrator chose is looked up by Record when the take starts.
  const moveTarget = useMoveTarget({ units });
  const followChapterInDaw = useFollowChapterInDaw();
  // Until the DAW's transport has been read once (`project`), whether it records is not known: the move waits for it rather than guess.
  const dawRecording = useIsRecording() || control.recording || (control.project === null ? !control.projectFailed : control.project.playState === 'recording');
  // A take the DAW holds that the app did not start (the narrator pressed Record there) is not armed over: the host refuses, and the arm is sent once it ends.
  const dawHoldsOthersTake =
    (control.project === null ? !control.projectFailed : control.project.playState === 'recording') && !(control.recording && control.startedByApp);
  holdsTake.current = dawHoldsOthersTake;
  // Not `dawRecording`: that holds until the transport has been read once, and a take the DAW holds that the app did not start is not the narrator acting here. A latch.
  useLatchOnce(takeBusy, (control.recording && control.startedByApp) || control.starting);
  const moving = useMoveDawOnOpen({
    enabled: moveDaw,
    follow: followChapterInDaw,
    chapterId,
    // The DAW is never moved while it records (the host refuses), so a Booth opened mid-take sends nothing and shows no refusal for it.
    canFollow: !!control.capabilities?.capabilities.follow_position?.available && !dawRecording,
    target: moveTarget,
    onlyIfElsewhere: readDawFirst,
    say: (sentence) => overlay.toast(sentence, { tone: 'error', topic: 'daw-follow' }),
  });
  useDawPullBack(chapterId, moving);

  // While the DAW records this chapter it is soloed in place so the other chapters are quiet, and the stop takes it off (#3670; a pickup session is recorded here too).
  // Only a take this app started counts: a take started by hand may be on another chapter's track, which a solo here would silence, and a project still
  // loading is not a recording (unlike the conservative dawRecording above).
  useDawSoloesChapter(chapterId, control.recording && control.startedByApp);
  const { people, inThisChapter, characters, lines, inChapter, colourOf, setSpeaker } = useBoothSpeakers({
    paragraphs,
    units,
    entities,
    types,
    correctCue: storyBible.correctCue,
    toast: (text) => overlay.toast(text, { tone: 'error' }),
  });
  // The project's voice samples, the guards (a take records, or the DAW cannot be heard) and the pause of a listening session while a sample plays.
  const samples = useBoothSamples({
    characters,
    inChapter,
    recording: control.recording,
    hush: storyBible.hush,
    recordingWhy: whileRecording,
    recorder: { unknown: control.readFailed, checkedAt: control.checkedAt, checkAgain: control.checkAgain },
    listening: { active: session.active, paused: session.paused, pause: session.pause },
    // A refusal during a take goes when the take ends.
    notify: (text, tone) => overlay.toast(text, tone ? { tone } : control.recording ? { topic: HELD_TOPIC } : undefined),
  });
  // Escape stops a sample before it leaves the Booth: a sample playing, or one the window's Escape listener has just stopped on this very press.
  parts.current.escapeStoppedSample = () => {
    if (!samples.activeId && !escapeJustStoppedASample()) return false;
    samples.stop();
    return true;
  };
  // V: the primary sample of the speaker of the phrase the reading is on, and again to stop it. A phrase nobody speaks in quotes is Narration's.
  useCommand('booth.voice-sample', () => {
    const unit = units[at.cur];
    if (!unit) return;
    if (unit.quoted && unit.speaker === UNKNOWN_SPEAKER) return overlay.toast('Choose who speaks this line first: press its speaker chip.');
    samples.toggleSpeaker(unit.quoted ? unit.speaker : NARRATION_SPEAKER);
  });

  // The chapter's voices, when it is linked to a folder holding tracks of its own (docs/prds/booth-voice-tracks.prd.md): Num 0 to Num 9 choose one, Num + and Num −
  // step through them, Num . opens the list; during a take the choice switches the recording live.
  const voiceToast = useCallback(
    (text: string, tone?: 'error' | 'info', action?: ToastAction, topic?: string) =>
      overlay.toast(text, tone === 'error' || topic ? { ...(tone === 'error' ? { tone, action } : {}), ...(topic ? { topic } : {}) } : undefined),
    [overlay],
  );
  // "Who is in Num N?" (phase 5, #2839): a key with no track behind it asks, after stopping a take this app runs as Stop does.
  const [whoAsk, setWhoAsk] = useState<WhoAsk | null>(null);
  // A cold read needs no voice and no track (#3430): who records a character is not asked, and nothing is added at the DAW.
  const coldMode = page.coldRead.mode && !control.recording;
  const dest = destinationFor(useVoiceLayout());
  const voices = useBoothVoices({
    chapterId: recordId,
    recording: control.recording,
    heldInDaw: control.recording && !control.startedByApp ? STOP_FIRST_FOR_VOICE : undefined,
    hush: storyBible.hush,
    punchStarting: page.passageVoiceHeld,
    coldRead: coldMode,
    notify: voiceToast,
    characters,
    readCharacters: storyBible.readNames,
    stopTake: page.stopTake,
    // In Cold read mode the hook chooses nothing (`coldRead` above), so a voice choice never starts a take there; the guard keeps it from starting a cold read.
    startTake: (keyPressedAt) => (coldMode ? Promise.resolve() : page.pressFromKey(keyPressedAt)),
    echoesStop: control.echoesStop,
    onNoTrack: (key) => setWhoAsk({ kind: 'key', key }),
    asking: whoAsk !== null,
    startOut: page.takeStarting,
  });
  // One Retry for all the page could not read, in the top bar: it reads what is not being read already, and is busy only while all of it is.
  const missing = [storyBible.again, samples.again, pickups.again, ...voices.again].filter((read) => read.shown);
  const readMissing = () => missing.filter((read) => !read.busy).forEach((read) => read.run());
  const readAgain = useHeldInTake(taking, missing.length > 0);
  // During a take it may only go: the voice pressed then is named.
  const voiceUnread = useHeldInTake(taking, voices.unread) && voices.unread;
  dropOwedTake.current = voices.dropOwedTake;
  voiceChoiceOut.current = voices.whenChosen;
  voiceChoiceNames.current = () => ({
    asked: voices.current && voiceName(voices.current),
    askedGuid: voices.current?.guid,
    kept: voices.confirmed && voiceName(voices.confirmed),
    nameOf: (guid) => {
      const found = voices.voices.find((voice) => voice.guid.toLowerCase() === guid.toLowerCase());
      return found && voiceName(found);
    },
  });
  voiceChoiceEnds.current = { giveUp: voices.giveUp, tookOn: voices.tookOn };
  dropVoiceWait.current = voices.dropWaiting;
  // A voice key's take that waits long says so, as a start the DAW has does (#4355).
  const held = useHeldToast(overlay);
  useWaitingNote(held, voices.takeQueued, () => startWaitingSentence(control.capabilities?.daw));
  voiceTakeQueued.current = voices.takeQueued;
  // From the press on: the start is looked up by where the text is cut now.
  const inTake = control.recording || control.starting || page.startPending || voices.takeQueued;
  // #5144: the keys where they act, in the key strip's old place. Nothing shows during a take or a cold read.
  // A take started from the Keys button takes the button away: the keyboard goes to the text, not to <body>.
  const keysSlot = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if ((reading || inTake) && keysSlot.current?.contains(document.activeElement))
      page.root.current?.querySelector<HTMLElement>('[data-booth-text]')?.focus({ preventScroll: true });
  }, [reading, inTake, page.root]);
  // The side panel as a drawer lies over the text: labels under its shade would say nothing.
  const panelOver = side.drawer && side.open;
  const keys = useKeysShown(reading || inTake || panelOver);
  useCommand('keys.toggle', keys.toggle);
  const commands = useCommandRegistry();
  const keyHints = footerHints(
    'booth',
    keymap,
    undefined,
    undefined,
    new Set([
      ...(pickups.active ? ['pickupSession' as const] : []),
      ...(voices.voices.length > 0 ? ['voiceFolders' as const] : []),
      ...(voices.narratorOff ? ['narratorOff' as const] : []),
      ...(coldMode ? ['coldRead' as const] : []),
      ...(bookmarks.bookmarks?.length ? ['bookmarks' as const] : []),
      ...(page.endOff ? [] : ['recordingEnd' as const]),
    ]),
    // A key that does nothing now shows none.
  )
    .filter((hint) => !hint.off)
    // To the narrator the numpad's Enter is Enter: Record's label stays as narrow as its button allows ("All shortcuts" names it).
    .map((hint) => (hint.also ? { ...hint, also: hint.also.filter((chord) => chord.join('+') !== 'Num Enter') } : hint));
  // With Alt still down a shown key does what its label says, and the take keys and Home do their own job.
  useKeysUnderAlt(keys.shown, [...keyHints.map((hint) => hint.id!.slice('hint-'.length)), 'keys.toggle'], keymap);
  if (inTake !== taking) setTaking(inTake);
  const { setHush } = storyBible;
  const hush = inTake || !page.takeTold;
  useLayoutEffect(() => {
    setHush(hush);
    return () => setHush(false);
  }, [setHush, hush]);
  // The app shell's own reads (the voice setup) know nothing of a take: their message waits for it too (#5247).
  useLayoutEffect(() => (hush ? holdUnreadReports(AFTER_TAKE_MS) : undefined), [hush]);
  // A voice key's take waiting on its voice is a take starting: the mode is settled for it as for any press.
  const coldRead = voices.takeQueued ? { ...page.coldRead, starting: true, disabledReason: MODE_SETTLED, lockedReason: MODE_SETTLED } : page.coldRead;
  // Entering the chapter arms the voice the next take records on and monitors it (the same switch as the move above); a cold read waits for its end.
  const armNow = useArmBoothOnOpen({
    enabled: !coldMode && source.kind === 'chapter',
    follow: followChapterInDaw,
    chapterId,
    canArm: !!control.capabilities?.capabilities.record?.available && !dawHoldsOthersTake,
    recording: control.recording,
    // The host's voice, not the one just pressed: a refused choice must not owe the DAW an arm after the take.
    voice: voices.confirmed?.guid ?? '',
    say: (sentence) => sayDawArming(overlay, sentence),
  });
  const askWho = useCallback(
    (ask: WhoAsk) => (coldMode ? voiceToast(coldReadNoVoice(voices.voices.length > 0)) : setWhoAsk(ask)),
    [coldMode, voiceToast, voices.voices.length],
  );
  const [voiceListOpen, setVoiceListOpen] = useState(false);
  // The list was opened by its key while focus was not on the voice control, so nothing it opens hands focus to that control (#4339).
  const voiceListByKey = useRef(false);
  const cast = useMemo(() => chapterCast(people, voices.voices), [people, voices.voices]);
  // The side panel lists the chapter's characters in the one order the voice list and the speaker picker use.
  const sideVoices = useMemo(() => inCastOrder(inThisChapter, cast), [inThisChapter, cast]);
  // Another chapter is another folder: a question about this one's voices goes.
  useEffect(() => setWhoAsk(null), [recordId]);
  const askFor = useCallback(
    (characterId: string, choice?: 'new' | 'existing') => {
      const character = [...cast.inChapter, ...cast.elsewhere].find((each) => each.id === characterId);
      if (character) askWho({ kind: 'character', character, choice });
    },
    [cast, askWho],
  );
  const voiceKeys =
    voices.voices.length > 0
      ? {
          keyOf: (id: string) => cast.inChapter.find((character) => character.id === id)?.key,
          chordOf: (id: string) => cast.inChapter.find((character) => character.id === id)?.chord,
          speaks: (id: string) => (lines.get(id) ?? 0) > 0,
          add: (id: string) => askFor(id, 'new'),
          addWhy: control.recording ? whileRecording : undefined,
        }
      : undefined;
  useCommand('booth.voice.0', () => voices.byKey(0));
  useCommand('booth.voice.1', () => voices.byKey(1));
  useCommand('booth.voice.2', () => voices.byKey(2));
  useCommand('booth.voice.3', () => voices.byKey(3));
  useCommand('booth.voice.4', () => voices.byKey(4));
  useCommand('booth.voice.5', () => voices.byKey(5));
  useCommand('booth.voice.6', () => voices.byKey(6));
  useCommand('booth.voice.7', () => voices.byKey(7));
  useCommand('booth.voice.8', () => voices.byKey(8));
  useCommand('booth.voice.9', () => voices.byKey(9));
  useCommand('booth.voice.10', () => voices.byKey(10));
  useCommand('booth.voice.11', () => voices.byKey(11));
  useCommand('booth.voice.12', () => voices.byKey(12));
  useCommand('booth.voice.13', () => voices.byKey(13));
  useCommand('booth.voice.14', () => voices.byKey(14));
  useCommand('booth.voice.15', () => voices.byKey(15));
  useCommand('booth.voice.16', () => voices.byKey(16));
  useCommand('booth.voice.17', () => voices.byKey(17));
  useCommand('booth.voice.18', () => voices.byKey(18));
  useCommand('booth.voice.19', () => voices.byKey(19));
  useCommand('booth.voice.next', () => voices.step(1));
  useCommand('booth.voice.prev', () => voices.step(-1));
  useCommand('booth.voice.list', () => {
    // A cold read needs no voice: the list would only refuse every pick, so the key says so like the other voice keys.
    if (coldMode) return voiceToast(coldReadNoVoice(voices.voices.length > 0));
    // A folders project with no voice opens the control's own prompt, where the way on is (#4228); the other layouts say why with a toast.
    if (voices.voices.length === 0 && !voices.folders) return voiceToast(dest.noVoiceKeys(voices.linkKind, voices.unchecked), 'info');
    voices.reload();
    voiceListByKey.current = document.activeElement?.id !== VOICE_CONTROL_ID;
    setVoiceListOpen(true);
  });

  // The chapter list is the picker, the credits included (opening first, closing last, as the host lists them).
  const pickerChapters = (data.chapters ?? []).map((item) => {
    const detail = recordedAtDetail(data.recordedAt[item.id]);
    return { id: item.id, name: headingName(item), ...(detail ? { detail } : {}) };
  });
  const pickerValue = chapterId;
  const { changeChapter, step } = useChapterNavigation({
    requested,
    chapterId,
    recording: control.recording,
    starting: control.starting,
    endUnconfirmed: control.endUnconfirmed,
    leave: page.leave,
    adopt,
    choose,
    restore,
    repicked: (target) => saveSharedChapter(projectFolder, target.chapter),
    chapters: pickerChapters,
    toast: (text, topic) => overlay.toast(text, topic ? { topic } : undefined),
    whileRecording,
  });

  useBoothPageCommands({
    chapters: pickerChapters,
    current: pickerValue,
    choose: (id) => changeChapter({ chapter: id }),
    recording: control.recording,
    whileRecording,
    hasText: units.length > 0,
    toggleTake: page.toggleTake,
    punchAndRoll: page.punchAndRoll,
    movePhrase: page.movePhrase,
    backToTop: page.backToTop,
    goToEnd: page.goToEnd,
    endOff: page.endOff,
    exit: page.exit,
    pickups: { active: pickups.active, lines: pickups.lines.length, notRead: pickups.notRead, step: pickups.step },
    keymap,
    search: find.items,
    coldRead,
  });

  const words = paragraphs.reduce((sum, paragraph) => sum + wordCount(paragraph.text), 0);
  const wordsRead = units.slice(0, at.cur).reduce((sum, unit) => sum + unit.words, 0) + at.wcur;
  // The heading's words count toward the chapter's, but the paragraph numbers are the manuscript's: the heading is on paragraph 1.
  const lastParagraph = Math.max(0, paragraphs.length - 1);
  const progress = progressLine(
    {
      paragraph: bodyParagraphIndex(paragraphs, units[at.cur]?.paragraphIndex ?? 0) + 1,
      paragraphs: bodyParagraphIndex(paragraphs, lastParagraph) + 1,
      wordsRead,
      words,
      complete: recordedLabel?.complete,
    },
    !recordedLabel,
  );
  const capabilities = control.capabilities;
  // The tracks the dialog for an unlinked chapter offers are read here, in the background, as soon as the chapter is known: the
  // dialog then opens with them (#3669). A read that fails leaves the dialog to read for itself.
  usePrefetchMatch(recordId || null, capabilities?.reachable === true);
  // The held choice, with its tool and state. After a re-read that failed it may be a step behind, so when the capability report is about that same tool the chip
  // takes the state from the report; for another tool the report says nothing (it is REAPER's until Audacity answers), so the held state stands.
  const { choice: heldChoice, error: choiceError } = useProjectDawChoiceState();
  const dawChoice = choiceError && heldChoice && heldChoice.daw === control.capabilities?.daw ? undefined : heldChoice;
  // The one projection of the project's tool (the header chip's too): it names the setup chip while no choice has been read.
  const { tool: projectTool, facts: toolFacts } = useCurrentProjectTool();
  const modelState = useListeningModelState(session.engine, session.model, session.modelInstall.job?.phase);
  useStaleToasts(overlay, { ready: !!capabilities && !control.disabled, reason: control.reason, recording: control.recording });
  // Every press of Record that cannot start a take ends in front of the narrator: the dialog of the notice that fixes it (the chapter's track,
  // Record switched off, the DAW not connected, another project open), or a message with Check again for the rest. `asked` counts the presses
  // the notices answer, so each one reopens its dialog.
  const [recordAsks, setRecordAsks] = useState(0);
  // The top bar's place for the chip of a setup notice.
  const [noticeSlot, setNoticeSlot] = useState<HTMLElement | null>(null);
  const recordName = pickerChapters.find((item) => item.id === pickerValue)?.name ?? title;
  const linkProblem =
    !control.recording && (control.gate?.cause === 'no_track' || control.gate?.cause === 'several_tracks' || control.gate?.cause === 'track_missing');
  const setupPlan = capabilities && control.factsLoaded && !control.recording ? recordSetupFor(capabilities, control.facts) : null;
  // What the top-bar chip says besides the DAW's own state: the Booth's gate first (the same finding its notices and footer word), then what
  // the DAW answered for the chapter. A state in which Record still works (another track armed) is not shown.
  const setupProblem: SetupProblem | undefined = control.recording
    ? undefined
    : control.gate?.cause === 'no_track'
      ? 'no_track'
      : control.gate?.cause === 'several_tracks'
        ? 'several_tracks'
        : control.gate?.cause === 'track_missing'
          ? 'track_missing'
          : control.gate?.cause === 'recording_elsewhere' || control.dawStatus === 'recording_elsewhere'
            ? 'recording_elsewhere'
            : control.dawStatus === 'unavailable'
              ? 'not_connected'
              : control.dawStatus === 'not_armed'
                ? 'not_armed'
                : undefined;
  const noticeShown = (linkProblem && !!capabilities) || !!setupPlan;
  parts.current.recordBlocked = (block, byEnter) => {
    const noticeUp =
      ((block.cause === 'no_track' || block.cause === 'several_tracks' || block.cause === 'track_missing') && linkProblem) ||
      ((block.cause === 'capability' || block.cause === 'wrong_project') && !!setupPlan);
    // Enter opens no picker (#4339): it says why, in the dialog's own words, and offers the fix on a button the narrator has to press.
    if (noticeUp && !byEnter) return setRecordAsks((n) => n + 1);
    const link = noticeUp && linkProblem;
    overlay.dismissTopic(PRESS_NOTE_TOPIC);
    overlay.dismissTopic(whyToasts.topic);
    // The same sentence the dialog says for this kind of broken link.
    const waits = block.cause === 'several_tracks' ? dest.recordWaitsSeveral : block.cause === 'track_missing' ? dest.recordWaitsMissing : dest.recordWaits;
    overlay.toast(link && !control.unchecked ? waits(dialogChapterName(recordName)) : block.reason, {
      tone: 'error',
      topic: PRESS_TOPIC,
      action: noticeUp ? { label: 'Show details', onAction: () => setRecordAsks((n) => n + 1) } : { label: 'Check again', onAction: checkWhyAgain },
    });
  };
  // The message about the link is for before the take: once one starts it would only cover the text.
  useEffect(() => {
    if (control.recording) overlay.dismissTopic(LINKED_TOPIC);
  }, [overlay, control.recording]);
  // The chapter's track appears while the Booth is on it (made or linked here, or by the Engine panel or Chapter links): the entry arm found nothing to arm,
  // so the new voice is armed and monitored now (#3670), with the switch on, and never for another chapter: only this chapter's own link counts. "Unlinked" is
  // remembered until the DAW answers with a track for the chapter, so a failed read, a DAW that went away or one recording by itself neither counts as the
  // track appearing nor forgets that it was missing; a take of this app holds the arm until it stops.
  const unlinkedNow = control.gate?.cause === 'no_track' || control.gate?.cause === 'several_tracks' || control.gate?.cause === 'track_missing';
  const hasTrackNow =
    !unlinkedNow &&
    (control.dawStatus === 'ready' || control.dawStatus === 'not_armed' || control.dawStatus === 'other_armed' || control.dawStatus === 'several_armed');
  const sawUnlinked = useRef({ chapterId, unlinked: false });
  useEffect(() => {
    if (sawUnlinked.current.chapterId !== chapterId) sawUnlinked.current = { chapterId, unlinked: false };
    if (unlinkedNow) sawUnlinked.current.unlinked = true;
    else if (hasTrackNow && sawUnlinked.current.unlinked && !control.recording) {
      sawUnlinked.current.unlinked = false;
      armNow();
    }
  }, [chapterId, unlinkedNow, hasTrackNow, control.recording, armNow]);
  const linked = (created?: Created) => {
    control.refresh();
    // The folder the DAW just made, or the voices of a folder the narrator linked, are not in the saved project yet: read them again.
    voices.reload();
    overlay.toast(
      created ? createdSentence(created, page.dawName) : dest.linkedToast(recordName),
      // The save the narrator owes REAPER is worth more than the usual five seconds.
      { durationMs: 12_000, topic: LINKED_TOPIC },
    );
  };
  // The tracks the chapter's characters lack (#4228): a folder to make them in (linked, empty or all off) gets one track per character, one after another;
  // any other link state opens the link dialog to link or create the folder first, whatever the link state and whether or not the dialog opened itself before.
  const [linkOpen, setLinkOpen] = useState(false);
  const cancelLink = useRef<() => void>(() => undefined);
  useEffect(() => () => cancelLink.current(), []);
  const [creating, setCreating] = useState(false);
  const createTracks = useCallback(async () => {
    if (voices.voices.length === 0 && !hasVoiceFolder(voices.linkKind)) {
      // The prompt that was pressed is still closing and gives focus back to its button when it is done: the dialog opens after, so focus stays in it.
      cancelLink.current();
      cancelLink.current = afterPrompt(() => setLinkOpen(true), LINK_AFTER_POPUP_MS);
      return;
    }
    const people = withoutTrack(cast.inChapter);
    setCreating(true);
    try {
      if (await voices.createMissing(people)) {
        const made = madeTracks(
          people.map((each) => each.name),
          !voices.voices.some((voice) => voice.narrator),
        );
        if (made) overlay.toast(`Added ${made}.`);
      }
    } finally {
      setCreating(false);
      // The prompt this was pressed on is gone once a voice is listed: the page takes the focus, not the voice control that replaces it (#4339).
      // Only if nothing has it: the tracks can take seconds, and the narrator may have moved on.
      requestAnimationFrame(() => void handFocusToPage());
    }
  }, [voices, cast.inChapter, overlay]);
  // The host's sentence for an unlinked chapter points at the audio engine panel; the chip and its dialog are that fix now.
  // Record's reason is about Record: while the main button reads Cold read (no take runs) the footer does not blame Record for it.
  const recordWhy =
    linkProblem && !control.unchecked
      ? control.gate?.cause === 'track_missing'
        ? dest.footerMissing(recordName)
        : dest.footerNoLink(recordName)
      : control.reason;
  const footerWhy = coldMode ? '' : recordWhy;
  // While a notice is up its chip names the problem and its dialog says the rest, and a press's own sentence is said by its message (#3322).
  const quietWhy = noticeShown || control.told;
  // Why Record is off is also a message with Check again when it arises: below 1024 px the footer draws no sentence, and the message goes after a while.
  const whyNow = useRef({ control, why: footerWhy, noticed: noticeShown });
  whyNow.current = { control, why: footerWhy, noticed: noticeShown };
  const whyToasts = useOwnToasts();
  const [checking, setChecking] = useState(false);
  const sayWhy = useCallback(
    (answer?: string, pending = false) => {
      const { control: now, why } = whyNow.current;
      if (!why && !answer) return overlay.dismissTopic(whyToasts.topic);
      // Written at each say: the "can't tell" sentence carries how long ago the DAW was heard.
      const text = now.readFailed ? cantTell(now.capabilities?.daw, now.checkedAt, Date.now()) : why;
      overlay.toast(answer ?? shortened(text, TOAST_ERROR_MAX_CHARS), {
        tone: 'error',
        topic: whyToasts.topic,
        // Nothing to press while the check is out: a press would do nothing.
        action: pending ? undefined : { label: 'Check again', onAction: () => checkRef.current() },
      });
    },
    [overlay, whyToasts],
  );
  // A check that finds the same thing still answers: "Checking…" at once, then when it was checked (the whole reason would not fit beside it in two
  // lines). A reason with an age, or a new one, is said instead: it is its own answer.
  const checkRef = useRef(() => {});
  const checkOut = useRef(false);
  const checks = useRef(0);
  checkRef.current = () => {
    if (checkOut.current) return;
    checkOut.current = true;
    setChecking(true);
    const before = whyNow.current.why;
    sayWhy('Checking…', true);
    void whyNow.current.control.checkAnswered().then((outcome) => {
      checkOut.current = false;
      setChecking(false);
      const { control: now, why, noticed } = whyNow.current;
      // A check that ends in a notice, or in a take, leaves it to them: a message here would say it twice, and outlive it.
      if (now.recording || noticed) return overlay.dismissTopic(whyToasts.topic);
      if (outcome === 'late') return sayWhy(`${recorderNameCapital(now.capabilities?.daw)} has not answered yet.`);
      // A DAW that could not be heard at all has its own sentence, with its age.
      if (now.readFailed) return sayWhy();
      if (outcome === 'failed') return sayWhy('Not everything could be read.');
      sayWhy(why === before ? `${checkedText(Date.now(), ++checks.current)}. Nothing has changed.` : undefined);
    });
  };
  const checkWhyAgain = () => checkRef.current();
  const saidWhy = control.recording || quietWhy ? '' : footerWhy.replace(/\d+ s ago/, '');
  useEffect(() => {
    // While a check is out the message says so, whatever the reads answered so far: the answer says what came of them.
    if (checkOut.current) return;
    if (saidWhy) sayWhy();
    else overlay.dismissTopic(whyToasts.topic);
    // A take's start runs this too: after a refused press there is no sentence to go, only a check's answer.
  }, [saidWhy, control.recording, sayWhy, overlay, whyToasts]);
  const roomTone = useRoomTone(measurements, session.device);
  // The app's own recorder is what records (the project chose it, or no DAW is linked): the microphone is chosen here, not in a DAW.
  const standalone = capabilities?.daw === 'none' || recordsInApp(capabilities?.daw);
  // Every listener (the text following the voice, a cold read, the meter, room tone) uses the one microphone this resolves: the
  // linked DAW's own input unless the narrator chose a different one.
  const listening = useListeningMic({
    dawRecords: !!capabilities && !standalone,
    appRecords: !!capabilities && standalone,
    chapterId,
    chosen: session.chosenDevice,
    source: session.inputSource,
    settingsLoaded: session.settingsLoaded,
    devices: session.devices,
    devicesLoading: session.devicesLoading,
    listenOn: session.listenOn,
  });
  listeningReady.current = listening.ready;
  useEffect(() => {
    if (!textFailed && !(textReady && listening.ready)) return;
    overlay.dismissTopic(TEXT_WAIT_TOPIC);
    const waiting = textWaiters.current.splice(0);
    if (waiting.length === 0) return;
    if (textFailed) sayTextNotRead();
    // A turn later, so the chapter has opened at its place before the take reads where it is.
    // Not cancelled by a cleanup: the waiters are already taken, and a dropped press is refused by its own number.
    setTimeout(() => waiting.forEach((resolve) => resolve(textReady)), 0);
  }, [textReady, textFailed, listening.ready]); // eslint-disable-line react-hooks/exhaustive-deps
  micProblem.current =
    !capabilities || !standalone
      ? null
      : listening.device.trim() === ''
        ? listening.micNames.length === 0
          ? 'No microphone found. Plug one in, then press Record again.'
          : 'Choose the microphone in Record options, then press Record.'
        : listening.origin === 'chosen' && !listening.micNames.includes(listening.device)
          ? `${isolatedIfRtl(listening.device)} was not found. Choose another microphone in Record options, then press Record.`
          : null;

  // A text that could not be read says so in its own place; this is about listening.
  const listenWhy = textFailed ? undefined : listeningProblem({ ...session, modelNotInstalled: modelState === 'missing', recording: control.recording });

  return (
    <CommandScope kind="booth">
      {/* The shell gives the Booth the whole window and none of its chrome, its context menu included: the page hosts its own. */}
      <ContextMenuHost className="size-full" focusPageOnClose>
        <div ref={page.root} className="flex size-full flex-col bg-[var(--bg)] text-[var(--text)]">
          <div role="status" aria-label="Take status" className="sr-only">
            {page.takeNote}
          </div>
          {/* The top bar keeps the drawer open: its toggle opens and closes it, and nothing else on it is the text. */}
          <div data-booth-side-keep="">
            <BoothTop
              checkSlot={checkSlot}
              noticeSlot={setNoticeSlot}
              project={projectName}
              chapter={
                // The chapter cannot change during a take: the stepper is off while one runs and its tips say so. The Booth binds no key to it.
                <fieldset className={`m-0 min-w-0 border-0 p-0 ${side.drawer ? MEDIUM_PICKER : ''}`}>
                  <legend className="sr-only">Chapter</legend>
                  <ChapterStepper
                    chapters={pickerChapters}
                    value={pickerValue}
                    disabled={control.recording ? whileRecording : control.starting ? NOT_WHILE_STARTING : undefined}
                    onChange={(id) => changeChapter({ chapter: id })}
                    onStep={step}
                  />
                </fieldset>
              }
              progress={textReady ? progress : []}
              pickups={pickups.active ? pickupsLabel(pickups.lines) : null}
              resume={
                source.kind === 'credits' ? (
                  <CreditsWarning
                    tokens={source.preview.unresolved}
                    onFix={() => void page.goTo(`${BOOTH_LINKS.settings}#${creditsFixAnchor(source.preview.unresolved)}`)}
                  />
                ) : (
                  <>{recordedLabel ? <RecordedThroughChip label={recordedLabel} /> : null}</>
                )
              }
              setup={
                capabilities ? (
                  <SetupChip
                    capabilities={capabilities}
                    standaloneName={dawShortName('none')}
                    project={control.project}
                    choice={dawChoice}
                    tool={projectTool}
                    toolFacts={toolFacts}
                    otherProject={setupPlan?.kind === 'other-project'}
                    problem={setupProblem}
                    unchecked={control.unchecked}
                    notFollowed={control.notFollowed}
                  />
                ) : undefined
              }
              // REC shows whenever the DAW records, message or no message (#4355): a take the Booth holds, one it is still starting, one it does not follow.
              recording={control.recording || control.dawRecords}
              stopping={stoppingCalledOff || (control.recording && control.stopPending)}
              paused={page.paused}
              startedIn={startedInDaw ? recorderName(control.capabilities?.daw) : undefined}
              coldRead={page.coldRead.on}
              readAgain={
                readAgain ? (
                  <IconButton
                    ref={keepFocusOnRemoval}
                    action="retry"
                    label="Read again what could not be read"
                    pending={missing.length > 0 && missing.every((read) => read.busy)}
                    disabledReason={control.recording ? whileRecording : inTake ? NOT_WHILE_STARTING : ''}
                    onClick={readMissing}
                  />
                ) : undefined
              }
              panelOpen={side.open}
              onTogglePanel={side.toggle}
              panelId="booth-side"
              text={{
                keymap,
                font: page.text.font,
                size: page.text.size,
                width: page.text.width,
                onFont: page.text.setFont,
                onSize: page.text.setSize,
                onWidth: page.text.setWidth,
              }}
            />
          </div>
          <BoothSamplesProvider value={samples}>
            <div className="relative flex min-h-0 flex-1">
              <div className="grid min-w-0 flex-1 grid-rows-[minmax(0,1fr)]">
                {textFailed ? (
                  <BoothGutter>
                    <LoadErrorPanel
                      title="The chapter’s text could not be read"
                      message={session.textError ?? ''}
                      retry={() => void textAgain.press()}
                      busy={textAgain.busy}
                    />
                  </BoothGutter>
                ) : !textReady ? (
                  <LoadingRegion label="Loading the chapter’s text" status="Reading the chapter’s text…" className="flex flex-col gap-6 p-[var(--page-gutter)]">
                    <Skeleton className="h-9 w-full" />
                    <Skeleton className="h-9 w-11/12" />
                    <Skeleton className="h-9 w-4/5" />
                  </LoadingRegion>
                ) : (
                  <div className="relative min-h-0 min-w-0">
                    <BoothText
                      pressKey={pressKey}
                      quiet={dawRecording || control.starting}
                      paragraphs={paragraphs}
                      position={page.position}
                      ghost={page.ghost}
                      browse={page.browse}
                      onBrowse={page.setBrowse}
                      onSeek={(paragraphId, word) => {
                        page.seek(paragraphId, word);
                        // A Story Bible name or a marked word shows its reference in the side panel; any other word clears it.
                        const name = entityAtWord(paragraphs, decorated.decorations, paragraphId, word);
                        const entryId = name ? entities.find((item) => item.canonical_name === name)?.id : undefined;
                        const noteIds = marksAtWord(paragraphs, marks, paragraphId, word).map((mark) => mark.id);
                        if (entryId || noteIds.length) referenced.show({ entryId, noteIds });
                        else referenced.clear();
                      }}
                      onNote={(noteId) => referenced.show({ noteIds: [noteId] })}
                      onBackground={referenced.clear}
                      speakers={[...cast.inChapter, ...cast.elsewhere].map((character) => character.name)}
                      speakerColour={colourOf}
                      onSetSpeaker={setSpeaker}
                      decorations={textDecorations}
                      notes={decorated.notes}
                      pickupLines={pickups.bars}
                      size={page.text.size}
                      font={page.text.fontFamily}
                      width={page.text.column}
                      viewRef={page.view}
                      pageStarts={pageStarts}
                      margin={
                        chapter ? (
                          <>
                            <PageBreaks breaks={breaks} />
                            {bookmarks.bookmarks ? (
                              <EditorKeysContext.Provider value={editorKeys}>
                                <BookmarkRibbons
                                  chapterId={chapter.id}
                                  bookmarks={bookmarks.bookmarks}
                                  paragraphs={paragraphs}
                                  units={units}
                                  flashId={bookmarks.flashId}
                                  onUpdate={bookmarks.update}
                                  onRemove={bookmarks.remove}
                                />
                              </EditorKeysContext.Provider>
                            ) : null}
                          </>
                        ) : undefined
                      }
                    />
                    {/* Over the text, outside it: only while the keys are asked for, and never in a take or a cold read. */}
                    <PageGuide id="guide.booth" ready={!(reading || inTake || panelOver)} keymap={keymap} />
                    <KeysLayer
                      page={page.root}
                      places={BOOTH_KEY_PLACES}
                      shown={keys.shown}
                      onClose={keys.close}
                      hints={keyHints}
                      top={{ label: BACK_TO_TOP, gestures: keymap['booth.top'] ?? [], onPress: page.backToTop }}
                      onShowAll={() => commands.run('help.shortcuts')}
                    />
                  </div>
                )}
                <NoticeSlot.Provider value={noticeSlot}>
                  {linkProblem && capabilities ? (
                    <ChapterLinkNotice
                      key={recordId}
                      chapterId={recordId}
                      chapterName={recordName}
                      dawName={page.dawName}
                      state={control.gate?.cause === 'several_tracks' ? 'several' : control.gate?.cause === 'track_missing' ? 'missing' : 'unlinked'}
                      unchecked={control.unchecked}
                      create={capabilities.capabilities.track_create}
                      asked={recordAsks}
                      onLinked={linked}
                      onCheckAgain={control.checkAgain}
                    />
                  ) : null}
                  {capabilities && control.factsLoaded && !control.recording ? (
                    <RecordSetup
                      asked={recordAsks}
                      capabilities={capabilities}
                      facts={control.facts}
                      factsFailed={control.factsFailed}
                      checkedAt={control.checkedAt}
                      readFailed={control.readFailed}
                      onCheckAgain={control.checkAgain}
                      say={(sentence, tone, topic) => overlay.toast(sentence, { ...(tone ? { tone } : {}), ...(topic ? { topic } : {}) })}
                      onSettings={() => void page.goTo(`${BOOTH_LINKS.settings}#daw`)}
                      onChanged={control.refresh}
                    />
                  ) : null}
                </NoticeSlot.Provider>
              </div>
              {/* The panel's sections are h3s; this keeps the outline h1, h2, h3. */}
              <h2 className="sr-only">Side panel</h2>
              <PickupSessionProvider value={pickups.active ? { session: pickups, chapterLabel } : null}>
                <BoothSidePanel
                  open={side.open}
                  drawer={side.drawer}
                  onOpenChange={side.setOpen}
                  data={{
                    chapterId: recordId,
                    reference,
                    voices: sideVoices,
                    namesNotRead,
                    castNotRead,
                    comingUp: comingUpWords(units, at.cur, entities),
                    numbers: page.numbers,
                    flags: page.flags,
                    onOpenEntry: (id) => void page.goTo(`${BOOTH_LINKS.storyBible}#${encodeURIComponent(id)}`),
                    voiceKeys,
                  }}
                />
              </PickupSessionProvider>
            </div>
          </BoothSamplesProvider>
          <SamplePlayerAnnouncement text={samples.announcement} />
          <BoothFooter
            record={
              <RecordControl
                control={{ ...control, reason: footerWhy, toggle: page.pressMain, pending: page.startPending || voices.takeQueued }}
                cold={{ mode: page.coldRead.mode, on: page.coldRead.on, starting: page.coldRead.out }}
                keyShortcuts={ariaKeyShortcuts(keymap['reading.toggle'] ?? [])}
                takeKeys={takeKeyChords(keymap)}
                placeSaid={!control.recording && !!page.recordPlace}
              />
            }
            seconds={page.seconds}
            recording={control.recording}
            why={footerWhy || undefined}
            place={!control.recording && page.recordPlace ? recordPlaceWords(page.recordPlace, voices.voices.length > 0) : undefined}
            quietWhy={quietWhy}
            onCheckAgain={checkWhyAgain}
            checking={checking}
            // A text that could not be read says so in its own place; the footer's line is about listening.
            listenWhy={listenWhy}
            listenFailed={
              !!listenWhy &&
              !session.recordAsked &&
              (!!session.error || session.host.phase === 'error' || (!!session.modelMissing && !session.prompt && control.recording))
            }
            mic={{
              engine: standalone ? 'builtin' : 'daw',
              // The built-in recorder's own meter: only when it is what records, not for a project with no recorder at all.
              recorderMeter: recordsInApp(capabilities?.daw),
              dawName: page.dawName,
              reachable: capabilities?.reachable ?? true,
              offReason: capabilities?.capabilities.record?.message,
              device: session.device,
              onDevice: session.changeDevice,
              micNote: standalone && listening.origin === 'last' ? 'The microphone this project last recorded with, until you choose one.' : undefined,
              listen: standalone
                ? undefined
                : {
                    devices: session.devices,
                    mic: { ...listening, outputDevice: listening.answer?.outputDevice },
                    onPick: session.changeDevice,
                    onChooseOverDaw: session.chooseOverDaw,
                    onFollowDaw: session.followDaw,
                  },
              levels: capabilities
                ? {
                    monitor: capabilities.capabilities.monitor_level,
                    input: capabilities.capabilities.input_level,
                    preroll: capabilities.capabilities.punch_preroll,
                    meters: capabilities.capabilities.daw_meters,
                  }
                : undefined,
            }}
            roomTone={roomTone.label}
            roomToneOk={roomTone.ok}
            roomToneHint={roomTone.hint}
            keymap={keymap}
            keys={
              // In a take it keeps its room, unseen and out of reach, so Record does not move in a narrow window.
              <span
                ref={keysSlot}
                // In a short window it gives its row to the page, as the key strip did (`shortWindow.ts`): Alt and its key still work.
                className={`${reading || inTake ? 'invisible ' : ''}inline-flex ${GIVES_WAY_IN_A_SHORT_WINDOW}`}
              >
                <KeysButton
                  shown={keys.shown}
                  onToggle={keys.toggle}
                  ariaKeys={ariaKeyShortcuts(keymap['keys.toggle'] ?? [])}
                  disabledReason={panelOver ? 'Close the side panel first.' : ''}
                />
              </span>
            }
            coldRead={coldRead}
            voice={
              <VoiceControl
                voices={voices.voices}
                current={voices.current}
                choosing={voices.choosing}
                arm={voices.arm}
                onChoose={voices.choose}
                open={voiceListOpen}
                openedByKey={() => voiceListByKey.current}
                onOpenChange={(next) => {
                  // A cold read needs no voice: the list would only refuse every pick, so the click says so, as Num . does.
                  if (next && coldMode) return voiceToast(coldReadNoVoice(voices.voices.length > 0));
                  if (next) voices.reload();
                  if (next) voiceListByKey.current = false;
                  setVoiceListOpen(next);
                }}
                cast={cast}
                onAddLane={
                  control.recording ? undefined : (name) => askWho({ kind: 'key', key: voices.voices.filter((voice) => !voice.narrator).length + 1, name })
                }
                // A character with no track: while stopped, who records it; during a take the Narrator voice does at once (decision 5).
                onPickCharacter={(character) => (control.recording ? voices.standInFor(character) : askWho({ kind: 'character', character }))}
                standIn={voices.standIn}
                recording={control.recording}
                onAddFor={(character) => askWho({ kind: 'character', character, choice: 'new' })}
                onUseFor={(character) => askWho({ kind: 'character', character, choice: 'existing' })}
                folders={voices.folders}
                linkKind={voices.linkKind}
                unread={voiceUnread}
                unchecked={voices.unchecked}
                creating={creating}
                onCreateTracks={control.recording || coldMode ? undefined : () => void createTracks()}
              />
            }
          />
          {linkOpen && capabilities && recordId ? (
            <ChapterLinkDialog
              chapterId={recordId}
              chapterName={recordName}
              missing={voices.linkKind === 'unknown'}
              sentence={dest.noVoiceKeys(voices.linkKind, voices.unchecked)}
              dawName={page.dawName}
              create={capabilities.capabilities.track_create}
              onLinked={(_, created) => {
                setLinkOpen(false);
                linked(created);
              }}
              onCheckedAgain={control.checkAgain}
              returnFocus={() => (voiceListByKey.current ? null : document.getElementById(VOICE_CONTROL_ID))}
              onClose={() => setLinkOpen(false)}
            />
          ) : null}
          {whoAsk && voices.voices.length > 0 ? (
            <WhoIsInDialog
              ask={whoAsk}
              voices={voices.voices}
              narratorOff={voices.narratorOff}
              cast={cast}
              onAdd={voices.add}
              onUse={voices.use}
              onNarrator={(narrator) => {
                voices.choose(narrator);
                setWhoAsk(null);
              }}
              onClose={() => setWhoAsk(null)}
            />
          ) : null}
        </div>
        <ListeningModelPrompt session={session} />
      </ContextMenuHost>
    </CommandScope>
  );
}

/** What the Booth says when the DAW would not arm a voice on entry, or would not put the monitoring back on leaving: the DAW's own sentence, one toast per topic. */
function sayDawArming(overlay: ReturnType<typeof useOverlay>, sentence: string) {
  overlay.toast(sentence, { tone: 'error', topic: 'daw-arming' });
}
