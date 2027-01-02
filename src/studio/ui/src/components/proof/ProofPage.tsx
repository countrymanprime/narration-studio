import { clickGivesThePageTheKeyboard } from '../../hooks/useGiveBackUnclickedPress';
import type { PressedTrim } from './inspector/TrimGap';
import { askFocus, focusIsLost, onNothing, type AskedFocus } from '../../hooks/focusIsLost';
import { lastPressWasPointer } from '../primitives/inputModality';
import { pagePlace } from '../primitives/focusReturn';
import { LAST_NOTE_SENTENCE, movedToSentence, NO_NOTES_SENTENCE } from './notes/noteSaid';
import { useSayOnKeyUp } from './notes/useSayOnKeyUp';
import { HEAR_LABEL, STOP_HEARING_LABEL } from './inspector/HearIt';
import type { InspectorMove } from './inspector/Inspector';
import { focusWhatCameIn } from '../layout/focusWhatCameIn';
import { IconButton } from '../primitives/IconButton';
import { useReadsMessage, useToldRead } from '../storybible/useToldRead';
import { tracksUnreadable } from '../chapterTracks/chapterLink';
import { useChapterTrackState } from '../chapterTracks/ChapterTrackState';
import { headingName } from '../../chapterHeading';
import { chapterRecordedDetail } from '../../recordedThrough';
import { loadSharedChapter, saveSharedChapter } from '../../sharedChapter';
import { useQuietWindow } from '../../quietWindow';
import { useLayoutClass } from '../../hooks/useLayoutClass';
import { useGuardedAction } from '../../studio/drafts/unsavedDrafts';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { usePageAreaHeight } from '../../hooks/usePageAreaHeight';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigationType, useSearchParams } from 'react-router-dom';
import { reviewFinding } from '../../studio/commands/reviewFinding';
import { shownFindingNoteType, type Finding, type FindingNoteType, type FindingsSummary } from '../../api/contracts/findings';
import type { PickupItem } from '../../api/contracts/pickups';
import { describeApiError } from '../../api/errorMessage';
import { ariaKeyShortcuts, FOOTER_SPECS, footerHints } from '../../input/hints';
import { CommandScope } from '../../input/router';
import { useUserKeymap } from '../../input/useUserKeymap';
import { useOverlay } from '../../overlay/OverlayProvider';
import { usePort } from '../../ports/usePort';
import { useJournal } from '../../studio/StudioProvider';
import type { TranscriptState } from '../../types';
import type { Notify } from '../primitives/Toast';
import { ALL_CHAPTERS, ChapterStepper } from '../primitives/ChapterStepper';
import { KeysButton } from '../keys/KeysButton';
import { KeysLayer } from '../keys/KeysLayer';
import { useKeysShown, useKeysUnderAlt } from '../../input/useKeysShown';
import { useCommand } from '../../input/useCommand';
import { useCommandRegistry } from '../../input/router';
import { CheckRecordingsButton, useCheckRecordingsGate } from '../recordingcheck/CheckRecordingsButton';
import { openCheckRecordings } from '../recordingcheck/openCheckRecordings';
import { isCreditsChapter, isNarrationChapter, lastReadOrFirstTextChapter } from '../../chapterKinds';
import { LoadError } from '../layout/LoadError';
import { ProofSkeleton } from './frame/ProofSkeleton';
import { NeedManuscript } from '../layout/NeedManuscript';
import { CheckCard } from './checkcard/CheckCard';
import { ChapterCompare } from './ChapterCompare';
import { SectionLabel } from '../primitives/SectionLabel';
import { ChapterStrip, type StripChapter } from './frame/ChapterStrip';
import type { Band, Pin } from './frame/pins';
import { ProofHeader } from './frame/ProofHeader';
import { WaveformWindow } from './frame/WaveformWindow';
import { FIRST_WINDOW, followSecond, type TimeWindow } from './frame/windowMath';
import { useKeepFocusInside } from '../../hooks/useKeepFocusInside';
import { isolatedIfRtl, shortened } from '../../visibleText';
import { Inspector } from './inspector/Inspector';
import { decisionLabel, fixKindOf } from './resolution';
import { TypeSelect } from './inspector/TypeSelect';
import { NotesPanel } from './notes/NotesPanel';
import { kindColour } from '../../kinds/kindMap';
import { inBookOrder, NOTE_KIND, noteRow, queryFor, type NoteSort } from './notes/noteRows';
import { openPickupsBeyondNotes, proofProgress } from './proof.selectors';
import { ProoferSheet } from './ProoferSheet';
import { SAME_WORDS_TITLE, openSameWords } from '../sameWords/openSameWords';
import { appHasMoved } from '../../hooks/useAppHistory';
import { chosenAll, chooseAll, recordShownAll, showedAll, recallSelection, rememberSelection, showUndone, onUndone } from './proofMemory';
import { SurroundingText } from './around/SurroundingText';
import { useParagraphsAround } from './around/useParagraphsAround';
import { SpotTakes } from './spot/SpotTakes';
import { TakeLanes, takeLanesHeight } from './spot/TakeLanes';
import { TakesBadge } from './spot/TakesBadge';
import { useSpotTakes } from './spot/useSpotTakes';
import { useChapterTimeline } from './useChapterTimeline';
import { inspectorButton, useProofKeys, press } from './useProofKeys';
import { DecisionButtons } from './inspector/DecisionButtons';
import { NOTES_UNREAD, READING_NOTES } from './notes/readingWords';
import { useProofPageCommands } from './useProofPageCommands';
import { useNoteContextMenu } from './useNoteContextMenu';
import { hasRecording } from './checkcard/cardSelectors';
import { announcePickupListChanged } from '../pickups/pickupListChanged';
import { DawConnectionChip } from '../connection/DawConnectionChip';
import { DawToolsButton } from '../engine/DawToolsButton';
import { useOnChapterListChange } from '../../studio/useChapters';
import { unchanged } from '../../studio/unchanged';
import { useReadChaptersWithLines } from '../../studio/useParagraphIds';
import type { ChapterWithLines } from '../../api/contracts/manuscript';
import { PageGuide } from '../../tips/PageGuide';

/** After a Retry that worked the keyboard is on the title row's tools as a group, where a second Enter presses nothing. */
const focusHead = focusWhatCameIn({ within: '[data-after-retry]' });

/** A pin's ink is its note type's kind colour (kinds/kindMap.ts); a take comparison has no hue, so it is muted. */
const pinColour = (type: FindingNoteType): string => {
  const kind = NOTE_KIND[type];
  return kind ? `var(${kindColour(kind).line})` : 'var(--text-muted)';
};

const isNarration = (chapter: ChapterWithLines) => isCreditsChapter(chapter) || isNarrationChapter(chapter);
const chapterOf = (finding: Finding) => finding.manuscript?.chapter_id ?? '';
/** How much of a note's words a message takes, so that the decision always shows after them. */
const NAME_SHOWN = 40;

/** What a message calls a note: its time, or for a note without one the words it marks, else its type. */
const noteName = (finding: Finding): string => {
  const row = noteRow(finding);
  return row.seconds === null ? shortened(row.marked || row.type, NAME_SHOWN) : row.time;
};

/** The row of the selected note in the list. */
const SELECTED_ROW = 'section[aria-label="Notes"] tr[aria-current="true"]';
/** Long enough for the list to have dropped a decided note. */
const SAID_AFTER_MS = 100;
const onARow = () => !!document.activeElement?.closest('section[aria-label="Notes"] tr');
const OTHER_ROW = 'section[aria-label="Notes"] tr[data-row]:not([aria-current])';

/** A note as the page holds it: its review copied, so Undo knows the decision before, whatever the client does with the object it returned. */
const held = (finding: Finding): Finding => ({ ...finding, review: { ...finding.review } });

/** Where the keyboard was when a step or an Escape left a view, which says where it goes in the next one (#4947). */
type Place = 'page' | 'row' | 'control';
const placeOf = (at: Element | null): Place =>
  !at || at === document.body || at.tagName === 'MAIN'
    ? 'page'
    : // The list's scroll area holds a row's place while a chapter's notes are read (#4822).
      at.matches('[data-notes-scroll]') || at.closest('section[aria-label="Notes"] tr[data-row]')
      ? 'row'
      : 'control';

/** Long enough for a closed question to have handed the keyboard back. */
const AFTER_HAND_BACK_MS = 200;

