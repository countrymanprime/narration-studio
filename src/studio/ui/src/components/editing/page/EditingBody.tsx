import type { WordFx } from '../../../api/contracts/wordFx';
import { useDawState } from '../../../daw/useDawSession';
import { useReadAgain } from '../../layout/useReadAgain';
import { askFocus } from '../../../hooks/focusIsLost';
import { SavedProjectChip } from '../../chapterTracks/SavedProjectChip';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { usePort } from '../../../ports/usePort';
import type { DawCapabilities } from '../../../api/contracts/daw';
import type { FindingsApi } from '../../../api/contracts/findings';
import { ariaKeyShortcuts, gestureAriaShortcut, gestureKeys } from '../../../input/hints';
import type { Keymap } from '../../../input/keymap';
import { gestureFromKeyboardEvent, serializeGesture } from '../../../input/gestures';
import { EDITABLE, ownsKeysByRole } from '../../../input/targets';
import { overlay } from '../../../overlay/overlayService';
import { useJournal } from '../../../studio/StudioProvider';
import { useOutputPrefs } from '../../engine/outputPrefs';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { useTakeAudition } from '../takes/useTakeAudition';
import { KeysButton } from '../../keys/KeysButton';
import { KeysLayer } from '../../keys/KeysLayer';
import { useKeysShown, useKeysUnderAlt } from '../../../input/useKeysShown';
import { useCommand } from '../../../input/useCommand';
import { useCommandRegistry } from '../../../input/router';
import { keepsBackups, registerBackupsSection } from '../backups/registerBackupsSection';
import { SelectionBar } from '../bar/SelectionBar';
import { SelToolbar } from '../bar/SelToolbar';
import { useAnnouncePlayback } from '../bar/useAnnouncePlayback';
import { useScriptPlayback } from '../bar/useScriptPlayback';
import { registerCleanupSection } from '../cleanup/registerCleanupSection';
import { registerLevelsSection } from '../cleanup/registerLevelsSection';
import { useCleanupDeps } from '../cleanup/useCleanupDeps';
import { Drawer, flagTotal } from '../drawer/Drawer';
import { DrawerLayout } from '../drawer/DrawerLayout';
import { resolveTab, tabsFor, type DrawerTab } from '../drawer/drawerTabs';
import { useTabCounts } from '../drawer/useTabCounts';
import { effectsCount } from '../effects/EffectsTab';
import { registerEffectsSection } from '../effects/registerEffectsSection';
import { FlagCard } from '../flags/FlagCard';
import { useWordClock } from '../follow/useWordClock';
import { useDawPlayPosition } from '../follow/useDawPlayPosition';
import { useFollowScroll } from '../follow/useFollowScroll';
import { Legend } from '../flags/Legend';
import { useAcceptWords } from '../flags/useAcceptWords';
import { EDITING_FOOTER_SPEC, editOffHints, editingKeyHints, enterHintLabel, editingKeyCommands } from '../keys/editingKeyHints';
import { useEditingKeys } from '../keys/useEditingKeys';
import { useMarkMenuSections } from '../menu/marks/useMarkMenuSections';
import { useEditingWordMenu } from '../menu/useEditingWordMenu';
import type { WordMenuSelection } from '../menu/wordMenuRegistry';
import { findingWords, flagged, type ChapterDoc, type FlagKind } from '../model';
import type { RangeLocator } from '../range/common/locate';
import { useCutWords } from '../range/cut/useCutWords';
import { useFxWords } from '../range/fx/useFxWords';
import { useFocusAfterFxRemoval } from '../effects/useFocusAfterFxRemoval';
import { itemClocks } from '../ribbon/docClock';
import { useChapterSound } from '../ribbon/useChapterSound';
import { WaveDock } from '../ribbon/WaveDock';
import { activePid } from '../ribbon/ribbonLayout';
import { useEditingPage } from '../script/EditingPageState';
import { NO_TEXT, ScriptDoc } from '../script/ScriptDoc';
import type { StackLine } from '../stack/types';
import type { ManuscriptChapter } from '../../../types';
import { useStackRetries } from '../stack/useStackRetries';
import { SampleMarksContext, SamplePlayerContext, useSampleMarks } from '../voicesample/sampleMarksContext';
import { ReplacementMarksContext } from '../range/replace/replacementMarks';
import { useReplaceAudio } from '../range/replace/useReplaceAudio';
import { useVoiceSample } from '../voicesample/useVoiceSample';
import { TimelineStrip, type TimelineStripProps } from '../strip/TimelineStrip';
import { createLineBusy, useKeepTakes } from '../takes/keepTake';
import { useHideOthers } from '../takes/prep/useHideOthers';
import { usePrepSteps } from '../takes/prep/usePrepSteps';
import { useTrims } from '../takes/prep/useTrims';
import { dawSplitter } from '../takes/split/splitCommand';
import { useSplitDuplicate } from '../takes/split/useSplitDuplicate';
import { TakeChip } from '../takes/TakeChip';
import { TakeLines } from '../takes/TakeLines';
import { takeSourceLabel } from '../takes/takeSource';
import { registerTakesMenuSection } from '../takes/takesMenuSection';
import { choosableTakes, type LinePassage, type LineTake } from '../takes/types';
import { useLineTakes } from '../takes/useLineTakes';
import { useTakesGate } from '../takes/useTakesGate';
import type { PlaylistSegment } from '../../proof/playlist';
import { docTimeOf, doubledCut, doubledStart, stretchOrigin, wordAt, type ChapterRead } from './chapterSource';
import { EditingOutput } from '../output/EditingOutput';
import { EditingHeader } from './EditingHeader';
import { installBackupSteps } from '../backups/backupBefore';
import { FxMarkersContext } from '../range/fx/fxMarkers';
import { registerSelectionAction } from '../bar/selectionActions';
import { SelectionActionButton } from '../bar/SelectionActionButton';
import { useShowInDawTakeControl } from '../takes/useShowInDaw';
import { useNewRead } from '../takes/useNewRead';
import { escapeClosesPanel } from '../../primitives/focusReturn';
import { useDrawerKeyboard } from '../../primitives/useDrawerKeyboard';
import { IconButton } from '../../primitives/IconButton';
import { registerTakeControl } from '../takes/takeControls';
import { InHost, rowOf } from './InHost';
import { NoAudioMark } from './NoAudioMark';
import { useRereadFeedback } from './useRereadFeedback';
import { useNewerTake } from './useNewerTake';
import { canSaveFromApp, useSaveInDaw } from './useSaveInDaw';
import { checkRecordingsReason, noAudioText } from './noAudioText';
import { READING_TRACKS } from '../../engine/destination';
import { useChapterLink } from './useChapterLink';
import { usePrefetchMatch } from '../../connection/usePrefetchMatch';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { chapterLink as trackLinkOf } from '../../chapterTracks/chapterLink';
import { useEditingActionCommands } from './useEditingPageCommands';
import { useCheckRecordingsGate } from '../../recordingcheck/CheckRecordingsButton';
import { useRecordingCheck } from './useRecordingCheck';
import { ScriptNotesProvider } from '../script/paragraphNotes';
import { useChapterCues, useEntries, useMarks, useSpeakers } from '../../script/page/data/useScriptData';
import { useLines } from './useLines';
import type { DawRead } from '../../../playback/providers';
import { PageGuide } from '../../../tips/PageGuide';