/** Whether the Note panel holds something a change of note would drop or stop: text typed and not saved, or a note being heard. */
function notePanelHeld(): boolean {
  const panel = document.querySelector('aside[aria-label="Note"]');
  if (!panel) return false;
  // Only what the narrator typed: "Who wrote this" comes filled in. The panel's card marks each field as it is typed in.
  const typed = [...panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-typed]')].some((field) => field.value.trim() !== '');
  return typed || panel.querySelector(`button[aria-label^="${STOP_HEARING_LABEL}"]`) !== null;
}

const PROOF_KEY_PLACES = {
  text: '[data-keys-text]',
  current: 'tr[data-row][aria-current="true"]',
  line: 'tr',
  keepClear: '[data-chapter-picker]',
  toWindow: true,
  beside: '[aria-label="Proof tools"] button',
  // The text is the notes' table, which takes no focus (#3850).
  focus: () => document.querySelector<HTMLElement>(SELECTED_ROW) ?? pagePlace(),
};

/**
 * Proof (research mock `pages/Proof.tsx`): the whole book as a strip of chapters and one list of notes, or one chapter with its
 * recording check, its waveform window and its notes; the Inspector for the selected note on the right.
 * The host filters and sorts the notes (`FindingsQuery`); a decision goes through the Inspector's stale-evidence guard and moves on
 * to the next note with an Undo.
 */

export function ProofPage({
  hasManuscript,
  projectFolder,
  goTo,
  goToScript,
  goToBooth,
  goToEditing,
  transcript,
  notify,
  dawFileLinked,
}: {
  hasManuscript: boolean;
  /** Keys the remembered chapter. */
  projectFolder: string;
  goTo: (path: string) => void;
  goToScript: (chapterId: string) => void;
  goToBooth: (chapterId: string) => void;
  /** The takes' "Manage takes in Editing": the Editing page at the note's chapter, its flagged word selected and the passage's takes open. */
  goToEditing: (chapterId: string, findingId?: string, passageId?: string) => void;
  /** The app-wide Transcript Compare state, for the Compare panel under the check card (#2822). */
  transcript: TranscriptState;
  notify: Notify;
  /** Starting a comparison and exporting its markers need a linked DAW project file. */
  dawFileLinked: boolean;
}) {
  const findingsApi = usePort('findings');
  const pickupsApi = usePort('pickups');
  const manuscriptApi = usePort('manuscript');
  const readChapters = useReadChaptersWithLines();
  const transcriptApi = usePort('transcript');
  const overlay = useOverlay();
  const journal = useJournal();
  const keymap = useUserKeymap();
  const checkGate = useCheckRecordingsGate();
  const [params, setParams] = useSearchParams();
  const [chapters, setChapters] = useState<ChapterWithLines[]>([]);
  // The notes in hand, with the chapter (or All chapters) they were read for: another chapter's are never listed, selected or decided (#4821, #4822).
  const [inHand, setInHand] = useState<{ scope: string; findings: Finding[] }>({ scope: '', findings: [] });
  const [summary, setSummary] = useState<FindingsSummary>();
  const [sort, setSort] = useState<NoteSort>('time');
  const [reload, setReload] = useState(0);
  // The chapter whose Compare panel is open under the check card: another chapter opens with it closed.
  const [compareFor, setCompareFor] = useState<string | null>(null);
  // Which of the page's two reads have answered once: until both have, the page shows its skeleton, or their failure in its place.
  const [firstRead, setFirstRead] = useState({ chapters: false, notes: false });
  // The pickups list, for the open pickups no note stands for: while one is open the head never reads 100.
  const [pickups, setPickups] = useState<readonly PickupItem[]>();
  const [selectedId, setSelectedId] = useState<string | null>(params.get('finding') ?? recallSelection(projectFolder, params.get('chapter') ?? ALL_CHAPTERS));
  // The page opened on a note it remembered: its row is brought into view once, if the page does not already show it (#4909).
  const cameBack = useRef(!params.has('finding') && selectedId !== null);
  const [current, setCurrent] = useState(() => loadSharedChapter(projectFolder));
  const [win, setWin] = useState<TimeWindow>({ start: 0, len: FIRST_WINDOW });
  // The latest selection, set as it happens: the right-click menu reads it in the same event that selected the row.
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  // Set while a row is pressed (it opens the row's chapter) or selected for the right-click menu (it does not).
  const opening = useRef(false);
  const inspectorPanel = useRef<HTMLDivElement | null>(null);
  // Beside the list the Inspector's card stays in view while the list scrolls, as tall as the page area, and the note scrolls inside it (#4108).
  const [inspectorCard, setInspectorCard] = useState<HTMLDivElement | null>(null);
  const holdInspector = useCallback((card: HTMLDivElement | null) => {
    inspectorPanel.current = card;
    setInspectorCard(card);
  }, []);
  const pageAreaHeight = usePageAreaHeight(inspectorCard);
  const sideBySide = useMediaQuery('(min-width: 1180px)', true);
  // How long after a saved decision a press for another note is ignored.
  const decidedId = useRef('');
  const decisionWindow = useQuietWindow(350);
  // Under 1180 px the Inspector stacks under the queue, a page or more down: a pressed note brings it into view, so the press shows its
  // result (alignment audit XPF-9). A note stepped to with the keys does not move the page.
  const stacked = useLayoutClass().narrow;
  const revealInspector = useRef(false);
  useKeepFocusInside(inspectorPanel);
  // A decision picked in the jump menu, by mouse or Enter, gives the keyboard to the selected note's row (#4892): `menuPick` while the menu presses
  // the button, `byMenu` until the next press that moves.
  const menuPick = useRef(false);
  const byMenu = useRef(false);
  const toRowFromMenu = useRef<() => void>(() => {});
  // What a press left waiting on a timer, which no effect cleans up: stopped with the page, so nothing of it runs after.
  const waiting = useRef(new Set<() => void>());
  useEffect(() => {
    const all = waiting.current;
    return () => all.forEach((stop) => stop());
  }, []);
  // A "Not saved" message is on screen: the next saved decision takes it down (#4892).
  const refusalSaid = useRef(false);
  // A mouse press that moves to another note gives the keyboard to that note's row, so the next Space plays the note rather than pressing the
  // button again (#4858). A press made with the keyboard leaves it where it is. The page does not scroll for it, and no ring is drawn.
  const movedByPointer = useRef(false);
  // Set as a note key moves the selection from inside the list, which then keeps the keyboard.
  const keyMoved = useRef(false);
  // The note the selection is about to move to and which way, said once it has, when the keyboard is not on its row.
  const saying = useRef<{ to: string; way: 'Next' | 'Previous'; byKey?: boolean } | null>(null);
  const { press: noteKeyDown, whenUp: whenKeyUp, drop: dropKeySaying } = useSayOnKeyUp();
  // The note a decision or Reopen was just made on, until it leaves the list: only its leaving can empty the list as that press's doing.
  const acted = useRef<string | null>(null);
  const reopening = useRef<string | null>(null);
  // The same press, for the sentence: kept until the selection moves off the note or the narrator goes on.
  const reopenedFrom = useRef<string | null>(null);
  const unlessMovedOn = useRef<AskedFocus | null>(null);
  /** Notes which way the move to `to` goes, as it is made, so it is said once the selection is there. */
  const saidOnArrival = useCallback((to: string, way: 'Next' | 'Previous', inList = false, byKey = false) => {
    saying.current = { to, way, byKey };
    // The list takes the keyboard with a key pressed in it (`NotesPanel`).
    keyMoved.current = inList;
    return to;
  }, []);
  const toSelectedRow = useCallback(() => {
    // A menu pick is a scripted click, which reads as the keyboard; its row is given once the decision is saved.
    movedByPointer.current = menuPick.current || lastPressWasPointer();
    if (!movedByPointer.current || menuPick.current) return;
    const row = document.querySelector<HTMLElement>(SELECTED_ROW);
    (row ?? pagePlace())?.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
  }, []);
  const selectingForMenu = useRef(false);

  const scope = params.get('chapter') ?? ALL_CHAPTERS;
  const all = scope === ALL_CHAPTERS;
  // With no chapter and no note in the address, Proof opens on the project's last chapter, the one every chapter page shares (#4099), unless the narrator chose All chapters this
  // session and no other page of the project has had a choice make a chapter the last one since (`proofMemory`). Once the chapters are read, a kept chapter the book still has is put in
  // the address (replacing the entry, as the Booth does) and nothing is written; one the book no longer has opens All chapters and is left kept (never erased from a list that may not
  // be this project's). An address that names a chapter is shown and writes nothing: only the narrator's own pick or step does (`choose`).
  const navigationType = useNavigationType();
  const arrivedBy = useRef(navigationType);
  const { key: locationKey, state: drawnState } = useLocation();
  const [restored, setRestored] = useState(false);
  // The chapter the restore is moving to, held until the address shows it so All chapters is never drawn first (the skeleton stays up).
  const [landing, setLanding] = useState<string | null>(null);
  useEffect(() => {
    if (restored || !firstRead.chapters) return;
    setRestored(true);
    // A Back or Forward onto an entry shows it as it was left, All chapters included (and the entry is not rewritten); only the page the app was opened on, and a move the narrator
    // makes (the rail, a link), opens on the kept chapter.
    // Only an entry that drew All chapters here is shown as that: one left before the chapters were read, or written under another project, opens on the kept chapter.
    if (navigationType === 'POP' && appHasMoved() && showedAll(projectFolder, locationKey) && !params.has('chapter') && !params.has('finding')) {
      return; // only a view: a Back writes nothing, so the project's last chapter and All chapters' flag stay as the narrator's own choices left them
    }
    if (params.has('chapter') || params.has('finding') || chosenAll(projectFolder)) return;
    const kept = loadSharedChapter(projectFolder);
    if (!kept) return;
    if (chapters.some((c) => c.id === kept)) {
      const remembered = recallSelection(projectFolder, kept);
      cameBack.current = remembered !== null;
      setSelectedId(remembered);
      setLanding(kept);
      setParams({ chapter: kept }, { replace: true });
    }
    // A kept chapter this list does not have (gone from the book, or one Proof does not show) is left kept and never erased: the list may not be this project's yet, and every page checks the
    // kept chapter against its own list and falls back when it is not there.
  }, [restored, firstRead.chapters, params, chapters, projectFolder, setParams, navigationType, locationKey]);
  const asked = params.get('chapter');
  // The restore has landed, or an address that names another chapter came while it was landing (a link, Back): nothing is held for it any more.
  useEffect(() => {
    if (landing !== null && (scope === landing || (asked !== null && asked !== landing))) setLanding(null);
  }, [landing, scope, asked]);
  // Which entries drew All chapters, so a Back onto one shows All chapters and is not rewritten to the kept chapter. This only decides what Proof opens on: Proof writes nothing from its address.
  const shows = restored && landing === null;
  useEffect(() => {
    if (shows && scope === ALL_CHAPTERS && !params.has('finding')) recordShownAll(projectFolder, locationKey);
  }, [shows, scope, params, projectFolder, locationKey]);
  // The host sorts by a chapter-relative time, so All chapters is put in book order here; the table groups by chapter and J/K must follow it.
  // A chapter opened from All chapters is read again, and until that answer the list in hand is the book's: its notes of this chapter are the list, so a
  // decision made meanwhile steps within the chapter (#4814). A list with none of them is left as it is.
  // Any other list says nothing of what is on screen: there are no notes until the read for it answers.
  const fromBook = !all && inHand.scope === ALL_CHAPTERS;
  const reading = inHand.scope !== scope && !fromBook;
  const findings = useMemo(() => {
    if (reading) return [];
    if (all)
      return inBookOrder(
        inHand.findings,
        chapters.map((c) => c.id),
      );
    return fromBook ? inHand.findings.filter((finding) => chapterOf(finding) === scope) : inHand.findings;
  }, [reading, all, fromBook, inHand, chapters, scope]);
  const readingRef = useRef(reading);
  readingRef.current = reading;
  const chapter = all ? undefined : chapters.find((c) => c.id === scope);
  const fallback = lastReadOrFirstTextChapter(chapters, current);

  // Every read of the page keeps a Retry from a failure until it works (#3850). What was read or failed for another project is dropped.
  const book = `${hasManuscript}:${projectFolder}`;
  // Only the first read takes the list the store holds: a Retry, or a read after a link, never joins one that began before it.
  const chaptersHeld = useRef(true);
  const chaptersRead = useToldRead({
    what: 'The chapters',
    of: book,
    ask: () => {
      const held = chaptersHeld.current;
      chaptersHeld.current = false;
      return readChapters(held ? false : 'afterWrite');
    },
    show: (list) => {
      setFirstRead((now) => (now.chapters ? now : { ...now, chapters: true }));
      setChapters((held) => unchanged(held, list.filter(isNarration)));
    },
  });
  const { read: readTheChapters } = chaptersRead;
  const readHeldChapters = useCallback(() => {
    chaptersHeld.current = true;
    void readTheChapters();
  }, [readTheChapters]);
  useEffect(() => {
    if (hasManuscript) readHeldChapters();
  }, [readChapters, hasManuscript, readHeldChapters]);
  // The list this page read follows the shared one from then on (#4720): a save in the DAW, a link made elsewhere or a finished take changes what a
  // chapter has recorded. Only the list: the chapter shown, the note, the filter and the typed text stay.
  useOnChapterListChange(() => {
    if (firstRead.chapters || chaptersRead.again.unread) readHeldChapters();
  });

  const pickupsRead = useToldRead({ what: 'The pickups', of: book, ask: () => pickupsApi.pickupsList(), show: (list) => setPickups(list.pickups) });
  const { read: readPickups } = pickupsRead;
  useEffect(() => {
    if (hasManuscript) void readPickups();
  }, [pickupsApi, hasManuscript, reload, readPickups]);

  // The notes in scope, in the order the sort asked for, and the book's counts for the head.
  const notesAsked = useRef(0);
  const notesRead = useToldRead({
    what: 'The notes',
    of: `${book}:${scope}`,
    ask: async () => {
      const mine = ++notesAsked.current;
      try {
        return await Promise.all([findingsApi.findingsList(queryFor(sort, all ? undefined : scope)), findingsApi.findingsSummary()]);
      } finally {
        // Asked before a decision, a change of type or another sort: the read asked for after it answers, and this one never does.
        if (mine !== notesAsked.current) await new Promise<never>(() => {});
      }
    },
    show: ([page, counts]) => {
      setFirstRead((now) => (now.notes ? now : { ...now, notes: true }));
      setInHand({ scope, findings: page.findings.map(held) });
      setSummary(counts);
    },
  });
  const { read: readNotes } = notesRead;
  useEffect(() => {
    if (hasManuscript) void readNotes();
  }, [findingsApi, hasManuscript, sort, scope, reload, readNotes]);
  const readNotesAgain = useCallback(() => setReload((n) => n + 1), []);

  // Opening, the page says the failure in its place; so does the notes list while it has none to show. Everything else is said in one message.
  const opened = firstRead.chapters && firstRead.notes;
  const openingFailure = (!firstRead.chapters && chaptersRead.again.failure) || (!firstRead.notes && notesRead.again.failure) || undefined;
  const reads = hasManuscript ? [chaptersRead.again, notesRead.again, pickupsRead.again] : [];
  const saidInPlace = (one: (typeof reads)[number]) => !opened || (one === notesRead.again && reading);
  const readAgain = useReadsMessage(
    reads.filter((one) => !saidInPlace(one)),
    'Proof',
    reads.filter(saidInPlace),
  );
  const headUnread = [chaptersRead.again, pickupsRead.again].filter((one) => one.unread);

  // Where the narrator last went, which is ahead of the page until the page draws it: the address moves first, and a render meanwhile still holds
  // the old one. So this follows the address only once a move to it is drawn (#5159). Proof numbers its own moves, so an older one drawn while a
  // later one is still coming is not followed; a Back, a link or any move that is not Proof's always is.
  const chosenScope = useRef(scope);
  const lastMove = useRef(0);
  useLayoutEffect(() => {
    const move = (drawnState as { proofMove?: number } | null)?.proofMove;
    if (navigationType !== 'POP' && move !== undefined && move < lastMove.current) return;
    chosenScope.current = scope;
  }, [locationKey, scope, drawnState, navigationType]);
  const choose = useCallback(
    (next: string) => {
      // The narrator's own pick or step: the one place Proof makes a chapter the project's last. All chapters is a view, not a chapter, and holds until another page has a choice.
      if (next !== ALL_CHAPTERS) {
        setCurrent(next);
        saveSharedChapter(projectFolder, next);
        chooseAll(projectFolder, false);
      } else chooseAll(projectFolder, true);
      chosenScope.current = next;
      setParams(next === ALL_CHAPTERS ? {} : { chapter: next }, { state: { proofMove: ++lastMove.current } });
    },
    [setParams, projectFolder],
  );
  // From All chapters a step opens the chapter last looked at, as the mock's `stepChapter` does; then it moves along the book.
  // Where the narrator last went, not as last drawn: a step pressed straight after Escape starts from All chapters (#4023).
  // The place a key was pressed from, held for the view it leads to: a question about typed text takes the keyboard before the view changes.
  const pressedFrom = useRef<Place | null>(null);
  const rowOpened = useRef(false);
  const step = useCallback(
    (direction: -1 | 1, place?: Place) => {
      const scope = chosenScope.current;
      if (scope === ALL_CHAPTERS) {
        if (fallback) {
          pressedFrom.current = place ?? null;
          choose(fallback.id);
        }
        return;
      }
      const at = chapters.findIndex((c) => c.id === scope);
      const next = chapters[at + direction];
      if (next) {
        pressedFrom.current = place ?? null;
        choose(next.id);
      }
    },
    [fallback, chapters, choose],
  );

  const select = useCallback(
    (id: string) => {
      selectedRef.current = id;
      setSelectedId(id);
      rememberSelection(projectFolder, scope, id);
    },
    [projectFolder, scope],
  );
  // The first note is selected while none is (the mock opens on one), so the Inspector is never empty while there are notes.
  // A chip or a find can hide the selected note (#4672): the first listed one is then selected, or none when nothing is listed, and clearing the
  // filters goes back, unless a note was chosen or decided meanwhile.
  const [filtered, setFiltered] = useState<readonly string[] | null>(null);
  const moved = useRef<{ from: string; to: string | null } | null>(null);
  const undone = useRef<string | null>(null);
  const hidesAll = filtered !== null && filtered.length === 0;
  // An Undo of another chapter's decision chooses its note before the address reaches that chapter: until then the list in hand is not where
  // that note is, and must not replace it (#4821).
  const leaving = useRef<string | null>(null);
  useEffect(() => {
    if (leaving.current === scope) return;
    leaving.current = null;
    if (findings.length === 0) return;
    const shown = findings.find((f) => f.id === selectedId);
    if (!shown) {
      // A chapter opened again shows the note last chosen there, while it is still listed (#4947). A link or an Undo names its own.
      const last = recallSelection(projectFolder, scope);
      if (!(hidesAll && selectedId === null)) select(findings.find((f) => f.id === last)?.id ?? findings[0].id);
    } else if (shows && (all || chapterOf(shown) === scope)) {
      // The view draws after its address changes, so a key in between is kept under the view being left: the note this view shows is its own.
      rememberSelection(projectFolder, scope, shown.id);
    }
  }, [findings, selectedId, select, hidesAll, scope, shows, all, projectFolder]);
  useEffect(() => {
    moved.current = null;
    setFiltered(null);
  }, [scope]);
  const follow = useCallback(
    (listed: readonly string[] | null) => {
      // While the notes are read the list is empty, which is not a filter hiding the selected note.
      if (readingRef.current) return;
      setFiltered(listed);
      const current = selectedRef.current;
      if (listed === null) {
        const back = moved.current;
        moved.current = null;
        if (back && back.to === current && !notePanelHeld()) select(back.from);
        return;
      }
      // Kept, though hidden: something typed and not saved in the Note panel, a note being heard, and one Undo has just gone back to.
      if ((current !== null && listed.includes(current)) || (current !== null && undone.current === current) || notePanelHeld()) return;
      const to = listed[0] ?? null;
      const from = moved.current && moved.current.to === current ? moved.current.from : current;
      if (from === null) {
        if (to !== null) select(to);
        return;
      }
      moved.current = { from, to };
      if (to !== null) select(to);
      else {
        selectedRef.current = null;
        setSelectedId(null);
      }
    },
    [select],
  );
  const selected = findings.find((f) => f.id === selectedId) ?? null;
  // The rows the notes list shows (a chip, the find box or the "In view" window can hide some): keys and the step after a decision follow them.
  const [shown, setShown] = useState<readonly string[] | null>(null);
  const order = useMemo(() => {
    const all = findings.map((f) => f.id);
    if (shown === null) return all;
    const visible = new Set(shown);
    return all.filter((id) => visible.has(id));
  }, [findings, shown]);
  const orderRef = useRef(order);
  orderRef.current = order;

  // A note written in the Inspector is dropped by another note or chapter, which replaces what the Inspector shows; the narrator's own moves ask first (#3404).
  // The page's own moves (the first note chosen when none is, the step after a decision) are not asked; Undo's return to a note is, since it replaces the Inspector too.
  const guarded = useGuardedAction();
  const guardedRef = useRef(guarded);
  guardedRef.current = guarded;
  const [pressed, setPressed] = useState<string | null>(null);
  // Forgotten on leaving a chapter, by any way: coming back later is a step like any other, and the page stays (#4631).
  const leftScope = useRef(scope);
  useEffect(() => {
    if (leftScope.current !== ALL_CHAPTERS && leftScope.current !== scope) setPressed(null);
    leftScope.current = scope;
  }, [scope]);
  const pickNote = useCallback(
    (id: string) => {
      if (id !== selectedRef.current) guarded(() => select(id));
    },
    [guarded, select],
  );
  const moving = useCallback(
    (move: InspectorMove) => {
      toSelectedRow();
      byMenu.current = menuPick.current;
      if (move.kind === 'step') {
        const to = orderRef.current[orderRef.current.indexOf(selectedRef.current ?? '') + move.delta];
        if (to !== undefined && !movedByPointer.current) saying.current = { to, way: move.delta > 0 ? 'Next' : 'Previous' };
        return;
      }
      acted.current = selectedRef.current;
      // What the list does after the narrator's next press or key is not this decision's doing: a chapter or a filter that empties it says nothing.
      unlessMovedOn.current?.cancel();
      unlessMovedOn.current = askFocus({
        onMovedOn: () => {
          acted.current = null;
          byMenu.current = false;
          reopening.current = null;
          reopenedFrom.current = null;
        },
      });
      reopening.current = move.kind === 'reopen' && !movedByPointer.current ? selectedRef.current : null;
      reopenedFrom.current = reopening.current;
    },
    [toSelectedRow],
  );
  // A note key pressed in the list takes the keyboard with it; one pressed elsewhere says where it went (#4867). Both only when the move goes ahead.
  const pickByKey = useCallback(
    (id: string, inList: boolean, key?: string) => {
      // Down from here until its keyup, even at the end of the list, where nothing moves.
      if (key !== undefined) noteKeyDown(key);
      if (id === selectedRef.current) return;
      const way = orderRef.current.indexOf(id) > orderRef.current.indexOf(selectedRef.current ?? '') ? 'Next' : 'Previous';
      guarded(() => select(saidOnArrival(id, way, inList, key !== undefined)));
    },
    [guarded, select, saidOnArrival, noteKeyDown],
  );
  // A pin press brings the note's row into view inside the list only, never the page (#4763).
  const pinned = useRef<string | null>(null);
  const pickPin = useCallback(
    (id: string) => {
      // Remembered only as the selection moves: a press answered with Keep editing moves nothing.
      if (id !== selectedRef.current)
        guarded(() => {
          pinned.current = id;
          select(id);
        });
    },
    [guarded, select],
  );
  // The waveform moved off the selected note chooses one itself, so it never asks: with something typed in the Note panel, or a note being heard, the
  // selection stays (#4761).
  const followWaveform = useCallback(
    (to: string) => {
      if (!notePanelHeld()) select(to);
    },
    [select],
  );
  // A note the address names while Proof is already open is selected too: Keep editing on the leave question goes to a finding this way (#4810).
  // It waits for the list that has the note, since another chapter's list is in hand until the named one is read, and says it once per move.
  const named = params.get('finding');
  const namedListed = findings.some((f) => f.id === named);
  const wentTo = useRef<string>(undefined);
  useEffect(() => {
    if (!named || !namedListed || wentTo.current === locationKey) return;
    wentTo.current = locationKey;
    if (named !== selectedRef.current) guarded(() => select(named));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a move to an address says this; a note chosen since is not undone.
  }, [named, namedListed, locationKey]);
  const pickChapter = useCallback(
    (next: string) => {
      if (next === (scopeRef.current.all ? ALL_CHAPTERS : scopeRef.current.scope)) return;
      const place = placeOf(document.activeElement);
      guarded(() => {
        pressedFrom.current = place;
        choose(next);
      });
    },
    [guarded, choose],
  );
  const followRef = useRef<(next: string, pressed?: HTMLElement) => void>(() => {});
  const pickStep = useCallback(
    (direction: -1 | 1) => {
      const byMouse = lastPressWasPointer();
      const pressed = document.activeElement;
      const place = placeOf(pressed);
      let atOnce = true;
      guarded(() => {
        step(direction, place);
        // A question held the step up. Pressed or answered with the mouse on a control, it ends on the selected note's row, not back on the
        // arrow, where Space would step again (#4961). A key from the page or a row keeps that place, whichever way the question was answered.
        if (atOnce) return;
        if (byMouse || (place === 'control' && lastPressWasPointer())) followRef.current(chosenScope.current);
        // Pressed and answered with keys on a control that stays: back on it, not on the chapter list the new chapter may hand it to.
        else if (place === 'control' && pressed instanceof HTMLElement) followRef.current(chosenScope.current, pressed);
      });
      atOnce = false;
    },
    [guarded, step],
  );

  // A cell of the strip goes with All chapters, so after a question the chapter's row takes the keyboard rather than the chapter list (#4961).
  const pickFromStrip = useCallback(
    (next: string) => {
      let atOnce = true;
      const followed = (to: string) => {
        followRef.current(to);
        return to;
      };
      // A tile pressed with a key goes into the chapter, to its selected note's row (#4947); a click leaves the page the keyboard.
      const byKey = !lastPressWasPointer();
      guarded(() => choose(atOnce && !byKey ? next : followed(next)));
      atOnce = false;
    },
    [guarded, choose],
  );

  const replace = useCallback((next: Finding) => setInHand((now) => ({ ...now, findings: now.findings.map((f) => (f.id === next.id ? held(next) : f)) })), []);
  // A decision is one journal entry, so Ctrl+Z and History take it back as the toast's Undo does (mock `decideNote` over `act`). Undo puts the
  // decision back and the selection with it. The same decision again with nothing typed is no decision: no entry, no toast.
  const listRef = useRef(findings);
  listRef.current = findings;
  const entryOf = useRef(new Map<string, number>());
  // A trim pressed on a note, waiting for the decision it leads to; and what it did, until that decision's message has said it.
  const heldTrim = useRef<{ id: string; trim: PressedTrim } | null>(null);
  const trimSaid = useRef(new Map<string, string>());
  const scopeRef = useRef({ all, scope });
  scopeRef.current = { all, scope };
  const journalledReview = useCallback(
    async (request: Parameters<typeof findingsApi.findingsReview>[0]): Promise<Finding> => {
      const before = listRef.current.find((f) => f.id === request.id);
      const sameFix = !request.fix || (before !== undefined && request.fix === fixKindOf(before));
      if (!before || (before.review.status === request.status && sameFix && (before.review.note ?? '') === request.note))
        return findingsApi.findingsReview(request);
      let failure: unknown;
      const held = heldTrim.current?.id === request.id ? heldTrim.current.trim : undefined;
      heldTrim.current = null;
      const home = chapters.find((c) => c.id === chapterOf(before));
      const result = await reviewFinding(journal, findingsApi, before, request, {
        ...(held ? { also: held } : {}),
        label: `${held ? 'Trimmed the gap. ' : ''}Decision “${decisionLabel(request.status ?? 'unreviewed', request.fix ?? fixKindOf(before))}” ${before.time_range ? 'at' : 'on'} ${isolatedIfRtl(noteName(before))}${home ? ` in ${isolatedIfRtl(headingName(home))}` : ''}`,
        describe: describeApiError,
        onFailure: (error) => {
          failure = error;
        },
        // The page open when Undo is pressed shows it, which may not be this one (#4949). On another page there is nothing to show.
        afterUndo: (back) => {
          announcePickupListChanged();
          showUndone(before, back);
        },
      });
      // The Inspector tells a stale decision from any other failure by what the host threw, so that is what it gets back.
      if (!result.ok) throw failure ?? new Error(result.refusal.reason);
      entryOf.current.set(request.id, result.value.id);
      if (held) {
        held.claimed = true;
        trimSaid.current.set(request.id, held.said);
      }
      return result.value.value;
    },
    [findingsApi, journal, chapters],
  );
  /** Shows an Undo of a decision: the note as it was before, selected. */
  const takenBack = (before: Finding, back: Finding) => {
    // Undo pressed in the message: the keyboard goes with the note that comes back, unless the narrator has taken it somewhere else.
    if (focusIsLost() || document.activeElement?.closest('[data-toast-region], aside[aria-label="Note"], section[aria-label="Notes"]')) toSelectedRow();
    replace(back);
    setReload((n) => n + 1);
    // Going back to the note replaces the Inspector, and with it a note typed on the one now open, so that move asks first (#3400 D1):
    // the decision is taken back either way, and Cancel leaves the narrator where they are.
    // The note may be in a chapter other than the one now open: go back to it, so the decision taken back is the one in view.
    const home = chapterOf(before);
    const leavesChapter = Boolean(home && !scopeRef.current.all && scopeRef.current.scope !== home);
    const move = () => {
      undone.current = before.id;
      if (leavesChapter) leaving.current = scopeRef.current.scope;
      select(before.id);
      if (home && leavesChapter) choose(home);
    };
    // The narrator is already on that note and chapter: nothing is replaced, so nothing is asked (the same rule as `pickNote`).
    if (before.id === selectedRef.current && !leavesChapter) move();
    else guardedRef.current(move);
  };
  const takenBackRef = useRef(takenBack);
  takenBackRef.current = takenBack;
  useEffect(() => onUndone((before, back) => takenBackRef.current(before, back)), []);
  const inspectorApi = useMemo(
    () => ({
      ...findingsApi,
      findingsReview: journalledReview,
      transcriptAddEquivalence: transcriptApi.transcriptAddEquivalence,
      transcriptAddEquivalenceWords: transcriptApi.transcriptAddEquivalenceWords,
      transcriptEquivalences: transcriptApi.transcriptEquivalences,
      transcriptRemoveEquivalence: transcriptApi.transcriptRemoveEquivalence,
      transcriptUndoEquivalence: transcriptApi.transcriptUndoEquivalence,
    }),
    [findingsApi, journalledReview, transcriptApi],
  );
  /** `id`, with the row asked for when the jump menu made the move: inside the guard, so after any question about typed text is answered. */
  const afterMenu = useCallback((id: string, toRow: boolean) => {
    if (toRow) toRowFromMenu.current();
    return id;
  }, []);
  // A saved decision moves to the next note and offers Undo: the journal entry's own undo.
  const changed = useCallback(
    (next: Finding, decided: boolean) => {
      const entry = entryOf.current.get(next.id);
      entryOf.current.delete(next.id);
      replace(next);
      setReload((n) => n + 1);
      if (decided && refusalSaid.current) {
        refusalSaid.current = false;
        overlay.dismissTopic('proof-decision');
      }
      if (decided && entry !== undefined) {
        const after = order[order.indexOf(next.id) + 1];
        // The decision is saved; stepping on would drop a note typed under this one, so that asks.
        // A decision ends the way back to the note a filter moved off.
        moved.current = null;
        undone.current = null;
        // Reopen is work on the note on screen, so it stays there.
        // After a mouse press the keyboard is on the note's row, which says it.
        // Read now: the press that answers a question about typed text is not the narrator moving on.
        const toRow = byMenu.current;
        if (after && next.review.status !== 'unreviewed')
          guarded(() => select(afterMenu(movedByPointer.current ? after : saidOnArrival(after, 'Next'), toRow)));
        else if (toRow || (next.review.status !== 'unreviewed' && !movedByPointer.current)) {
          // A note key still down has this note waiting to be said: the decision's own word of it, or its row, takes that place.
          dropKeySaying();
          if (toRow) toRowFromMenu.current();
          else {
            // Said once the list has had the decision: where it took the note out and left none, the list says that instead.
            const timer = window.setTimeout(() => orderRef.current.includes(next.id) && !onARow() && overlay.announce(LAST_NOTE_SENTENCE), SAID_AFTER_MS);
            waiting.current.add(() => window.clearTimeout(timer));
          }
        }
        // One message for decisions: the newest takes the place of the last, and its Undo takes back the newest.
        const trimmed = trimSaid.current.get(next.id);
        trimSaid.current.delete(next.id);
        overlay.toastUndo(`${trimmed ? `${trimmed} ` : ''}${isolatedIfRtl(noteName(next))} · ${noteRow(next).resolution.label}`, () => journal.undo(entry), {
          entry,
          topic: 'proof-decision',
        });
      } else if (decided && byMenu.current) {
        // The decision the note already had: saved, with nothing to undo or step past, so the row is what speaks.
        dropKeySaying();
        toRowFromMenu.current();
      }
      announcePickupListChanged();
    },
    [order, replace, select, overlay, journal, guarded, saidOnArrival, afterMenu, dropKeySaying],
  );

  const chapterNotes = useMemo(() => (chapter ? findings.filter((f) => chapterOf(f) === chapter.id) : []), [findings, chapter]);
  const timeline = useChapterTimeline(chapter?.id);
  const unreadable = tracksUnreadable(useChapterTrackState());
  const total = timeline?.total ?? 0;
  const spots = useSpotTakes(chapter?.id ?? '', chapterNotes);
  const spot = selected ? spots.spotFor(selected.id) : null;
  // The chosen note named above the waveform, for a window too narrow to show the Note panel beside it.
  const chosenRow = selected ? noteRow(selected) : null;
  const chosen = chosenRow
    ? {
        time: chosenRow.seconds === null ? null : chosenRow.time,
        words: `${chosenRow.type.charAt(0).toUpperCase()}${chosenRow.type.slice(1)} · ${chosenRow.headline}`,
      }
    : undefined;
  // Show where's text: the selected note's paragraph and its neighbours, its own words marked (research note A5).
  const shownWords = selected?.manuscript?.expected ? { text: selected.manuscript.expected, ordinal: selected.manuscript.span?.ordinal } : undefined;
  const around = useParagraphsAround(manuscriptApi, selected?.manuscript?.chapter_id, selected?.manuscript?.span?.paragraph_id, shownWords);

  // The window follows the selected note (mock `followSelection`).
  const selectedSecond = selected?.time_range && timeline ? timeline.toTimeline(selected.time_range.start) : null;
  useEffect(() => {
    if (selectedSecond === null || total <= 0) return;
    setWin((w) => followSecond({ start: w.start, len: Math.min(w.len, total) }, selectedSecond, total));
  }, [selectedSecond, total]);

  const pins = useMemo<Pin[]>(() => {
    if (!timeline) return [];
    return chapterNotes.flatMap((f) => {
      const sec = f.time_range ? timeline.toTimeline(f.time_range.start) : null;
      if (sec === null) return [];
      const row = noteRow(f);
      return [{ id: f.id, sec, colour: pinColour(row.type), done: row.decided, label: `${row.type} at ${row.time}`, time: row.time }];
    });
  }, [chapterNotes, timeline]);
  // The takes sit in project seconds and the window in seconds into the chapter's recording: `shift` is the one less the other.
  const active = spot?.takes.find((t) => t.active);
  const activeAt = active && timeline ? timeline.toTimeline(active.start) : null;
  const shift = active && activeAt !== null ? active.start - activeAt : 0;
  // The take that plays at the selected spot is a band on the trace; the others sit in their own lanes along its bottom.
  const bands = useMemo<Band[]>(
    () =>
      active && activeAt !== null
        ? [{ id: active.id, start: activeAt, end: activeAt + active.len, label: active.label + (active.kept ? ' · Kept' : ''), tone: 'ok' }]
        : [],
    [active, activeAt],
  );

  // The credits are chapters in the list (opening first, closing last); their tiles are the unnumbered ends and the chapters count from 1.
  const strip = useMemo<StripChapter[]>(() => {
    let number = 0;
    return chapters.map((c) => {
      const rows = findings.filter((f) => chapterOf(f) === c.id).map(noteRow);
      return { id: c.id, name: headingName(c), number: isCreditsChapter(c) ? null : ++number, total: rows.length, open: rows.filter((r) => r.open).length };
    });
  }, [chapters, findings]);
  const pickupsUnread = pickups === undefined || pickupsRead.again.unread;
  const progress = useMemo(() => {
    // Not read yet, or not read again, a pickup may be open: the head does not read 100 then either.
    const openPickups = Math.max(openPickupsBeyondNotes(pickups ?? [], all ? undefined : scope), pickupsUnread ? 1 : 0);
    if (all) return proofProgress(summary ?? { total: 0, decided: 0, cleared: 0 }, openPickups);
    const rows = findings.map(noteRow);
    return proofProgress({ total: rows.length, decided: rows.filter((r) => r.decided).length, cleared: rows.filter((r) => !r.open).length }, openPickups);
  }, [all, summary, findings, pickups, scope, pickupsUnread]);

  useEffect(() => {
    if (!revealInspector.current) return;
    revealInspector.current = false;
    requestAnimationFrame(() => inspectorPanel.current?.scrollIntoView?.({ block: 'start' }));
  }, [selectedId, chapter?.id]);

  useEffect(() => {
    // Back and Forward return the page to exactly where it was (#4900), so only another way of arriving brings the note into view.
    if (arrivedBy.current === 'POP' || !cameBack.current || !shows || reading || selectedId === null) return;
    const timer = window.setTimeout(() => {
      const row = document.querySelector<HTMLElement>(SELECTED_ROW);
      if (!row) return;
      cameBack.current = false;
      row.scrollIntoView?.({ block: 'nearest' });
    }, SAID_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [shows, reading, selectedId, findings]);

  // The control that had focus can leave the page with the chapter view (Escape to All chapters, the chapter step, the jump menu, Back), which
  // drops focus to <body>: once the view has changed, an empty focus goes to the chapter picker. A focus that is somewhere (a control that
  // stays, a question about leaving the chapter) is left alone.
  // Nothing until the page is drawn: the chapter it opens on is not a view the narrator left, and coming back leaves the keyboard on the page (#4909).
  const view = !shows ? '' : all ? ALL_CHAPTERS : (chapter?.id ?? '');
  const shownView = useRef(view);
  // Read as the view is drawn, while the control that had the keyboard is still on the page.
  const left = useRef<{ view: string; place: Place }>({ view, place: 'page' });
  if (left.current.view !== view) {
    left.current = { view, place: pressedFrom.current ?? placeOf(document.activeElement) };
    pressedFrom.current = null;
  }
  // The wait for a row that is not drawn yet: a step pressed again before it arrives is still a step from a row.
  const rowAsked = useRef<AskedFocus | null>(null);
  useEffect(() => {
    const before = shownView.current;
    shownView.current = view;
    // `''` is a page not drawn yet (the chapter list still loading, the kept chapter being restored), not a view the narrator left.
    if (before === '' || before === view) return;
    // After a click the page keeps the keyboard, never the chapter list's button, so Space plays (#4932).
    if (clickGivesThePageTheKeyboard()) return;
    // From a note's row the keyboard goes to the selected note's row of the new view; from the page it stays with the page (#4947).
    const place = rowAsked.current?.stands() ? 'row' : left.current.place;
    // A row pressed in All chapters opens its chapter with the keyboard still on it, and the press says what comes into view.
    const pressedRow = rowOpened.current;
    rowOpened.current = false;
    if (place === 'row') return void ((pressedRow && document.activeElement?.matches(SELECTED_ROW)) || followRef.current(view));
    const target = () => (place === 'page' ? pagePlace() : document.querySelector<HTMLElement>('[data-chapter-picker]'));
    if (focusIsLost()) target()?.focus({ preventScroll: true, focusVisible: place === 'page' ? false : undefined } as FocusOptions);
    // A question about held text closes after the view has changed and hands the keyboard to the page itself, its box being gone (#4023). A press or
    // key of the narrator's own since then ends the wait.
    const ask = askFocus();
    const handedBack = window.setTimeout(() => {
      if (onNothing()) ask.give(target, { quiet: place === 'page' });
      ask.cancel();
    }, AFTER_HAND_BACK_MS);
    return () => {
      window.clearTimeout(handedBack);
      ask.cancel();
    };
  }, [view]);
  // A chapter chosen from the list with the mouse: its selected note's row takes the keyboard once the chapter is read, after any question about typed
  // text has been answered. The list and the question hand the keyboard back to the list's button as they close, so this asks for a short while.
  const followToRow = (
    next: string,
    from: (at: Element) => boolean = (at) => !!at.closest('[role="menu"], [data-chapter-picker]'),
    /** Brings the row into view, scrolled no further than needed. */
    reveal = false,
    /** A control that takes the keyboard instead. Without one, the selected note's row does, or the page where the chapter has no notes. */
    control?: () => HTMLElement | null,
  ) => {
    const ask = askFocus();
    // Only a wait for a row: one for a control, read as that, took the keyboard to the row when the chapter drew before the control had it (#5173).
    rowAsked.current = control ? null : ask;
    const target = control ?? (() => document.querySelector<HTMLElement>(SELECTED_ROW) ?? pagePlace());
    let tries = 40;
    let timer = 0;
    const stop = () => {
      window.clearTimeout(timer);
      ask.cancel();
      waiting.current.delete(stop);
    };
    waiting.current.add(stop);
    const give = () => {
      if (scopeRef.current.scope === next && !readingRef.current)
      // A chapter with no notes has no row: the page takes the keyboard, so its keys still work.
      {
        const given = ask.give(target, { also: from });
        // Once: the narrator scrolls on after it.
        if (reveal && given) {
          reveal = false;
          given.scrollIntoView?.({ block: 'nearest' });
        }
      }
      if (tries-- > 0) timer = window.setTimeout(give, 50);
      else stop();
    };
    timer = window.setTimeout(give, 50);
    return next;
  };
  followRef.current = (next, pressed) =>
    void (pressed
      ? followToRow(
          next,
          (at) => at.matches('[data-chapter-picker]'),
          false,
          () => (pressed.isConnected ? pressed : null),
        )
      : followToRow(next, () => true, true));
  toRowFromMenu.current = () => void followToRow(all ? ALL_CHAPTERS : scope, () => true, true);
  const chooseChapter = (next: string) => {
    const byPointer = lastPressWasPointer();
    // The row is asked for as the move is made, so after the question's own press.
    if (next !== (all ? ALL_CHAPTERS : scope)) guarded(() => choose(byPointer ? followToRow(next) : next));
    else if (byPointer) followToRow(next);
  };
  // A decision or Reopen can take the last listed note out from under the keyboard ("To review", "Decided"): the page takes it, so its keys work.
  const listed = useRef(order);
  useEffect(() => {
    const was = listed.current;
    listed.current = order;
    const id = acted.current;
    if (id === null) return;
    // Another chapter's notes being read leave the list empty for a moment, which is nothing the press did.
    if (!reading && order.includes(id)) return;
    acted.current = null;
    if (reading || order.length > 0 || was.length !== 1 || was[0] !== id) return;
    if (focusIsLost()) pagePlace()?.focus({ preventScroll: true });
    if (!movedByPointer.current || byMenu.current) overlay.announce(NO_NOTES_SENTENCE);
  }, [order, reading, overlay]);
  useEffect(() => {
    let said = saying.current;
    saying.current = null;
    // Reopening under "Decided" takes the note out of the list, and the next one is selected for the narrator (#4867).
    if (!said && reopenedFrom.current && selectedId && selectedId !== reopenedFrom.current) {
      said = { to: selectedId, way: 'Next' };
      reopenedFrom.current = null;
    }
    const finding = said && said.to === selectedId ? listRef.current.find((f) => f.id === said.to) : undefined;
    if (!said || !finding || onARow()) return;
    const sentence = movedToSentence(said.way, finding);
    // A note key's move is said when the key comes up, so a held one says only where it stops (#4919).
    if (said.byKey) return whenKeyUp(() => overlay.announce(sentence));
    const timer = window.setTimeout(() => overlay.announce(sentence), SAID_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [selectedId, overlay, whenKeyUp]);
  // After Reopen with the keyboard the next thing to do is listen again: Hear it, by name; the note's row where Hear it is off (#4867).
  const reopened = selected && selected.review.status === 'unreviewed' ? selected.id : null;
  useEffect(() => {
    if (reopened === null || reopening.current !== reopened) return;
    reopening.current = null;
    // Hear it is off for a moment while the reopening is saved, so it is asked for a short while; the narrator moving on ends the wait.
    const ask = askFocus();
    let tries = 20;
    let timer = 0;
    const give = () => {
      const hear = inspectorButton(HEAR_LABEL, STOP_HEARING_LABEL);
      const usable = hear && !hear.disabled && hear.getAttribute('aria-disabled') !== 'true';
      if (usable || tries === 0) {
        ask.give(() => (usable ? hear : document.querySelector<HTMLElement>(SELECTED_ROW)), { also: () => true });
        ask.cancel();
        return;
      }
      tries -= 1;
      timer = window.setTimeout(give, 50);
    };
    timer = window.setTimeout(give);
    return () => {
      window.clearTimeout(timer);
      ask.cancel();
    };
  }, [reopened]);
  // A question or a menu that closes after the selection has moved hands the keyboard back to the row it was opened from, now another note's: it
  // goes on to the selected one (#4858), or Space would play the old note.
  useEffect(() => {
    const ask = askFocus();
    let tries = 20;
    let timer = 0;
    const follow = () => {
      if (document.activeElement?.matches(OTHER_ROW)) ask.give(() => document.querySelector<HTMLElement>(SELECTED_ROW), { also: () => true });
      if (tries-- > 0) timer = window.setTimeout(follow, 50);
      else ask.cancel();
    };
    timer = window.setTimeout(follow);
    return () => {
      window.clearTimeout(timer);
      ask.cancel();
    };
  }, [selectedId]);
  const noteKeys = useProofKeys({ order, selectedId, select: pickByKey, step: pickStep, allChapters: all, toAllChapters: () => pickChapter(ALL_CHAPTERS) });
  useProofPageCommands({
    chapters,
    scope,
    // Only the notes in hand are counted: a chapter whose notes are not has no count to say.
    openIn: (id) => (!reading && (all || id === scope) ? (strip.find((tile) => tile.id === id)?.open ?? 0) : undefined),
    selectedId,
    choose: pickChapter,
    checkReason: checkGate,
    onCheck: (ids) => openCheckRecordings(ids),
    decide: (label) => {
      menuPick.current = true;
      press(label);
      menuPick.current = false;
    },
  });
  useNoteContextMenu({
    findings,
    selectedId: () => selectedRef.current,
    select: pickNote,
    goToScript,
    goToBooth,
  });

  // #5144: the keys where they act, in the key strip's old place.
  const pageBox = useRef<HTMLDivElement>(null);
  const keys = useKeysShown(false);
  useCommand('keys.toggle', keys.toggle);
  const commands = useCommandRegistry();
  useKeysUnderAlt(keys.shown, [...FOOTER_SPECS.proof.flatMap((spec) => [spec.id, ...(spec.with ?? [])]), 'keys.toggle'], keymap);

  if (!hasManuscript) return <NeedManuscript title="Proof" onImport={() => goTo('/')} />;
  if (openingFailure)
    return (
      <LoadError title="Proof" message={openingFailure.why} retry={() => void readAgain()} busy={reads.filter((one) => one.unread).every((one) => one.busy)} />
    );
  if (!firstRead.chapters || !firstRead.notes || !restored || (landing !== null && scope !== landing)) return <ProofSkeleton />;

  const stepper = (
    <ChapterStepper
      chapters={chapters.map((c) => {
        // How far the chapter is recorded, the value the Booth resumes at (`chapterRecordedDetail`).
        const detail = chapterRecordedDetail(c);
        return { id: c.id, name: headingName(c), ...(detail ? { detail } : {}) };
      })}
      value={chapter ? chapter.id : ALL_CHAPTERS}
      allowAll
      stepKeys={[keymap['proof.chapter.prev'] ?? [], keymap['proof.chapter.next'] ?? []]}
      onChange={chooseChapter}
      onStep={pickStep}
    />
  );
  const hints = footerHints('proof', keymap, undefined, undefined, new Set(all ? [] : ['chapterView' as const]));

  return (
    <CommandScope kind="page">
      <div ref={pageBox} className="relative flex min-h-full flex-col">
        <div role="status" className="sr-only">
          {noteKeys.notice}
        </div>
        <div
          // `content-start`: in one column the cards keep their own heights and 16 px gaps instead of sharing out the window's spare
          // height (XPF-8); side by side, the notes card fills its row down to the Inspector's end (XPF-7).
          className="grid flex-1 content-start gap-4 min-[1180px]:grid-cols-[minmax(0,1fr)_380px] min-[1180px]:grid-rows-[auto_minmax(0,1fr)]"
          // A right click on a row selects it first, so the menu acts on the row under the pointer.
          onContextMenuCapture={(event) => {
            const row = (event.target as Element).closest<HTMLElement>('section[aria-label="Notes"] tr[data-row]');
            if (!row) return;
            selectingForMenu.current = true;
            row.click();
            selectingForMenu.current = false;
          }}
        >
          <section
            aria-label="Proof"
            className="flex min-w-0 flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-4"
          >
            <ProofHeader
              progress={progress}
              // The Retry takes its width from the picker, so a failed read adds no line to the row.
              chapterBar={
                <div className={headUnread.length > 0 ? 'max-w-[26.25rem] min-w-0 grow-999 basis-[15rem]' : 'max-w-max min-w-0 grow basis-[15rem]'}>
                  {stepper}
                </div>
              }
              tools={
                <div className="flex items-center gap-2" data-after-retry="" tabIndex={-1} role="group" aria-label="Proof tools">
                  <KeysButton shown={keys.shown} onToggle={keys.toggle} ariaKeys={ariaKeyShortcuts(keymap['keys.toggle'] ?? [])} />
                  {headUnread.length > 0 && (
                    <IconButton
                      ref={focusHead}
                      action="retry"
                      label="Read again what could not be read"
                      // Not while one of several is out: a press still reads the others.
                      pending={headUnread.every((one) => one.busy)}
                      onClick={() => void readAgain()}
                    />
                  )}
                  <DawConnectionChip stillWorks={(name) => `You can read notes and play recordings. Checks that use ${name} wait until it is running.`} />
                  <DawToolsButton groups={['structure']} />
                </div>
              }
            />
            {all || !chapter ? (
              <div className="flex flex-col gap-1">
                <SectionLabel>Open notes, by chapter</SectionLabel>
                <ChapterStrip chapters={strip} unread={reading} current={current} onChooseChapter={pickFromStrip} />
              </div>
            ) : (
              <>
                {/* The check card and the waveform sit under the page's h1 and before the notes' h2: a heading of their own keeps the outline in order. */}
                <h2 className="sr-only">{`Recording of ${headingName(chapter)}`}</h2>
                <CheckCard
                  chapter={chapter}
                  onLinkChanged={() => void readTheChapters()}
                  compare={{ onOpen: () => setCompareFor((open) => (open === chapter.id ? null : chapter.id)), open: compareFor === chapter.id }}
                />
                {compareFor === chapter.id && (
                  <ChapterCompare chapter={chapter} transcript={transcript} notify={notify} dawFileLinked={dawFileLinked} goToManuscript={goToScript} />
                )}
                {timeline && total > 0 ? (
                  <>
                    <WaveformWindow
                      total={total}
                      window={{ start: win.start, len: Math.min(win.len, total) }}
                      onWindowChange={setWin}
                      segments={timeline.segments}
                      pins={pins}
                      bands={bands}
                      selectedId={selectedId}
                      onPin={pickPin}
                      onFollow={followWaveform}
                      noteCount={chapterNotes.length}
                      lanes={<TakeLanes spot={spot} winStart={win.start + shift} winLen={Math.min(win.len, total)} />}
                      lanesHeight={takeLanesHeight(spot)}
                      chosen={chosen}
                    />
                  </>
                ) : !timeline ? (
                  <p className="text-sm text-[var(--text-muted)]">Reading the recording…</p>
                ) : unreadable ? (
                  // The tracks could not be read, so nothing says whether the chapter was recorded: the one sentence every page says (#3394).
                  <p className="text-sm [overflow-wrap:anywhere] text-[var(--text-muted)]">{unreadable}</p>
                ) : hasRecording(chapter.recordedSeconds) ? (
                  <p className="text-sm text-[var(--text-muted)]">No recording for this chapter yet.</p>
                ) : // The check card above already says there is no recording to check (alignment audit XPF-16).
                null}
              </>
            )}
          </section>
          <div
            data-keys-text=""
            className="flex min-h-0 min-w-0 flex-col min-[1180px]:row-start-2"
            // A row pressed (a click or Enter), not stepped to with the keys, opens its chapter from All chapters, as in the mock.
            onClickCapture={(event) => {
              if (!selectingForMenu.current && (event.target as Element).closest('tr[data-row]')) opening.current = true;
            }}
            onKeyDownCapture={(event) => {
              if (event.key === 'Enter' && (event.target as Element).closest('tr[data-row]')) opening.current = true;
            }}
            onKeyDown={noteKeys.onRowKeyDown}
          >
            <NotesPanel
              pinned={pinned}
              keyMoved={keyMoved}
              findings={findings}
              reading={reading ? (notesRead.again.unread ? 'failed' : 'reading') : undefined}
              again={notesRead.again}
              onRetry={() => void readAgain()}
              allChapters={all}
              sort={sort}
              onSortChange={setSort}
              selectedId={selectedId}
              linked={params.get('finding') ?? pressed}
              view={scope}
              onShownChange={setShown}
              onFiltered={follow}
              onSelect={(id) => {
                const open = opening.current;
                opening.current = false;
                if (open && stacked) revealInspector.current = true;
                // Pressing the note that is already selected (the first one, on a fresh All chapters view) still opens its chapter from All chapters: a press is a choice.
                if (id === selectedRef.current && !(open && all)) return;
                guarded(() => {
                  select(id); // selecting the note that is already selected changes nothing; the press may still open its chapter below
                  const note = findings.find((f) => f.id === id);
                  if (open && all && note && chapterOf(note)) {
                    // The note pressed is asked for: its chapter opens with it in view (#4673).
                    setPressed(id);
                    // The narrator's choice is that chapter's note too, so coming back to the chapter shows it (#4909).
                    rememberSelection(projectFolder, chapterOf(note), id);
                    rowOpened.current = true;
                    choose(chapterOf(note));
                  }
                });
              }}
              window={chapter && total > 0 ? { start: win.start, len: Math.min(win.len, total), total } : undefined}
              // Over all chapters there is no check card, so the notes panel carries the one Check recordings (the dialog opens with the unchecked chapters ticked);
              // on one chapter the card has it, so a second never shows (#2833).
              lead={all ? <CheckRecordingsButton variant="icon" chapterIds={[]} /> : undefined}
              actions={
                <>
                  <IconButton action="treatAsSame" label={SAME_WORDS_TITLE} aria-haspopup="dialog" onClick={openSameWords} />
                  <ProoferSheet />
                </>
              }
              badge={(row) => {
                const count = spots.counts.get(row.id);
                return count ? <TakesBadge count={count} /> : null;
              }}
            />
          </div>
          <div
            ref={holdInspector}
            onInput={(event) => (event.target as HTMLElement).setAttribute('data-typed', '')}
            style={sideBySide && selected ? { height: pageAreaHeight } : undefined}
            // With no note to show it is a placeholder at its own height, not a card the height of the page (XPF-27).
            className={`min-w-0 scroll-mt-[var(--page-gutter)] rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-4 min-[1180px]:col-start-2 min-[1180px]:row-span-2 min-[1180px]:row-start-1 min-[1180px]:self-start ${selected ? 'min-[1180px]:sticky min-[1180px]:top-0' : ''}`}
          >
            {selected ? (
              <Inspector
                key={selected.id}
                finding={selected}
                api={inspectorApi}
                order={order}
                onSelect={pickNote}
                onChanged={changed}
                onHoldTrim={(id, trim) => {
                  heldTrim.current = trim ? { id, trim } : null;
                }}
                onReadAgain={readNotesAgain}
                decisionGuard={{ lastId: decidedId, window: decisionWindow }}
                onMoving={moving}
                onRefused={() => {
                  refusalSaid.current = true;
                  if (byMenu.current) toRowFromMenu.current();
                }}
                onOpenScript={goToScript}
                onOpenBooth={goToBooth}
                onOpenEditing={goToEditing}
                typeControl={
                  <TypeSelect
                    finding={selected}
                    onChange={(type) =>
                      void findingsApi
                        .findingsSetType(selected.id, selected.evidence_version ?? '', type)
                        .then((next) => {
                          replace(next);
                          readNotesAgain();
                        })
                        .catch((error: unknown) => overlay.toast(describeApiError(error), { tone: 'error' }))
                    }
                  />
                }
                around={<SurroundingText around={around.around} reason={around.reason} kind={NOTE_KIND[shownFindingNoteType(selected)]} />}
                spot={
                  <SpotTakes spot={spot} refusal={spots.refusalFor(selected.id)} onOpenInEditing={(id, passageId) => goToEditing(id, selected.id, passageId)} />
                }
              />
            ) : reading ? (
              // The decisions stand where a note's would, off with the reason (#4822).
              <DecisionButtons status="unreviewed" fix="pickup" offReason={notesRead.again.unread ? NOTES_UNREAD : READING_NOTES} onDecide={() => undefined} />
            ) : (
              <p className="text-sm text-[var(--text-muted)]">
                {findings.length ? 'Choose a note to see what was heard.' : 'A note shows here once a check finds one.'}
              </p>
            )}
          </div>
        </div>
        <PageGuide id="guide.proof" ready keymap={keymap} />
        <KeysLayer
          page={pageBox}
          places={PROOF_KEY_PLACES}
          shown={keys.shown}
          onClose={keys.close}
          hints={hints}
          onShowAll={() => commands.run('help.shortcuts')}
        />
      </div>
    </CommandScope>
  );
}