/** The page state a chapter change keeps: the strip and the drawer stay as the narrator left them. */
export interface PanelsState {
  strip: { open: boolean; toggle: () => void };
  drawer: {
    open: boolean;
    /** The tab last asked for; the one shown is resolved against what is on offer. */
    want: DrawerTab;
    setWant: (tab: DrawerTab) => void;
    openTab: (tab: DrawerTab) => void;
    toggle: () => void;
    close: () => void;
  };
}

/** Where a link from another page asked the page to open. */
export interface DeepLink {
  passageId?: string;
  findingId?: string;
  /** Seconds into the chapter. */
  t?: number;
}

export interface EditingBodyProps {
  chapterId: string;
  chapterName: string;
  read: ChapterRead;
  reason: string | null;
  locator: RangeLocator;
  playlist: PlaylistSegment[];
  total: number;
  onCuts: Parameters<typeof useCutWords>[0]['onCuts'];
  onEffects: Parameters<typeof useFxWords>[0]['onEffects'];
  onAccepted: () => void;
  /** Reads the chapter again (Read again, a link made in the chapter dialog, and when the recording check closes). */
  onReread: () => void;
  /** The chapter's manuscript record, which the recording check needs; absent until the chapter list is read. */
  checkChapter?: ManuscriptChapter;
  /** Opens a character's Story Bible entry from a voice-sample dot. Absent: the dot's popover has no link. */
  onOpenStoryBible?: (entityId: string) => void;
  caps: DawCapabilities | null;
  /** Whether the page's last read of the DAW failed, and the read again: Play says so and asks again rather than wait for ever. */
  dawRead?: DawRead;
  keymap: Keymap;
  /** The window is 1360 px or wider: the strip fits and the timeline is not a drawer tab. */
  stripFits: boolean;
  /** The window is 1280 px or narrower: the legend is short and the drawer lies over the text. */
  compact: boolean;
  panels: PanelsState;
  chapterStep: (d: 1 | -1) => void;
  link: DeepLink;
  /** The narrator stepped or chose a chapter on this page. */
  stepped?: boolean;
  /** The chapter step control, drawn in the header. */
  stepper: ReactNode;
  /** The DAW dialog is up: the chapter dialog waits for it. */
  dawDialogOpen: boolean;
}

/** The chip that opens a line's takes, where focus goes back when they close. */
const chipOf = (pid: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-tchip="${CSS.escape(pid)}"]`);

/** The heard word's score for the card: a number, or null with the recogniser's reason. */
function scoreOf(read: ChapterRead, key: string): { conf: number | null; reason?: string } | undefined {
  if (!read.answer.heard) return undefined;
  const [pid, n] = [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))];
  const w = read.answer.heard.words.find((x) => x.paragraphId === pid && x.ordinal === n);
  return w ? { conf: w.conf, ...(w.confReason ? { reason: w.confReason } : {}) } : undefined;
}

/** The line a key is in, when it has takes. */
const lineOfKey = (doc: ChapterDoc, byId: ReadonlyMap<string, LinePassage>, key: string | undefined): LinePassage | null => {
  const pid = key !== undefined ? doc.items[doc.index.get(key) ?? -1]?.pid : undefined;
  return (pid && byId.get(pid)) || null;
};

const EDITING_KEY_PLACES = {
  text: '[data-script]',
  current: '[data-cursor]',
  line: 'p',
  keepClear: '[role="toolbar"][aria-label="Selection"], [data-chapter-picker], [data-script] [data-heading] [data-k]',
  names: '[data-chapter-picker] > span[title]',
  keysBy: '[data-keys-button]',
  keysOver: '[data-ribbon-surface]',
  beside: 'header button:not([data-chapter-picker])',
};

/**
 * The Editing page for one loaded chapter: the header, the script with what sits under its lines, the strip, the bar, the key hints and the
 * drawer, with every slice's hooks mounted once (cut, FX, takes, hide, prep, split, stack, marks, the word menu, the drawer's sections and the
 * keys). It adds no behaviour of its own: it hands each slice what the page read and the page state through `useEditingPage`.
 */
export function EditingBody(props: EditingBodyProps) {
  const { chapterId, chapterName, read, reason, locator, playlist, total, caps, dawRead, keymap, stripFits, compact, panels, chapterStep, link } = props;
  const { doc, state, dispatch, selected } = useEditingPage();
  const tracks = usePort('tracks');
  const findings = usePort('findings');
  const daw = usePort('daw');
  const journal = useJournal();
  const gate = useTakesGate();
  const root = useRef<HTMLDivElement>(null);
  const scriptBox = useRef<HTMLElement | null>(null);
  const lines = useLines(chapterId, read.workspace);
  // What the Script page has read of the Story Bible and the narrator's marks, laid over the words (names, marks, notes, who speaks a quote).
  const marksRead = useMarks();
  const entriesRead = useEntries();
  useChapterCues(chapterId);
  const speakersRead = useSpeakers();
  const noteSources = useMemo(
    () => ({ marks: marksRead.marks, markTypes: marksRead.types, words: [], entries: entriesRead.entries, cues: speakersRead.cues, types: entriesRead.types }),
    [marksRead.marks, marksRead.types, entriesRead.entries, entriesRead.types, speakersRead.cues],
  );
  const checkRecording = useRecordingCheck({ chapter: props.checkChapter, onClosed: props.onReread });

  // Playback: the chapter on the document's clock, and a take on its own.
  // The host's peaks are in source seconds and the page's axis is the document's: this puts each item's peaks where its audio is heard.
  const clocks = useMemo(() => itemClocks(doc), [doc]);
  const { prefs: output, change: changeOutput } = useOutputPrefs();
  const sound = useChapterSound(chapterId, clocks);
  // Where each word plays in the DAW project now (the host's word table): the one map the follow-along, play-from-a-word and play-a-range read.
  const { clock, pending: clockPending, readNow: readClock } = useWordClock(chapterId, doc, locator.token, caps);
  const auditionRef = useRef<{ stop: () => void } | null>(null);
  const playback = useScriptPlayback({
    playlist,
    sound,
    mediaUrl: tracks.mediaUrl,
    sync: { clock, clockPending, chapterId, caps, ...(dawRead ? { read: dawRead } : {}) },
    output,
    stopTake: () => auditionRef.current?.stop(),
  });
  useAnnouncePlayback(playback.playing);
  // The DAW's own play lights its word too, and the text follows whichever lit it. With the transport synced the page hears the DAW's cursor and
  // play head itself (useDawTransportSync), so the heartbeat read stands down.
  useDawPlayPosition({ clock, caps: playback.syncActive ? null : caps, playback });
  useFollowScroll(root, playback);
  // A take under a line: through the DAW's preview while a DAW plays the chapter, else the app's range player (useTakeAudition).
  const passageOfTake = useCallback(
    (take: LineTake): LinePassage | null => [...lines.byId.values()].find((line) => line.takes.some((t) => t.id === take.id)) ?? null,
    [lines.byId],
  );
  const audition = useTakeAudition({
    caps,
    ...(dawRead ? { read: dawRead } : {}),
    mediaUrl: tracks.mediaUrl,
    output,
    passageOf: passageOfTake,
    stopChapter: playback.stop,
  });
  auditionRef.current = audition;
  const playTake = audition.play;
  const stopRef = useRef({ playback, audition });
  stopRef.current = { playback, audition };
  useEffect(
    () => () => {
      stopRef.current.playback.stop();
      stopRef.current.audition.stop();
    },
    [],
  );

  // Takes: kept, hidden, prepared; open under their line.
  const current = activePid(doc, state);
  const currentLine = current ? (lines.byId.get(current) ?? null) : null;
  const dockTake = currentLine?.takes.find((t) => t.active)?.label ?? null;
  const lineBusy = useMemo(createLineBusy, []);
  const newRead = useNewRead(journal, lines.reread);
  const keep = useKeepTakes(journal, lines.byId, lineBusy, newRead);
  const passageOf = useCallback((sel: WordMenuSelection) => lineOfKey(sel.doc, lines.byId, sel.keys[0]), [lines.byId]);
  const currentRef = useRef(currentLine);
  currentRef.current = currentLine;
  const hide = useHideOthers({ journal, kept: keep.kept, current: () => currentRef.current, passageOf, busy: lineBusy });
  const cleanupDeps = useCleanupDeps({ cuts: read.cuts, onCuts: props.onCuts });
  const layout = useVoiceLayout();
  const dawName = caps && caps.daw !== 'none' && caps.daw !== 'Built-in' ? caps.daw : null;
  // Why a line cannot be placed in the DAW, in the page's own words: trying a trim again never mends these.
  const unplaced = reason ?? (read.audio.kind === 'ready' ? undefined : noAudioText(read.audio, chapterName, dawName, layout).headline);
  const trims = useTrims(chapterId, read.workspace, cleanupDeps, readClock, unplaced);
  const prep = usePrepSteps({ journal, hidden: hide.hiddenIds, trims });
  const lineTakes = useLineTakes(currentLine, keep.keep, { state: lines.takesOf(current), say: lines.sayUnread, hush: lines.hushUnread });
  const [openLines, setOpenLines] = useState<ReadonlySet<string>>(new Set());
  const isOpen = (id: string): boolean => openLines.has(id) || (id === current && lineTakes.open);
  const setLineOpen = useCallback(
    (id: string, open: boolean) => {
      setOpenLines((s) => {
        const next = new Set(s);
        if (open) next.add(id);
        else next.delete(id);
        return next;
      });
      if (!open && id === currentRef.current?.id) lineTakes.setOpen(false);
      if (open) lines.measure(id);
    },
    [lineTakes, lines],
  );
  useEffect(() => {
    if (lineTakes.open && current) lines.measure(current);
  }, [lineTakes.open, current, lines]);
  const view = useCallback((line: LinePassage): LinePassage => prep.prepared(hide.shown(line)), [prep, hide]);

  const splitter = useMemo(() => dawSplitter(daw, chapterId), [daw, chapterId]);
  useSplitDuplicate({
    journal,
    splitter,
    resolve: (id) => {
      const line = lines.byId.get(id);
      const take = line?.takes.find((t) => t.active) ?? line?.takes[0];
      const cut = doubledCut(read, id);
      const origin = stretchOrigin(read, id);
      // The cut is seconds into the paragraph's take, which is a second of the item's source; the DAW wants the project's time, so the cut is put on the
      // document's clock (the one the waveform and the play use) and carried from there.
      const docCut = cut !== null && origin !== null ? docTimeOf(doc, read, id, origin + cut) : null;
      const at = docCut === null ? null : (clock?.projectNear(docCut) ?? null);
      if (!line || !take || at === null) return null;
      return { chapterId, takeId: take.id, label: take.label, at: Math.round(at * 1000) / 1000 };
    },
  });

  const stackLines = useMemo((): StackLine[] => {
    const out: StackLine[] = [];
    for (const line of lines.byId.values()) {
      const takes = choosableTakes(line.takes);
      if (takes.length < 2) continue;
      const start = doc.paras.find((p) => p.p.id === line.id)?.start ?? 0;
      const keptId = keep.kept[line.id] ?? null;
      out.push({
        id: line.id,
        chapterId,
        kept: keptId !== null,
        takes: takes.map((t) => ({ id: t.id, label: t.label, start, len: t.sourceLength })),
        script: line.script,
      });
    }
    return out;
  }, [lines.byId, doc, keep.kept, chapterId]);
  const stack = useStackRetries({ journal, chapterId, lines: stackLines, passageOf: (sel) => stackLines.find((l) => l.id === passageOf(sel)?.id) ?? null });

  // Ranges: delete and mute, FX, accept.
  const undoGesture = keymap['undo.last']?.find((gesture) => gesture.source === 'keyboard');
  const undoKeys = useMemo(() => (undoGesture ? gestureKeys(undoGesture) : undefined), [undoGesture]);
  const undoShortcut = undoGesture ? gestureAriaShortcut(undoGesture) : undefined;
  const cut = useCutWords({ journal, chapterId, chapterName, cuts: read.cuts, locator, onCuts: props.onCuts, undoKeys, undoShortcut });
  const placeCursor = useCallback((key: string) => dispatch({ type: 'place', key }), [dispatch]);
  // Over the text the drawer takes the keyboard and keeps Tab inside, as the Script's do; beside the text it is part of the page (#4852).
  const drawerSlot = () => document.querySelector<HTMLElement>('[data-drawer-slot]');
  const keepTab = useDrawerKeyboard({
    drawer: panels.drawer.open ? 'drawer' : null,
    overText: compact,
    panel: drawerSlot,
    // The drawer itself, not one of its tabs: Space and Enter stay the page's (#5211).
    first: '#drawer',
    fallback: () => document.getElementById('drawertoggle'),
  });
  const onRemoving = useFocusAfterFxRemoval(read.effects, state, placeCursor, compact && panels.drawer.open);
  const fx = useFxWords({ journal, chapterId, chapterName, effects: read.effects, cuts: read.cuts, locator, onEffects: props.onEffects, onRemoving });
  const accept = useAcceptWords({ journal, chapterId, doc, onChange: props.onAccepted });
  // Replace words with another narrator's audio, the name after a replaced stretch and Put my audio back (#2251).
  const replacementMarks = useReplaceAudio({ journal, chapterId, locator });
  // Mark the selected words as how a character sounds: the dialog plays a range of its own, so the page's playback stops as it opens.
  const voice = useVoiceSample({
    chapterId,
    heading: props.checkChapter,
    workspace: read.workspace,
    items: read.items,
    mediaUrl: tracks.mediaUrl,
    stopPlayback: playback.stop,
    // The dialog's Play goes through the page's playback, so the same providers choose who plays it as Play does (playback/providers.ts).
    playback: { playFrom: playback.playFrom, stop: playback.stop },
  });
  // The dots after the last word of each marked range, with a play control for each sample: a sample plays in the app's own audio, so the page's own playback stops when one starts.
  const hasWord = useCallback((key: string) => doc.index.has(key), [doc]);
  const { marks: sampleMarks, player: samplePlayer } = useSampleMarks({ chapterId, hasWord, onOpenStoryBible: props.onOpenStoryBible });
  // A DAW that changes the audio itself (a cut, FX or stack capability that runs `steps`) backs the words up first.
  const backupPlaces = useRef({ chapterId, locator, doc });
  backupPlaces.current = { chapterId, locator, doc };
  useEffect(
    () =>
      installBackupSteps(daw, {
        locator: (id) => (id === backupPlaces.current.chapterId ? backupPlaces.current.locator : null),
      }),
    [daw],
  );

  // The word menu: play and copy, marks, takes.
  useEditingWordMenu(playback.playFrom);
  useMarkMenuSections(chapterId);
  // Takes open under their line, which is behind the dim where the drawer lies over the text: asking for them closes the drawer (#5001).
  const showTakes = (id: string): void => {
    if (compact && panels.drawer.open) panels.drawer.close();
    setLineOpen(id, true);
  };
  const latest = useRef({ lines, gate, keep, showTakes, keymap });
  latest.current = { lines, gate, keep, showTakes, keymap };
  useEffect(
    () =>
      registerTakesMenuSection({
        passageOf: (sel) => lineOfKey(sel.doc, latest.current.lines.byId, sel.keys[0]),
        show: (line) => latest.current.showTakes(line.id),
        keep: (line, take) => void latest.current.keep.keep(line, take),
        gate: () => latest.current.gate,
        keymap: () => latest.current.keymap,
      }),
    [],
  );
  useShowInDawTakeControl(chapterId);
  // Undo choice in the footer of a line whose take was kept here.
  useEffect(
    () =>
      registerTakeControl({
        id: 'undo-choice',
        order: 2,
        render: ({ passage, keptId }) =>
          keptId !== null && latest.current.keep.undoable[passage.id] ? (
            <IconButton action="undo" label="Undo choice" size="sm" onClick={() => void latest.current.keep.undoKeep(passage.id)} />
          ) : null,
      }),
    [],
  );
  // The floating toolbar's "Takes of this line" (T), on a line with more than one take.
  useEffect(
    () =>
      registerSelectionAction({
        id: 'takes.show',
        order: 25,
        where: 'toolbar',
        render: ({ doc: d, keys }) => {
          const line = lineOfKey(d, latest.current.lines.byId, keys[0]);
          if (!line || line.takes.length < 1) return null;
          return (
            <SelectionActionButton icon="showTakes" label="Takes of this line" command="editing.takes.next" onClick={() => latest.current.showTakes(line.id)} />
          );
        },
      }),
    [],
  );

  // The drawer and its sections.
  const backups = keepsBackups(caps);
  const offered = tabsFor(backups, stripFits);
  const tab = resolveTab(panels.drawer.want, offered);
  const tabCounts = useTabCounts(chapterId, backups);
  const selectWords = useCallback((keys: string[]) => keys.length && dispatch({ type: 'select', anchor: keys[0], head: keys[keys.length - 1] }), [dispatch]);
  const fxMarkers = useMemo(
    () => ({ effects: read.effects, onSelect: (f: WordFx) => void selectWords(f.keys), onRemove: (f: WordFx) => void fx.remove(f) }),
    [read.effects, selectWords, fx],
  );
  const { playing, playFrom, stop: stopPlayback } = playback;
  const previewPlayback = useMemo(() => ({ playing, playFrom, stop: stopPlayback }), [playing, playFrom, stopPlayback]);
  useEffect(
    () => registerCleanupSection({ journal, playback: previewPlayback, ...(cleanupDeps ? { deps: cleanupDeps } : {}) }),
    [journal, cleanupDeps, previewPlayback],
  );
  useEffect(() => registerLevelsSection(), []);
  // What the inspector needs to change, bypass and compare an effect through the DAW and the history, and to hear its words through the
  // page's playback (stopped while the DAW plays a Compare).
  const { onEffects } = props;
  const effectHost = useMemo(
    () => ({ chapterId, locator, journal, effects: read.effects, onEffects, play: playFrom, stop: stopPlayback }),
    [chapterId, locator, journal, read.effects, onEffects, playFrom, stopPlayback],
  );
  useEffect(
    () =>
      registerEffectsSection({
        effects: read.effects,
        cuts: read.cuts,
        total,
        selected: state.sel ? selected : [],
        fx,
        onSelectWords: selectWords,
        host: effectHost,
      }),
    [read.effects, read.cuts, total, state.sel, selected, fx, selectWords, effectHost],
  );
  useEffect(() => registerBackupsSection(caps, { chapterName, total, journal }), [caps, chapterName, total, journal]);
  const [flagKind, setFlagKind] = useState<FlagKind | null>(null);
  const review = useCallback(
    (kind: FlagKind) => {
      setFlagKind(kind);
      const first = flagged(doc, kind)[0];
      if (first) {
        dispatch({ type: 'place', key: first.key });
        dispatch({ type: 'openFlag', key: first.key });
      }
    },
    [doc, dispatch],
  );

  // The audio is known to exist from the tracks' outline before its items are read: playing waits for them and says why, as it says why when there is none.
  const playUnavailable =
    read.audio.kind !== 'ready'
      ? `${noAudioText(read.audio, chapterName, dawName, layout).headline}`
      : read.itemsRead.kind === 'reading'
        ? READING_TRACKS
        : read.itemsRead.kind === 'unreadable'
          ? read.itemsRead.reason
          : undefined;

  // Keys.
  const toggleStrip = panels.strip.toggle;
  // Below 1360 the timeline is a drawer tab, and S shows and hides it as it does the strip (the mock's `toggleStrip`).
  const { open: drawerIsOpen, want: drawerWant, openTab, close: closeDrawer } = panels.drawer;
  const showTimeline = useCallback(() => {
    if (stripFits) toggleStrip();
    else if (drawerIsOpen && drawerWant === 'timeline') closeDrawer();
    else openTab('timeline');
  }, [stripFits, toggleStrip, drawerIsOpen, drawerWant, openTab, closeDrawer]);
  // Escape from the text shuts an open drawer too, once the card and the selection are done with it.
  const escapeDrawer = useCallback(() => {
    if (!drawerIsOpen) return false;
    closeDrawer();
    return true;
  }, [drawerIsOpen, closeDrawer]);
  useEditingKeys({
    keymap,
    handlers: {
      // Space with Play held off says why, as a press of its button does (the reason is a toast, as a cut's refusal is).
      play: playUnavailable && !playback.playing ? () => overlay.toast(playUnavailable) : playback.toggle,
      remove: cut.remove,
      mute: cut.mute,
      fx: fx.fx,
      voiceSample: () => voice.open(),
      takes: lineTakes.handlers.takes,
      keep: lineTakes.handlers.keep,
      hideOthers: hide.handlers.hideOthers,
      strip: showTimeline,
      drawer: panels.drawer.toggle,
      closeDrawer: escapeDrawer,
      chapterStep,
    },
  });

  const checkGate = useCheckRecordingsGate();
  useEditingActionCommands({
    doc,
    selected,
    cuts: read.cuts,
    cut,
    fx,
    checkRecording: checkRecording?.open,
    checkReason: checkGate ?? checkRecordingsReason(read.audio),
    tabs: offered,
    openTab,
    keymap,
  });

  useOpenAt(link, doc, lines, dispatch, setLineOpen, findings);

  const stripProps: TimelineStripProps = {
    passage: currentLine ? view(currentLine) : null,
    hidden: new Set(currentLine ? hide.hiddenIds(currentLine.id) : []),
    playingId: audition.playingId,
    onPlay: playTake,
  };
  const cursorItem = state.cursor ? doc.items[doc.index.get(state.cursor) ?? -1] : undefined;
  const cursorOnFlag = cursorItem !== undefined && flagged(doc).some((x) => x.key === cursorItem.key);
  const hints = editingKeyHints(
    keymap,
    editOffHints(EDITING_FOOTER_SPEC, cut.plan?.kind === 'refused' ? cut.plan.reason : null).map((h) => {
      if (h.id === 'editing.strip' && !stripFits) return { ...h, label: 'Timeline drawer' };
      if (h.id !== 'editing.keep') return h;
      const label = enterHintLabel({ takesOpen: lineTakes.onTake !== null, onFlag: cursorOnFlag });
      // On a flagged word Enter is not about the takes, so its label is not in their row.
      return { ...h, label, ...(label === 'Keep take' ? {} : { place: 'keys' as const }) };
    }),
    current ? `[data-tchip="${current.replace(/["\\]/g, '\\$&')}"]` : undefined,
  );
  // #5144: the keys where they act, in the key strip's old place. Nothing shows while the drawer lies over the text.
  const panelOver = compact && panels.drawer.open;
  const keys = useKeysShown(panelOver);
  useCommand('keys.toggle', keys.toggle);
  const commands = useCommandRegistry();
  const shownHints = hints.filter((hint) => !hint.off);
  useKeysUnderAlt(keys.shown, [...editingKeyCommands(shownHints), 'keys.toggle'], keymap);
  const flagPid = state.flag ? (state.flag.startsWith('dup:') ? state.flag.slice(4) : doc.items[doc.index.get(state.flag) ?? -1]?.pid) : undefined;
  const flagPara = flagPid ? doc.paras.find((p) => p.p.id === flagPid) : undefined;
  const underLines = new Set<string>([...lines.byId.keys(), ...(flagPid ? [flagPid] : []), ...(current ? [current] : [])]);
  const drawerOpen = panels.drawer.open;
  const stackBase = (pid: string): string | null => stack.lines.find((l) => l.id === pid)?.stack?.base ?? null;
  const sourceLabel = takeSourceLabel(caps?.daw);
  // A take that reads the line twice says so on its chip and in its takes, until the narrator splits it.
  const doubledAt = (pid: string): number | null => {
    const second = doubledStart(read, pid);
    return second === null ? null : (doc.paras.find((p) => p.p.id === pid)?.start ?? 0) + second;
  };
  // With no cursor yet the first chip stays in the Tab order, so the takes are reachable from the keyboard before a word is chosen.
  const firstChipPid = [...underLines].find((pid) => (lines.byId.get(pid)?.takes.length ?? 0) > 0);

  const toggleOf = () => document.getElementById('drawertoggle');
  // Beside the text, the drawer's X and a press on it give the keyboard to its button, as Escape does. Over the text `useDrawerKeyboard` gives it back
  // to what had it when the drawer opened (the script, when a key opened it), so nothing moves it to the button first (#4852).
  const closeDrawerByHand = () => {
    panels.drawer.close();
    if (!compact) toggleOf()?.focus();
  };
  const escapeOfDrawer = escapeClosesPanel(panels.drawer.close, () => (compact ? null : toggleOf()));
  // A tab or a switch in the drawer keeps plain keys from the page. Over the text the drawer has the keyboard, so the timeline's own key still closes it (#4852).
  const drawerKeys = (event: ReactKeyboardEvent<HTMLElement>) => {
    const at = event.target;
    if (compact && at instanceof Element && event.currentTarget.contains(at) && ownsKeysByRole(at) && !at.closest(EDITABLE)) {
      const pressed = serializeGesture(gestureFromKeyboardEvent(event));
      if (!event.repeat && keymap['editing.strip']?.some((bound) => bound.source === 'keyboard' && serializeGesture(bound) === pressed)) {
        event.preventDefault();
        showTimeline();
        return;
      }
    }
    escapeOfDrawer(event);
  };
  const drawer = (
    <Drawer
      doc={doc}
      chapterId={chapterId}
      tab={tab}
      tabs={offered}
      counts={{ cleanup: flagTotal(doc) + tabCounts.proposals, effects: effectsCount(read.effects), backups: tabCounts.backups }}
      onTab={panels.drawer.setWant}
      onClose={closeDrawerByHand}
      flagKind={flagKind}
      onReview={review}
      strip={stripProps}
      onKeyDown={drawerKeys}
    />
  );

  // Read ahead for a chapter with no usable link, while the page is still reading, so the question opens with tracks to choose from (#3732).
  const links = useChapterTrackState({ enabled: true, tracks: false });
  const unlinked = !links.linksPending && (read.audio.kind === 'missing' || !trackLinkOf(links.mappings, chapterId).trackGuid);
  usePrefetchMatch(unlinked ? chapterId : null, caps?.reachable === true);
  const chapterLink = useChapterLink({
    audio: read.audio,
    chapterId,
    chapterName,
    daw: caps && caps.daw !== 'none' && caps.daw !== 'Built-in' ? caps.daw : null,
    hold: props.dawDialogOpen,
    stepped: props.stepped,
    onReread: props.onReread,
  });

  // Nothing can play on a chapter with no audio (no linked track, a track that is gone or empty, or nothing recorded yet): Play says why.
  const { rereading, reread } = useRereadFeedback(read, chapterName, props.onReread);
  // The read after a save is the same read as **Read again**: it shows pending and says when the saved project still has no audio.
  // A take recorded since the last save is not in what the page read: the header says so (#3307).
  const { newer, recheck, sayIfStillNewer, unsay } = useNewerTake(chapterId, dawName);
  const readAgain = useCallback(() => {
    reread();
    recheck();
  }, [reread, recheck]);
  const save = useSaveInDaw(readAgain);
  const pressReadAgain = useCallback(() => {
    readAgain();
    if (newer) sayIfStillNewer();
  }, [readAgain, newer, sayIfStillNewer]);
  const { onSave } = save;
  const pressSave = useCallback(() => {
    unsay();
    onSave();
  }, [unsay, onSave]);

  return (
    // Over the text the drawer is the top layer, so Escape from the bars it leaves usable closes it too (#5001).
    <div
      ref={root}
      className="relative flex min-h-0 flex-1 flex-col"
      onKeyDown={compact && drawerOpen ? escapeClosesPanel(panels.drawer.close, () => null) : undefined}
    >
      {chapterLink.dialog}
      <div className="min-h-0 flex-1 pb-3 [&>div]:h-full">
        <DrawerLayout open={drawerOpen} onClose={closeDrawerByHand} drawer={drawer} onKeyDown={keepTab}>
          <div className="flex h-full min-h-0 flex-col overflow-x-hidden overflow-y-auto rounded-[10px] border border-[var(--border)] bg-[var(--surface)]">
            <EditingHeader
              stepper={props.stepper}
              legend={<Legend doc={doc} noAudio={read.audio.kind !== 'ready'} reading={read.audio.kind === 'reading'} />}
              status={
                <>
                  <SavedProjectChip />
                  {chapterLink.indicator}
                  <NoAudioMark
                    audio={read.audio}
                    chapterName={chapterName}
                    daw={dawName}
                    onReread={pressReadAgain}
                    newer={newer}
                    rereading={rereading}
                    save={canSaveFromApp(caps) ? { saving: save.saving, onSave: pressSave } : undefined}
                  />
                </>
              }
              strip={panels.strip}
              stripFits={stripFits}
              drawerOpen={drawerOpen}
              onDrawer={panels.drawer.toggle}
              onDrawerKeyDown={drawerOpen ? drawerKeys : undefined}
              dawTools
              checkRecording={checkRecording}
              checkReason={checkRecordingsReason(read.audio)}
            />
            <ScriptHost box={scriptBox} root={root}>
              {doc.paras.length ? (
                <FxMarkersContext.Provider value={fxMarkers}>
                  <ReplacementMarksContext.Provider value={replacementMarks}>
                    <SampleMarksContext.Provider value={sampleMarks}>
                      <SamplePlayerContext.Provider value={samplePlayer}>
                        <ScriptNotesProvider sources={noteSources} chapterId={chapterId}>
                          <ScriptDoc reason={reason} explained={read.audio.kind !== 'ready'} />
                        </ScriptNotesProvider>
                      </SamplePlayerContext.Provider>
                    </SampleMarksContext.Provider>
                  </ReplacementMarksContext.Provider>
                </FxMarkersContext.Provider>
              ) : (
                // The page's own empty state, so its heading sits under the page's h1.
                <div className="px-4 py-10">
                  <h2 className="text-lg font-semibold">{NO_TEXT}</h2>
                </div>
              )}
            </ScriptHost>
            {panels.strip.open && stripFits ? <TimelineStrip {...stripProps} /> : null}
            {doc.paras.length ? (
              <WaveDock
                chapterId={chapterId}
                clocks={clocks}
                take={dockTake}
                playFrom={playlist.length ? (start, end) => playback.playFrom(start, end) : undefined}
                reason={reason ?? undefined}
                itemsReading={read.itemsRead.kind === 'reading'}
                itemsUnreadable={
                  read.itemsRead.kind === 'unreadable' ? read.itemsRead.reason : read.audio.kind === 'unreadable' ? read.audio.reason : undefined
                }
              />
            ) : null}
            <SelectionBar
              playback={playback}
              end={total}
              narrow={compact}
              drawerOpen={drawerOpen}
              {...(playUnavailable ? { unavailable: playUnavailable } : {})}
              output={<EditingOutput prefs={output} onChange={changeOutput} caps={caps} />}
              keys={
                <KeysButton
                  shown={keys.shown}
                  onToggle={keys.toggle}
                  ariaKeys={ariaKeyShortcuts(keymap['keys.toggle'] ?? [])}
                  disabledReason={panelOver ? 'Close the drawer first.' : ''}
                />
              }
            />
          </div>
        </DrawerLayout>
      </div>
      <PageGuide id="guide.editing" ready={!panelOver} keymap={keymap} />
      <KeysLayer
        page={root}
        places={EDITING_KEY_PLACES}
        shown={keys.shown}
        onClose={keys.close}
        hints={shownHints}
        onShowAll={() => commands.run('help.shortcuts')}
      />
      <InHost root={root} selector="[data-script]" name="toolbar" watch={doc}>
        <SelToolbar host={scriptBox} playback={playback} drawerOpen={drawerOpen} {...(playUnavailable ? { unavailable: playUnavailable } : {})} />
      </InHost>
      {[...underLines].map((pid) => {
        const line = lines.byId.get(pid);
        const shown = line ? view(line) : null;
        const open = !!line && isOpen(pid);
        return (
          // What sits under a line is UI text (the mock's `.sx-tkw`, 13 px), not the 24 px reading size of the row it is drawn in.
          <InHost
            key={pid}
            root={root}
            selector={rowOf(pid)}
            name={`under-${pid}`}
            className="col-start-2 flex flex-col items-start gap-2 pt-1 text-[length:var(--font-size-sm)] leading-[1.4]"
            watch={doc}
          >
            {flagPara && flagPid === pid && state.flag ? (
              <FlagCard
                doc={doc}
                chapterId={chapterId}
                dp={flagPara}
                flag={state.flag}
                score={scoreOf(read, state.flag)}
                hear={playlist.length ? (start, end) => playback.playFrom(start, end) : null}
                accept={accept}
                onClose={() => dispatch({ type: 'closeFlag' })}
              />
            ) : null}
            {line && shown ? (
              <TakeChip
                passage={line}
                open={open}
                keptId={keep.kept[pid] ?? null}
                controls={`takes-${pid}`}
                tabbable={open || pid === (current ?? firstChipPid)}
                stacked={stackBase(pid) !== null}
                duplicate={doubledStart(read, pid) !== null}
                onToggle={() => setLineOpen(pid, !open)}
                onKeyDown={
                  open
                    ? escapeClosesPanel(
                        () => setLineOpen(pid, false),
                        () => chipOf(pid),
                      )
                    : undefined
                }
              />
            ) : null}
            {open && shown ? (
              <TakeLines
                onKeyDown={escapeClosesPanel(
                  () => setLineOpen(pid, false),
                  () => chipOf(pid),
                )}
                passage={shown}
                onTake={pid === current ? lineTakes.onTake : null}
                keptId={keep.kept[pid] ?? null}
                playingId={audition.playingId}
                played={audition.played}
                waitingId={audition.waitingId}
                stops={audition.stops}
                hiddenIds={hide.hiddenIds(pid)}
                firstReadId={stackBase(pid)}
                sourceLabel={sourceLabel}
                duplicateAt={keep.kept[pid] ? null : doubledAt(pid)}
                gate={gate}
                onKeep={(take) => keep.keep(line!, take)}
                onPlay={playTake}
              />
            ) : null}
          </InHost>
        );
      })}
      {fx.menu}
    </div>
  );
}

/** The script, with a ref on its scrolling box for the floating toolbar. */
function ScriptHost({ box, root, children }: { box: RefObject<HTMLElement | null>; root: RefObject<HTMLElement | null>; children: ReactNode }) {
  useEffect(() => {
    box.current = root.current?.querySelector<HTMLElement>('[data-script]') ?? null;
  });
  // The script keeps room to read in a window too short for the header, the dock and the bar around it; the card scrolls then, so the dock sits under the script and not over it (#2804).
  return <div className="relative flex min-h-32 flex-1 flex-col">{children}</div>;
}

/**
 * Opens the page where a link from another page asked, once the chapter and its lines are read: a passage (its first word, its takes open under
 * it), a finding (the flagged word it names) or a time (the word heard then, with the playhead there).
 */
function useOpenAt(
  link: DeepLink,
  doc: ChapterDoc,
  lines: ReturnType<typeof useLines>,
  dispatch: ReturnType<typeof useEditingPage>['dispatch'],
  setLineOpen: (id: string, open: boolean) => void,
  findings: Pick<FindingsApi, 'findingsGet'>,
): void {
  const done = useRef({ passage: false, finding: false, t: false });
  // The finding's words are the selection once they are chosen; the passage's first word is only where the cursor goes when no finding chose them.
  const chosen = useRef(false);
  // The narrator pressed something since the page opened on the link.
  const wentOn = useRef(false);
  // The app's read of the finding that has not answered yet.
  const waiting = useRef<(() => void)[]>([]);
  // A retake's note asks for the focus when its link opens the page, so a narrator who goes on while the takes are read keeps it (#5114).
  const retakeFocus = useRef<ReturnType<typeof askFocus> | null>(null);
  useEffect(() => {
    if (!link.findingId || !link.passageId) return undefined;
    const ask = askFocus();
    retakeFocus.current = ask;
    return () => ask.cancel();
  }, [link.findingId, link.passageId]);
  useEffect(() => {
    if (link.t === undefined || done.current.t) return;
    done.current.t = true;
    const key = wordAt(doc, link.t);
    if (key) dispatch({ type: 'place', key });
    dispatch({ type: 'play', t: link.t });
  }, [link.t, doc, dispatch]);
  useEffect(() => {
    if (!link.passageId || done.current.passage) return;
    const id = lines.passageIds.get(link.passageId) ?? link.passageId;
    const para = doc.paras.find((p) => p.p.id === id);
    if (!para) return;
    const first = para.items.find((i) => i.kind === 'w');
    // A line said twice (issue #2251 item 30), as Proof's recording check links it, opens on its second read with the Read twice card.
    const second = para.items.filter((i) => i.dup);
    if (second.length && !chosen.current) {
      chosen.current = true;
      dispatch({ type: 'select', anchor: second[0].key, head: second[second.length - 1].key });
      dispatch({ type: 'openFlag', key: `dup:${para.p.id}` });
    } else if (first && !chosen.current) {
      // Once: this runs again until the takes are read, and the cursor is the narrator's from here.
      chosen.current = true;
      dispatch({ type: 'place', key: first.key });
    }
    if (!lines.byId.has(id)) return;
    done.current.passage = true;
    setLineOpen(id, true);
    // A link from a retake's own note also names the finding (#5114): that retake stands last, below the edge.
    const retake = link.findingId ? lines.byId.get(id)?.takes.find((t) => t.retake === link.findingId) : undefined;
    if (retake) {
      requestAnimationFrame(() => {
        const ask = retakeFocus.current;
        // Scrolled only when the focus is given: a narrator who has moved on stays where they are.
        ask?.give(() => document.querySelector<HTMLElement>(`[data-tplay="${retake.id}"]`))?.scrollIntoView?.({ block: 'center' });
        ask?.cancel();
      });
    }
  }, [link.passageId, link.findingId, doc, lines, dispatch, setLineOpen]);
  // A failed read of the finding a link names is made again by the app (#2919, #5046), until the narrator goes on: then the link is used up,
  // so a late answer never takes the place or the selection from them.
  const recording = useDawState((state) => state.transport.recording);
  const [findingAttempt, setFindingAttempt] = useState(0);
  const [unreadFinding, setUnreadFinding] = useState('');
  const usedUp = useCallback(() => {
    done.current.finding = true;
    wentOn.current = true;
    setUnreadFinding('');
  }, []);
  useEffect(() => {
    if (!link.findingId) return undefined;
    // Any press is the narrator going on, but for the keys that only move focus and for the app's messages.
    const pressed = (event: Event) => {
      // A key still held from opening the link is not a new press.
      if (event instanceof KeyboardEvent && (event.repeat || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(event.key))) return;
      if (event.target instanceof Element && event.target.closest('[data-toast-region]')) return;
      usedUp();
    };
    const events = ['pointerdown', 'keydown'] as const;
    events.forEach((name) => window.addEventListener(name, pressed, true));
    return () => events.forEach((name) => window.removeEventListener(name, pressed, true));
  }, [link.findingId, usedUp]);
  useEffect(() => {
    if (recording) usedUp();
  }, [recording, usedUp]);
  useEffect(() => {
    if (!link.findingId || done.current.finding) return;
    let live = true;
    const answered = () => waiting.current.splice(0).forEach((done) => done());
    // Marked done only once answered, so a document read again meanwhile does not lose the link.
    findings.findingsGet(link.findingId).then(
      (f) => {
        if (!live) return;
        answered();
        if (wentOn.current) return;
        done.current.finding = true;
        setUnreadFinding('');
        const span = f.manuscript?.span;
        if (!span?.paragraph_id) return;
        // A line said twice (issue #2251 item 30) opens its Read twice card, on the second read; a restart is on the line after the note's.
        // A retake after the last audio is said again far from here: a line said twice nearby is another matter.
        if (f.category === 'duplicate_read' && !f.evidence?.after_last_audio) {
          const at = doc.paras.findIndex((p) => p.p.id === span.paragraph_id);
          const para = [doc.paras[at], doc.paras[at + 1]].find((p) => p?.items.some((i) => i.dup));
          const second = para?.items.filter((i) => i.dup) ?? [];
          if (para && second.length) {
            chosen.current = true;
            dispatch({ type: 'select', anchor: second[0].key, head: second[second.length - 1].key });
            dispatch({ type: 'openFlag', key: `dup:${para.p.id}` });
            return;
          }
        }
        // The note's own words: the finding's expected text in its paragraph (its ordinal says which repeat), else the one word its ordinal names.
        const words = f.manuscript?.expected ? findingWords(doc, span.paragraph_id, f.manuscript.expected, span.ordinal ?? 0) : [];
        const single = span.ordinal === undefined ? undefined : `${span.paragraph_id}:${span.ordinal}`;
        const keys = words.length ? words : single && doc.index.has(single) ? [single] : [];
        if (!keys.length) return;
        chosen.current = true;
        dispatch({ type: 'select', anchor: keys[0], head: keys[keys.length - 1] });
        const flag = keys.find((key) => flagged(doc).some((x) => x.key === key));
        if (flag) dispatch({ type: 'openFlag', key: flag });
      },
      (e: unknown) => {
        if (!live) return;
        answered();
        if (wentOn.current) return;
        done.current.finding = true;
        setUnreadFinding(e instanceof Error ? e.message : String(e));
      },
    );
    return () => {
      live = false;
    };
  }, [link.findingId, doc, dispatch, findings, findingAttempt]);
  // A failed read is made again by the app, and said with no button if it keeps failing (#5046).
  useReadAgain(
    unreadFinding !== '',
    () => {
      done.current.finding = false;
      setFindingAttempt((n) => n + 1);
      return new Promise<void>((resolve) => waiting.current.push(resolve));
    },
    { name: 'the finding this link names', why: unreadFinding },
  );
}
