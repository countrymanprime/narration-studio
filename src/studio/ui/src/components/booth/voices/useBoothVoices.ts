import { uncheckedList, type Unchecked } from '../../chapterTracks/chapterLink';
import { isolatedIfRtl } from '../../../visibleText';
import { pressMadeAt } from '../../primitives/echoGuard';
import { HELD_TOPIC, START_GUARD_MS } from '../record/useRecordControl';
import { VOICE_KEY_START_OUT } from '../toastSentences';
import { PRESS_LIMITS_MS, PRESS_NOTE_TOPIC } from '../record/pressLimits';
import { calledOffOut, sayCalledOffAgain } from '../record/calledOffStart';
import { COLD_READ_NO_VOICE_REASON, NARRATOR_OFF_REASON } from '../../../input/hints';
import { claimFocusForPage, releaseFocusToPage } from '../releaseFocusToPage';
import { useOwnToasts } from '../../../hooks/useErrorToast';
import { retryAction, type ToastAction } from '../../primitives/Toast';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOrderedDawRead } from '../useOrderedDawRead';
import type { GuideEntity } from '../../../api/contracts/storyBible';
import type { ChapterTrackSummary } from '../../../api/contracts/chapterTrackMap';
import { describeApiError } from '../../../api/errorMessage';
import { usePort } from '../../../ports/usePort';
import { destinationFor, type ChapterLinkKind } from '../../engine/destination';
import { useVoiceLayout, useVoiceSetup } from '../../engine/voiceLayout';
import { assignmentOf, folderChildren, folderVoices, type Voice } from '../../engine/voices';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { voiceName, withAddedVoices, type WhoCharacter } from './whoIsIn';
import { addMissingTracks } from './addMissingTracks';
import { shortName } from '../../../studio/drafts/draftSentence';
import type { BoothVoiceTrack } from '../../../api/contracts/voiceTracks';
import { chapterLink } from '../../chapterTracks/chapterLink';
import { useToldRead } from '../../storybible/useToldRead';
import { useBoothReadAgain, type BoothReadAgain } from '../useBoothReadAgain';

/** A name in that message, cut so the two sentences stay within a toast's two lines. */
const cut = (name: string) => shortName(name, 18);
/** The topic of that message: the whole of it, when a take ends, takes the place of its first sentence at once rather than queue behind it. */
const VOICE_GONE_TOPIC = 'booth-voice-gone';

/** The id of the Booth's voice button. */
export const VOICE_CONTROL_ID = 'bvoice';

/**
 * Said when a voice is asked for while the main button reads Cold read: a cold read records nothing, so it needs no voice and makes no call to the DAW.
 * It points to Record only when there are voices to pick there; a chapter with none gets the reason alone.
 */
export const coldReadNoVoice = (hasVoices: boolean): string =>
  hasVoices ? `${COLD_READ_NO_VOICE_REASON}. Choose Record to pick one.` : `${COLD_READ_NO_VOICE_REASON}.`;

export type BoothVoices = {
  /** The project records on a folder of voices (the Voice folders layout), so the voice control is drawn in every link state. */
  folders: boolean;
  /** The chapter's voices in REAPER's order, empty when it records on one track (a flat project or a plain track link). */
  voices: Voice[];
  /** What the chapter's link points at, which says why no voice is listed. */
  linkKind: ChapterLinkKind;
  /** Why an `unknown` link cannot be said to be gone (`uncheckedList`). */
  unchecked: Unchecked | null;
  /** The folder's Narrator track is marked as not a voice, so no voice is the Narrator (#3581). */
  narratorOff: boolean;
  /** The voice the next take, or the take running now, records on. */
  current?: Voice;
  /** A choice the host is answering: the control shows it as busy, and a press meanwhile is sent once it answers (the last one wins). */
  choosing: boolean;
  choose: (voice: Voice) => void;
  /** Number-pad key n (0 the Narrator, 1 to 9 the others). A key with no track behind it asks who is in it (`onNoTrack`), after
   * stopping a take this app runs: a key pressed while that stop is answered is the one acted on once it is (the last one wins). */
  byKey: (n: number) => void;
  /** True while a key's stop of the take is being answered. */
  stopping: boolean;
  /** Adds a track for characters to the chapter's folder and chooses it; true when it was added, else the refusal was a toast. */
  add: (name: string, characterIds: string[]) => Promise<boolean>;
  /** Makes the tracks the chapter's characters lack (a Narrator first when the folder has none), one after another, and puts the voice the take records on back; false when the host refused one. */
  createMissing: (people: ReadonlyArray<{ id: string; name: string }>) => Promise<boolean>;
  /** Puts characters on an existing voice, then chooses it; true when it was chosen. */
  use: (voice: Voice, characterIds: string[]) => Promise<boolean>;
  /** A character with no track chosen during a take (decision 5): the Narrator voice records it, and the control says so. */
  standIn?: WhoCharacter;
  /** Chooses a character with no track: during a take the Narrator voice records it (`standIn`); while stopped `onNoTrack` is not
   * used, the caller asks who records it. */
  standInFor: (character: WhoCharacter) => void;
  step: (by: 1 | -1) => void;
  /** What REAPER reports of the arms: `armed` when the current voice is the one track armed (or the voice this app's take records
   * on), `several` the number armed when that is more than one, `unknown` before the first read or after a failed one. */
  arm: { state: 'armed' | 'not_armed' | 'several' | 'unknown'; count?: number };
  /** The voice the host records on: `current` without a choice still out. What acts on the DAW reads this, so a refused choice is never a change of voice. */
  confirmed?: Voice;
  /** A voice key is to start a take once the host answers: Record reads busy meanwhile. */
  takeQueued: boolean;
  /** The take key while a key's take is owed (#4355): it is called off (`dropped`), or left alone for a double tap (`ignored`). `none` when none is owed. */
  dropOwedTake: () => 'none' | 'ignored' | 'dropped';
  /** Ends every press waiting on `whenChosen` without a take: the narrator called it off. */
  dropWaiting: () => void;
  /** Reads the tracks, links and characters again (the voice list opening, a take stopping). */
  reload: () => void;
  /** Null when no choice is out. Otherwise it resolves once the host has answered every choice, true when the voice shown is the one it took: what a
   * take waits for, so a Record press records on the voice shown. The waiting press is then the one that records, not the key's. */
  whenChosen: () => Promise<boolean> | null;
  /** A press stopped waiting for the choice that is out (#5055): no later press waits for it, its refusal is not said again, and it never
   * changes the voice of the take that started without it. */
  giveUp: () => void;
  /** The take started on `trackGuid`: the control shows that voice, not one still asked for. */
  tookOn: (trackGuid: string | undefined) => void;
  /** Which voice the host records on, or the link that says which voices there are, could not be read: `current` is a stand-in, not the host's voice. */
  unread: boolean;
  /** The parts of the page's Retry for those reads. */
  again: readonly BoothReadAgain[];
};

/**
 * The voices of the Booth's chapter (docs/prds/booth-voice-tracks.prd.md, phase 4): a chapter linked to a REAPER folder that holds
 * tracks of its own (not other chapters' tracks) records on one of the folder's direct children, whatever the layout toggle says. Choosing one asks the host (BoothVoiceSet), which accepts only a child
 * of the chapter's linked folder and, during a take this app started, switches the take live; a refusal is a toast. Until the
 * narrator chooses, the chapter records on its Narrator voice, as the host does.
 */
export function useBoothVoices({
  chapterId,
  recording,
  coldRead = false,
  notify,
  characters,
  readCharacters,
  stopTake,
  startTake,
  echoesStop,
  onNoTrack,
  asking = false,
  heldInDaw,
  startOut,
  punchStarting,
  hush = recording,
}: {
  chapterId: string;
  recording: boolean;
  /** A take starts, runs or is being told: no new failed read is said until that is over. */
  hush?: boolean;
  /** The main button reads Cold read and no take runs (#3430): no voice is chosen, no lane is set and no arm is read at the DAW. */
  coldRead?: boolean;
  notify: (text: string, tone?: 'error' | 'info', action?: ToastAction, topic?: string) => void;
  /** The Story Bible's characters, the page's one copy, and how it is read again with the tracks; the page says when that fails. */
  characters: readonly GuideEntity[];
  readCharacters: () => Promise<unknown>;
  /** Stops the take this app runs, as the Stop press does (the take is kept); resolves true once it has stopped. */
  stopTake?: () => Promise<boolean>;
  /** A take the DAW started runs (adopted): the bridge switches the voice of a take it started only, so no voice is chosen meanwhile and this sentence says where to do it. */
  heldInDaw?: string;
  /** True while a punch is starting on the passage's own voice: no voice is chosen until it has started. */
  punchStarting?: () => boolean;
  /** Starts a take on the voice a key chose, once the host has accepted it: a voice key pressed with no take running records at once. */
  /** `keyPressedAt` is when the narrator pressed the key: the take's double-tap guard counts from there, not from when the page makes the press (#5082). */
  startTake?: (keyPressedAt: number) => Promise<unknown>;
  /** Whether a start pressed now is the echo of a Stop. Asked at the key press: the take is started only once the host answers, when the press's time is gone (#4255). */
  echoesStop?: () => boolean;
  /** A key with no track behind it, pressed or answered once no take runs: the page asks who is in it. */
  onNoTrack?: (key: number) => void;
  /** The page's "Who is in Num N?" is open: a voice key does nothing until it closes. */
  asking?: boolean;
  /** Whether a take is being started and not yet answered: a voice key then changes nothing and says so (#4355). Read at the press. */
  startOut?: () => boolean;
}): BoothVoices {
  const teleprompter = usePort('teleprompter');
  const voiceTracks = usePort('voiceTracks');
  const { setup, replace } = useVoiceSetup();
  const shownLayout = useVoiceLayout();
  // The tracks and the links every screen shares (#3269): REAPER's live list over the saved file, read on window focus and every few seconds
  // while a screen watches, so a voice renamed, added or deleted in REAPER is seen before a save and the Booth never disagrees with the Engine.
  // The voices are the tracks' names and nesting, so the outline is enough: the Booth paints from the copy of an earlier run while REAPER's items are not read.
  const trackState = useChapterTrackState({ items: false });
  // The voice the host records this chapter on (BoothVoiceGet), read with the tracks: never a voice the page assumed, so a choice made
  // before the Booth was left, or the voice a refused switch kept, is what the control shows.
  const [hostVoice, setHostVoice] = useState<{ chapterId: string; guid: string; added: BoothVoiceTrack[] }>({ chapterId: '', guid: '', added: [] });
  const [standIn, setStandIn] = useState<{ chapterId: string; character: WhoCharacter } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [choosing, setChoosing] = useState(false);
  // The voice pressed last while the host has not answered: shown at once (#3657, a choice waits the DAW link's whole delay), and given up for
  // the host's voice when the host answers, so a refused choice goes back.
  const [pressed, setPressed] = useState<{ chapterId: string; guid: string } | null>(null);
  const [revision, setRevision] = useState(0);
  // Counts the changes after which an arm read taken earlier no longer says what the DAW has: a choice starting or ending (even of the voice the Booth
  // already has, or a refused one) and the "Who is in Num N?" question opening or closing. Each change drops the read in flight and takes a new one.
  const [epoch, setEpoch] = useState(0);
  const [reaper, setReaper] = useState<{
    chapterId: string;
    status: string;
    trackGuid: string;
    armedCount?: number;
    armedTrackGuids?: string[];
    stamp: { voice: string; recording: boolean; asking: boolean; epoch: number };
  } | null>(null);

  // The chapter's one link, once the shared state has answered (a read of this run, or the copy of an earlier one): a chapter with no one link has no folder to read.
  // The links count as answered only once they were read (this run's, or the copy's): a failed links read leaves them unread, not empty, so the chapter is not taken to have no link.
  const answered = trackState.outline !== undefined && trackState.linksReadAt !== null;
  const chapter = chapterLink(trackState.mappings, chapterId);
  const link = answered && chapter.state === 'linked' ? (chapter.trackGuid ?? '') : '';
  const tracks: ChapterTrackSummary[] = useMemo(() => (link ? (trackState.outline?.tracks ?? []) : []), [link, trackState.outline]);
  // Every track some chapter is linked to: such a track is that chapter's own, never a voice of this one (as the host decides).
  const linkedTracks = useMemo(() => trackState.mappings.map((mapping) => mapping.trackGuid.toLowerCase()), [trackState.mappings]);

  // A change made here, or a refusal that says the tracks moved: read the shared tracks and the host's voice again.
  const refreshTracks = trackState.refresh;
  const refreshAll = useCallback(() => {
    refreshTracks();
    setRevision((n) => n + 1);
  }, [refreshTracks]);
  // The read after an add has a topic of its own: the other reads' failure, said right after it, must not take its Retry away.
  const readBackToasts = useOwnToasts();
  // Counts the choices and adds made here, so an add knows whether a voice was chosen while it waited.
  const localChanges = useRef(0);

  // Which voice the host records on. A failed read keeps the last answer underneath, and the control says it is not known (`unread`); the voices are still listed.
  // A slow read is not a failure: it waits, says nothing, and counts whenever it answers. One begun before a choice or an add the host took answers for the voice as
  // it was (`voiceChanged`): it must not put the old voice back or drop the lane just added (#3645, a lane that vanished and a selection that fell back to lane 1).
  const {
    read: readVoice,
    changed: voiceChanged,
    again: voiceRead,
  } = useToldRead({
    what: 'The voice this chapter records on',
    of: `${chapterId} ${link}`,
    ask: () => voiceTracks.boothVoiceGet(chapterId),
    show: (voice) => {
      const selected = voice.outcome === 'selected' || voice.outcome === 'switched';
      setHostVoice({ chapterId, guid: selected ? (voice.trackGuid ?? '') : '', added: voice.added ?? [] });
    },
  });
  const voiceMissing = !!link && voiceRead.unread;
  const voiceAgain = useBoothReadAgain(voiceRead.unread, voiceRead.run, {
    name: 'the voice this chapter records on',
    why: voiceRead.failure?.why,
    hush,
  });
  // The links are not read again by themselves for minutes, and until they are the chapter's voices are not known. Their message is the shared state's own.
  const linksUnread = trackState.reading && trackState.linksReadAt === null && (trackState.linksFailed || trackState.linksRefused);
  const { linksRetry } = trackState;
  const again: BoothReadAgain[] = [
    { ...voiceAgain, shown: !!link && voiceAgain.shown },
    { shown: linksUnread || (linksRetry.busy && trackState.linksReadAt === null), busy: linksRetry.busy, run: linksRetry.run },
  ];

  // The characters and the voice the host records on, read again whenever the shared tracks are (`readAt`) and after a change made here.
  useEffect(() => {
    if (!chapterId) return;
    if (!link) {
      setHostVoice({ chapterId, guid: '', added: [] });
      return;
    }
    void readCharacters();
    void readVoice();
  }, [chapterId, link, trackState.readAt, readCharacters, voiceTracks, readVoice, revision]);

  // REAPER's arms, read on the voice the host records on (ReadAloudReaperState reads the chosen voice of a folder): again after a choice,
  // and when a take starts or stops, which arms and puts back. A failed read is unknown, never the last answer given as fact.
  // What an earlier read says nothing of: another voice, a take starting or ending, a choice or the question. A re-read of the voices or
  // tracks asks again and keeps the reads out, or a slow link would never set the dot (#4365).
  const askArms = useOrderedDawRead<Awaited<ReturnType<typeof teleprompter.readAloudReaperState>>>([
    teleprompter,
    chapterId,
    hostVoice.guid,
    recording,
    asking,
    coldRead,
    choosing,
    epoch,
  ]);
  useEffect(() => {
    if (!chapterId) return;
    // A cold read arms nothing, so the DAW's arm state is not asked about (and the control draws none).
    if (coldRead) {
      setReaper(null);
      return;
    }
    // A voice being chosen is not read: the host is arming the lane, and the read would wait in REAPER's queue beside the arm itself and answer
    // before the arm lands, so what it says is the DAW's word on the voice being left, not the one chosen. The choice bumps the epoch again as it
    // ends, which drops such a read from the arm-by-hand follow; the arm dot would still have shown it. The read after the answer is the one that
    // counts (#3647); the dot keeps its last state until then (the host bounds a choice at its lane command timeout).
    if (choosing) return;
    // What the Booth had when this read began: a read taken during a take, or before the voice changed, is not the DAW's word on the Booth's voice now.
    const stamp = { voice: hostVoice.guid, recording, asking, epoch };
    return askArms(
      () => teleprompter.readAloudReaperState(chapterId),
      (state) =>
        setReaper(
          state && {
            chapterId,
            status: state.status,
            trackGuid: state.trackGuid ?? '',
            armedCount: state.armedCount,
            armedTrackGuids: state.armedTrackGuids,
            stamp,
          },
        ),
    );
  }, [chapterId, teleprompter, hostVoice.guid, recording, asking, coldRead, choosing, epoch, revision, trackState.readAt, askArms]);

  const askingBefore = useRef(asking);
  useEffect(() => {
    if (askingBefore.current === asking) return;
    askingBefore.current = asking;
    setEpoch((n) => n + 1);
  }, [asking]);

  // The voices the Booth added this session are listed before the narrator saves the project in the DAW (BoothVoiceGet's `added`).
  const added = hostVoice.chapterId === chapterId ? hostVoice.added : undefined;
  const voices = useMemo(
    // The linked folder's own children decide, not the layout toggle (#3269): the host records on them whatever the toggle says.
    () => {
      if (!link) return [];
      const all = withAddedVoices(tracks, link, added ?? []);
      // The host's rule (chapterVoicesIn): a track some chapter is linked to is that chapter's own (nested chapters), never a voice of this one,
      // and a track the narrator marked as not a voice (a music bed, room tone) is not one either (#3331).
      const owned = new Set(
        folderChildren(all, link)
          .filter((child) => linkedTracks.includes(child.guid.toLowerCase()) || setup.notVoiceGuids.includes(child.guid.toLowerCase()))
          .map((child) => child.guid),
      );
      return folderVoices(
        all.filter((track) => !owned.has(track.guid)),
        link,
        characters,
        setup,
      );
    },
    [setup, link, linkedTracks, tracks, characters, added],
  );
  const unchecked = uncheckedList(trackState.live);
  // What the chapter's link points at, for the sentence a voice key gets when no voice is listed.
  const linkKind: ChapterLinkKind = useMemo(() => {
    if (!link) return trackState.reading && !answered && chapterId ? 'unread' : 'none';
    const linked = tracks.find((track) => track.guid.toLowerCase() === link.toLowerCase());
    if (!linked) return 'unknown';
    if (!linked.isFolder) return 'track';
    // A folder with tracks, every one marked as not a voice, needs one turned back on; an empty one needs a track.
    // As the host counts them (markedChildren): a track another chapter is linked to is that chapter's own, not one of this folder's.
    const children = folderChildren(tracks, link).filter((child) => !linkedTracks.includes(child.guid.toLowerCase()));
    return children.length > 0 && children.every((child) => setup.notVoiceGuids.includes(child.guid.toLowerCase())) ? 'marked' : 'empty';
  }, [link, tracks, trackState.reading, answered, chapterId, setup.notVoiceGuids, linkedTracks]);
  const narratorOff =
    !!link &&
    !voices.some((voice) => voice.narrator) &&
    folderChildren(tracks, link).some((child) => child.name.trim().toLowerCase() === 'narrator' && setup.notVoiceGuids.includes(child.guid.toLowerCase()));
  // Until the host's answer for this chapter arrives, the voice it records on with no choice made: the Narrator, else the first.
  const fromHost = hostVoice.chapterId === chapterId ? voices.find((voice) => voice.guid.toLowerCase() === hostVoice.guid.toLowerCase()) : undefined;
  const confirmed = fromHost ?? voices.find((voice) => voice.narrator) ?? voices[0];
  const asked = pressed?.chapterId === chapterId ? voices.find((voice) => voice.guid === pressed.guid) : undefined;
  const current = asked ?? confirmed;

  // The voice the control showed was deleted in the DAW, so the Booth is on another one and says so (#3954). The one proof is a track that
  // was in the DAW's live list and is not in a later one: a voice added and not yet read back, the saved file standing in for a DAW that does
  // not answer, or a voice setup not loaded yet drop a voice from the list for a moment without it having gone.
  // shortcut: only a deletion seen while the Booth is open is said; one made while another page shows would need the host to report it.
  const inDaw = trackState.live.source === 'live' ? trackState.live.project?.tracks : undefined;
  const shown = useRef<{ chapterId: string; link: string; guid: string; name: string; inDaw: boolean }>(undefined);
  // A voice that went during a take: the whole message, with where the Booth is now, is said when the take ends.
  const owed = useRef<{ chapterId: string; guid: string; gone: string }>(undefined);
  useEffect(() => {
    if (owed.current && !recording && current) {
      // A deletion undone during the take leaves nothing to say.
      const { guid } = owed.current;
      if (owed.current.chapterId === chapterId && !voices.some((voice) => voice.guid === guid))
        notify(`${owed.current.gone} The Booth is on “${isolatedIfRtl(cut(voiceName(current)))}” now.`, 'error', undefined, VOICE_GONE_TOPIC);
      owed.current = undefined;
    }
    // Another chapter or another link is the narrator's own change.
    const last = shown.current?.chapterId === chapterId && shown.current.link === link ? shown.current : undefined;
    const has = (guid: string) => !!inDaw?.some((track) => track.guid.toLowerCase() === guid.toLowerCase());
    const unlisted = last?.inDaw && !voices.some((voice) => voice.guid === last.guid);
    // Not listed and the DAW has not answered: keep it, so a deletion proved by the next live read is still said.
    if (unlisted && !inDaw) return;
    if (!current) {
      // The last voice went: the control already says there is none, so only the one that went is named.
      if (unlisted && !has(last.guid)) {
        notify(`“${isolatedIfRtl(cut(last.name))}” is no longer a voice of this chapter.`, 'error');
        shown.current = undefined;
      }
      return;
    }
    shown.current = { chapterId, link, guid: current.guid, name: voiceName(current), inDaw: has(current.guid) || (last?.guid === current.guid && last.inDaw) };
    if (!unlisted || has(last.guid)) return;
    const gone = `“${isolatedIfRtl(cut(last.name))}” is no longer a voice of this chapter.`;
    if (recording) owed.current = { chapterId, guid: last.guid, gone };
    notify(recording ? gone : `${gone} The Booth is on “${isolatedIfRtl(cut(shown.current.name))}” now.`, 'error', undefined, VOICE_GONE_TOPIC);
  }, [chapterId, link, current, voices, inDaw, recording, notify]);

  // The voice the host is answering for, and the one pressed since: a press while the host answers is not dropped but sent next, and
  // only the last of several such presses is (a narrator who presses Num 1 then Num 2 means Num 2).
  const recordingNow = useRef(recording);
  recordingNow.current = recording;
  const coldNow = useRef(coldRead);
  coldNow.current = coldRead;
  const heldNow = useRef(heldInDaw);
  heldNow.current = heldInDaw;
  const startOutNow = useRef(startOut);
  startOutNow.current = startOut;
  // The one refusal of a voice while a take is starting; once it records, a voice switches the recording as usual. A punch on its passage's voice
  // holds every way of choosing, since each would move the punch to another track (#4380); any other start refuses a key (#4355).
  const refusedForStart = useCallback(
    (byKey: boolean) => {
      if (recordingNow.current) return false;
      // A press still waiting for a voice has sent nothing: a key then only chooses the voice it will record on (#3657).
      if (!punchStarting?.() && !(byKey && waiting.current.length === 0 && startOutNow.current?.())) return false;
      // A called-off start keeps its own message: nothing else takes its place while it is out.
      if (calledOffOut()) sayCalledOffAgain();
      else notify(VOICE_KEY_START_OUT, 'info', undefined, PRESS_NOTE_TOPIC);
      return true;
    },
    [punchStarting, notify],
  );
  const haveVoices = useRef(false);
  haveVoices.current = voices.length > 0;
  // What `createMissing` puts back, read when it runs and not when its caller rendered.
  const currentGuid = useRef('');
  const hasNarrator = useRef(false);
  // Not a stand-in for a voice that was not read: putting that back would change the one the host records on.
  currentGuid.current = voiceMissing && !asked ? '' : (current?.guid ?? '');
  hasNarrator.current = voices.some((voice) => voice.narrator);
  // Set by a voice key pressed with no take running; the answer to the choice starts the take (see `send`).
  const recordOnChoice = useRef(false);
  // A key's take that stopped waiting for its voice (#5055): the press it makes waits no longer and says which voice the take is on.
  const keyGaveUp = useRef(false);
  const keyWait = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(keyWait.current), []);
  const startWithoutChoice = useCallback(() => {
    keyGaveUp.current = true;
    void Promise.resolve(startTake?.(owedAt.current)).finally(() => (keyGaveUp.current = false));
  }, [startTake]);
  const owedAt = useRef(0);
  // The chapter the voices are of now, '' once the page is left: a choice answered after that starts nothing (a queued voice is still sent).
  const chapterNow = useRef(chapterId);
  useEffect(() => {
    chapterNow.current = chapterId;
    return () => {
      chapterNow.current = '';
    };
  }, [chapterId]);
  const [takeQueued, setTakeQueued] = useState(false);
  const sending = useRef<Voice | undefined>(undefined);
  const queued = useRef<Voice | undefined>(undefined);
  const waiting = useRef<Array<(accepted: boolean) => void>>([]);

  // The choice a press stopped waiting for, and the number of the newest choice sent: an older answer changes nothing of a newer one.
  const abandoned = useRef<Voice | undefined>(undefined);
  const sent = useRef(0);
  const send = useCallback(
    (voice: Voice) => {
      const mine = ++sent.current;
      sending.current = voice;
      localChanges.current += 1;
      let accepted = false;
      setChoosing(true);
      setEpoch((n) => n + 1);
      voiceTracks
        .boothVoiceSet(chapterId, voice.guid)
        .then((answer) => {
          if (mine !== sent.current) return;
          const gaveUp = abandoned.current === voice;
          accepted = answer.outcome !== 'refused';
          armUnconfirmed.current = answer.outcome === 'selected' && !answer.armed;
          if (answer.outcome === 'refused') {
            // A press waiting on this choice, or one that gave it up, says one message of its own (#5055).
            // A key about to start its take says its own one message (#5055).
            if (!gaveUp && !(recordOnChoice.current && startTake) && waiting.current.length === 0)
              notify(answer.message ?? 'The voice was not changed.', 'error');
            // The voices this page lists are not the saved project's any more: read them again.
            if (answer.reason === 'not_a_voice' || answer.reason === 'track_missing') refreshAll();
          } else if (answer.trackGuid) {
            // The voice is chosen, but the DAW would not arm it (#3429): say so, the Booth's arm dot reads the DAW's real arms.
            if (answer.outcome === 'selected' && answer.message) {
              notify(answer.message, 'error');
              // A voice track the DAW no longer has: the voices this page lists are not the project's any more.
              if (answer.reason === 'track_missing') refreshAll();
            }
            const guid = answer.trackGuid;
            localChanges.current += 1;
            voiceChanged(true);
            // A take that started without this choice has said where it is.
            if (!(gaveUp && recordingNow.current)) setHostVoice((last) => ({ chapterId, guid, added: last.chapterId === chapterId ? last.added : [] }));
          }
        })
        .catch((reason: unknown) => {
          notify(describeApiError(reason), 'error');
          // Nothing says whether the host took it.
          voiceChanged(false);
        })
        .finally(() => {
          // A newer choice went out over one a press gave up on: it is the one that answers for the control and the waiting presses.
          if (mine !== sent.current) return;
          sending.current = undefined;
          const here = chapterNow.current === chapterId;
          const next = queued.current;
          queued.current = undefined;
          if (next && next.guid !== voice.guid) return send(next);
          setChoosing(false);
          setPressed(null);
          setEpoch((n) => n + 1);
          // A voice the DAW never confirmed is still the voice chosen: a waiting press records on it (#5055).
          for (const done of waiting.current.splice(0)) done(accepted);
          // A key pressed with no take running: the take starts on the voice the host now records on, unless a take began meanwhile.
          const start = recordOnChoice.current;
          recordOnChoice.current = false;
          setTakeQueued(false);
          // Nor once the page is left or another chapter is drawn (nobody there asked for this take), or in Cold read mode, chosen since the key.
          if (!start || !here || coldNow.current || recordingNow.current || startOutNow.current?.()) return;
          // Refused: the key still starts its take, on the voice the project has, and says so (#5055).
          if (accepted) void startTake?.(owedAt.current);
          else startWithoutChoice();
        });
    },
    [voiceTracks, chapterId, notify, refreshAll, startTake, startWithoutChoice, voiceChanged],
  );

  const choose = useCallback(
    (voice: Voice, fromKey = false) => {
      if (coldNow.current) return notify(coldReadNoVoice(haveVoices.current), 'info');
      if (heldNow.current) return notify(heldNow.current, 'info', undefined, HELD_TOPIC);
      if (refusedForStart(fromKey)) return;
      // Only a key records at once, and only when no take runs (a take that runs is switched live); a pick from the list leaves Record to the narrator.
      // A Record press already waiting is the one that records, and it may give up: a key meanwhile only chooses.
      if (fromKey && !recordingNow.current && waiting.current.length === 0 && !echoesStop?.()) {
        recordOnChoice.current = true;
        owedAt.current = Date.now();
        setTakeQueued(true);
        // The key is a press like Record: it waits one second for the voice, then starts its take without it (#5055).
        window.clearTimeout(keyWait.current);
        const of = chapterId;
        keyWait.current = window.setTimeout(() => {
          if (!recordOnChoice.current) return;
          recordOnChoice.current = false;
          setTakeQueued(false);
          if (chapterNow.current === of && !coldNow.current && !recordingNow.current && !startOutNow.current?.()) startWithoutChoice();
        }, PRESS_LIMITS_MS.voiceChoice);
      }
      // A voice chosen is the voice recorded: the stand-in for a character with no track ends.
      setStandIn(null);
      setPressed({ chapterId, guid: voice.guid });
      // A choice a press gave up on may stay out for long: the next one does not wait behind it.
      if (sending.current && abandoned.current !== sending.current) queued.current = voice;
      else send(voice);
    },
    [send, notify, chapterId, refusedForStart, echoesStop, startWithoutChoice],
  );

  // The key a stop is being answered for, and the voices as they are now (the stop's answer comes after a render).
  const stopFor = useRef<number | undefined>(undefined);
  const latest = useRef({ voices, onNoTrack, asking });
  latest.current = { voices, onNoTrack, asking };

  const byKey = useCallback(
    (n: number) => {
      releaseFocusToPage();
      if (coldNow.current) return notify(coldReadNoVoice(haveVoices.current), 'info');
      if (heldNow.current) return notify(heldNow.current, 'info', undefined, HELD_TOPIC);
      if (voices.length === 0) {
        notify(destinationFor(shownLayout).noVoiceKeys(linkKind, unchecked), 'info');
        return;
      }
      // The Narrator track is there but turned off: the key says why, as its struck hint does, and asks nothing (#3581).
      if (n === 0 && narratorOff) return notify(`${NARRATOR_OFF_REASON}.`, 'info');
      if (refusedForStart(true)) return;
      // Past the refusals the key acts: a popup still leaving (Escape on Record options a moment ago) must not give focus back to its trigger after it.
      claimFocusForPage();
      // "Who is in Num N?" is open: it is answered first, and a key behind it neither asks again nor switches a voice.
      if (asking) return;
      // A stop is being answered: this key is the one acted on once it is (a held key repeats; a second key replaces the first).
      if (stopFor.current !== undefined) {
        stopFor.current = n;
        return;
      }
      // Past nine a voice has no key: Shift with a number reaches it by the digit `folderVoices` gave it (Shift+1 is the 11th, 1 the 1st).
      const voice = n <= 9 ? voices.find((each) => each.key === String(n)) : voices.find((each) => each.shift === String(n - 10));
      if (voice) return choose(voice, true);
      // Decision C as the owner changed it (#2839): a key with no track asks who is in it, while stopped and during a take; a take
      // this app runs is stopped first, as the Stop press stops it, so nothing recorded is lost.
      if (!recording || !stopTake) return onNoTrack?.(n);
      stopFor.current = n;
      setStopping(true);
      void stopTake()
        .then((stopped) => {
          const key = stopFor.current ?? n;
          // A stop that did not go through has said why (the record control's refusal): the take goes on and nothing is asked.
          if (!stopped) return;
          const now = latest.current;
          const chosen = now.voices.find((each) => each.key === String(key));
          if (chosen) choose(chosen, true);
          else if (!now.asking) now.onNoTrack?.(key);
        })
        .catch((reason: unknown) => notify(describeApiError(reason), 'error'))
        .finally(() => {
          stopFor.current = undefined;
          setStopping(false);
        });
    },
    [voices, choose, notify, recording, stopTake, onNoTrack, asking, linkKind, unchecked, shownLayout, refusedForStart, narratorOff],
  );

  const addOne = useCallback(
    async (name: string, characterIds: string[]): Promise<{ guid: string } | undefined> => {
      if (coldNow.current) {
        notify(coldReadNoVoice(haveVoices.current), 'info');
        return undefined;
      }
      // An added track is chosen and armed.
      if (refusedForStart(false)) return undefined;
      try {
        // A track named for a character records that character by name until it has an assignment; the add makes one, so the
        // character the name matches goes in it too, unless the name is assigned already (it then keeps what it had).
        const same = (a: string) => a.trim().toLocaleLowerCase() === name.trim().toLocaleLowerCase();
        const named = setup.tracks.some((entry) => same(entry.track))
          ? undefined
          : characters.find((entity) => same(entity.canonical_name) || entity.aliases.some((alias) => same(alias.text)));
        const ids = named && characterIds.length > 0 && !characterIds.includes(named.id) ? [named.id, ...characterIds] : characterIds;
        const changesBefore = localChanges.current;
        const answer = await voiceTracks.boothVoiceAdd(chapterId, name, ids);
        if (answer.outcome === 'refused') {
          notify(answer.message ?? 'The track was not added.', 'error');
          return undefined;
        }
        setStandIn(null);
        const guid = answer.trackGuid ?? '';
        // The add arms the new voice (#3670); when the DAW would not (a message says so) the old lane is still the one armed, which the next DAW report must
        // not read as the narrator arming it by hand.
        armUnconfirmed.current = Boolean(answer.message);
        // The track is added and chosen, but the DAW would not arm it (#3670): said, as for a voice chosen from the list.
        if (answer.message) notify(answer.message, 'error');
        // A voice chosen while the add waited keeps its place: the late lane is listed, not selected (the host does the same).
        const keepChoice = localChanges.current !== changesBefore;
        localChanges.current += 1;
        // With a choice made meanwhile, which of the two the host records on is its word.
        voiceChanged(!keepChoice);
        setHostVoice((last) => ({
          chapterId,
          guid: keepChoice && last.chapterId === chapterId ? last.guid : guid,
          added: [...(last.chapterId === chapterId ? last.added : []), { guid, name: answer.name ?? name }],
        }));
        // The characters are on the new track's name: the Voices card and the keys read them from the setup.
        // Reading the setup again changes nothing, so the failed read-back's toast offers Retry (issue #2919).
        const readBack = (): Promise<void> =>
          voiceTracks
            .voiceTracksGet()
            .then(replace)
            .catch((reason: unknown) => {
              if (readBackToasts.alive.current)
                notify(
                  `The track was added, but its characters could not be read back: ${describeApiError(reason)}`,
                  'error',
                  retryAction(() => void readBack()),
                  readBackToasts.topic,
                );
            });
        await readBack();
        refreshAll();
        return { guid };
      } catch (reason: unknown) {
        notify(describeApiError(reason), 'error');
        return undefined;
      }
    },
    [voiceTracks, chapterId, notify, replace, setup.tracks, characters, refreshAll, refusedForStart, readBackToasts, voiceChanged],
  );
  const add = useCallback(async (name: string, characterIds: string[]) => (await addOne(name, characterIds)) !== undefined, [addOne]);
  // Makes the tracks the chapter's characters lack (#4228): a Narrator first when the folder has none, then one per character, stopping at the first refusal.
  // The host chooses each track it adds, so the voice the take records on is put back at the end, and Record uses what it did. One that was not read cannot be:
  // Record then uses the Narrator just made, or where there was one already the last track added, and the control names it.
  const createMissing = useCallback(
    async (people: ReadonlyArray<{ id: string; name: string }>): Promise<boolean> => {
      let back = currentGuid.current;
      const narrated = hasNarrator.current;
      const { made, failed } = await addMissingTracks(people, narrated, addOne);
      if (failed !== undefined) return false;
      if (!narrated) back ||= made[0].answer.guid;
      if (back) choose({ guid: back, name: '', key: '', narrator: false, notVoice: false, characters: [] });
      return true;
    },
    [addOne, choose],
  );

  const use = useCallback(
    async (voice: Voice, characterIds: string[]) => {
      if (coldNow.current) {
        notify(coldReadNoVoice(haveVoices.current), 'info');
        return false;
      }
      if (refusedForStart(false)) return false;
      try {
        if (characterIds.length > 0) {
          const name = voice.name.trim();
          // A track with no assignment records the character its name matches (White Rabbit on "White Rabbit"): an assignment replaces the
          // match, so that character is kept in it, or putting another on the track would take the track from it (walkthrough, #2839).
          const had = assignmentOf(setup, { guid: voice.guid, name })?.characters ?? voice.characters.map((character) => character.id);
          replace(await voiceTracks.voiceTracksSetCharacters(name, [...had, ...characterIds.filter((id) => !had.includes(id))]));
        }
        choose(voice);
        return true;
      } catch (reason: unknown) {
        notify(describeApiError(reason), 'error');
        return false;
      }
    },
    [voiceTracks, setup, replace, choose, notify, refusedForStart],
  );

  const standInFor = useCallback(
    (character: WhoCharacter) => {
      if (coldNow.current) return notify(coldReadNoVoice(haveVoices.current), 'info');
      // A take the DAW started switches no voice, a stand-in included: the control would say a voice the take does not use.
      if (heldNow.current) return notify(heldNow.current, 'info', undefined, HELD_TOPIC);
      const narrator = voices.find((voice) => voice.narrator);
      if (!narrator) {
        notify(`${isolatedIfRtl(character.name)} has no track, and this chapter has no Narrator track to record on.`, 'error');
        return;
      }
      setPressed({ chapterId, guid: narrator.guid });
      if (sending.current) queued.current = narrator;
      else send(narrator);
      setStandIn({ chapterId, character });
    },
    [voices, send, chapterId, notify],
  );

  const step = useCallback(
    (by: 1 | -1) => {
      releaseFocusToPage();
      if (coldNow.current) return notify(coldReadNoVoice(haveVoices.current), 'info');
      // A key's stop is being answered: stepping now would switch a take that is ending.
      if (stopFor.current !== undefined) return;
      if (voices.length === 0) {
        notify(destinationFor(shownLayout).noVoiceKeys(linkKind, unchecked), 'info');
        return;
      }
      // A take the DAW runs refuses the choice with a notice (`choose`): a key the Booth refuses is not one that acts, so it takes no focus (`byKey` asks the same first).
      if (heldNow.current) return notify(heldNow.current, 'info', undefined, HELD_TOPIC);
      if (refusedForStart(true)) return;
      claimFocusForPage();
      // From the voice last pressed, so Num + twice while the host answers steps twice.
      const from = queued.current ?? sending.current ?? current;
      const at = Math.max(
        0,
        voices.findIndex((voice) => voice.guid === from?.guid),
      );
      choose(voices[(at + by + voices.length) % voices.length], true);
    },
    [voices, current, choose, notify, linkKind, unchecked, shownLayout, refusedForStart],
  );

  const whenChosen = useCallback(() => {
    if (keyGaveUp.current) {
      keyGaveUp.current = false;
      return Promise.resolve(false);
    }
    if (!sending.current || abandoned.current === sending.current) return null;
    recordOnChoice.current = false;
    setTakeQueued(false);
    return new Promise<boolean>((resolve) => waiting.current.push(resolve));
  }, []);
  const giveUp = useCallback(() => {
    abandoned.current = sending.current;
    // A voice pressed behind it was asked for before the take too: sent once the take runs, it would move it.
    queued.current = undefined;
  }, []);
  const tookOn = useCallback(
    (trackGuid: string | undefined) => {
      setPressed(null);
      setChoosing(false);
      if (!trackGuid) return;
      voiceChanged(true);
      setHostVoice((last) => ({ chapterId, guid: trackGuid, added: last.chapterId === chapterId ? last.added : [] }));
    },
    [chapterId, voiceChanged],
  );
  const dropWaiting = useCallback(() => {
    for (const done of waiting.current.splice(0)) done(false);
  }, []);
  const dropOwedTake = useCallback(() => {
    if (!recordOnChoice.current) return 'none' as const;
    if (pressMadeAt() - owedAt.current < START_GUARD_MS) return 'ignored' as const;
    recordOnChoice.current = false;
    setTakeQueued(false);
    return 'dropped' as const;
  }, []);
  const reload = refreshAll;
  const read = reaper?.chapterId === chapterId ? reaper : null;
  // A lane armed in the DAW by hand is the Booth's voice too (#3429). The read names the armed tracks: leave out the Booth's own voice and, when
  // exactly one other track is armed, that is the narrator's new lane (a plain arm click leaves the old lane armed too). When it is another voice of
  // this chapter and the app is neither recording nor choosing, the Booth takes it through the host, which arms a track REAPER has armed already
  // (a no-op that disarms the old lane), so nothing bounces back. Only a read begun under the voice the Booth has now and with no take running
  // counts, so a read in flight when the app chose, or taken during a take, is never acted on late. A guid asked once is not asked again until
  // the DAW reports something else, so a refusal is not repeated on every read.
  const followed = useRef('');
  // Set when a choice was made but the DAW did not confirm the arm (#3645): its next report of another armed lane is the old arm still standing,
  // not the narrator arming that lane by hand, so it is not followed (it would put the old voice back over the one just chosen).
  const armUnconfirmed = useRef(false);
  // null while no read counts (none yet, taken during a take, or begun under another voice or question state): that says nothing, so it neither follows
  // nor forgets. `key` is the DAW's armed set: a set already acted on is not acted on again, so a DAW that keeps two lanes armed cannot make the Booth
  // swap between them, and a refusal is not repeated on every read.
  const armedByHand = useMemo(() => {
    if (!read || read.stamp.recording || read.stamp.asking !== asking || read.stamp.voice !== hostVoice.guid || read.stamp.epoch !== epoch) return null;
    // A DAW given up on says nothing of what is armed: it does not end the wait for an unconfirmed choice's report (#4365).
    if (read.status === 'unavailable') return { quiet: true, lane: '', key: '' };
    if (read.status !== 'other_armed' && read.status !== 'several_armed') return { quiet: false, lane: '', key: '' };
    const armedNow = (read.armedTrackGuids ?? []).map((guid) => guid.toLowerCase());
    // Voices of this chapter other than the Booth's own: the folder track or another chapter's track armed beside them is not a lane change.
    const others = armedNow.filter((guid) => guid !== current?.guid.toLowerCase() && voices.some((voice) => voice.guid.toLowerCase() === guid));
    return { quiet: false, lane: others.length === 1 ? others[0] : '', key: [...armedNow].sort().join(' ') };
  }, [read, hostVoice.guid, asking, epoch, current, voices]);
  // A chapter change, or a read that failed or was given up on (the DAW went quiet), forgets what was acted on: the next report is a fresh one.
  useEffect(() => {
    followed.current = '';
  }, [chapterId]);
  useEffect(() => {
    if (!read) followed.current = '';
  }, [read]);
  useEffect(() => {
    if (armedByHand === null) return;
    if (armedByHand.lane === '') {
      followed.current = '';
      if (!armedByHand.quiet) armUnconfirmed.current = false;
      return;
    }
    if (recording || choosing || asking || followed.current === armedByHand.key) return;
    if (armUnconfirmed.current) {
      armUnconfirmed.current = false;
      followed.current = armedByHand.key;
      return;
    }
    const voice = voices.find((each) => each.guid.toLowerCase() === armedByHand.lane);
    if (!voice || voice.guid.toLowerCase() === current?.guid.toLowerCase()) return;
    followed.current = armedByHand.key;
    choose(voice);
  }, [armedByHand, recording, choosing, asking, voices, current, choose]);
  // During this app's take the voice it records on is armed: the start and every switch answer say so, and the state read then only says REAPER records.
  // While a choice is out the last arm read is about the voice being left, so only its several-armed warning still stands.
  const unconfirmed = choosing && read?.status !== 'several_armed';
  const arm: BoothVoices['arm'] = recording
    ? { state: choosing ? 'unknown' : 'armed' }
    : !read || !current || unconfirmed
      ? { state: 'unknown' }
      : read.status === 'several_armed'
        ? { state: 'several', count: read.armedCount }
        : read.status === 'ready' && read.trackGuid.toLowerCase() === current.guid.toLowerCase()
          ? { state: 'armed' }
          : { state: 'not_armed' };
  return {
    folders: setup.layout === 'folders',
    voices,
    linkKind,
    unchecked,
    narratorOff,
    current,
    confirmed,
    takeQueued,
    whenChosen,
    giveUp,
    tookOn,
    dropWaiting,
    dropOwedTake,
    choosing,
    choose,
    byKey,
    stopping,
    add,
    createMissing,
    use,
    standIn: standIn?.chapterId === chapterId ? standIn.character : undefined,
    standInFor,
    step,
    arm,
    reload,
    unread: voiceMissing || linksUnread,
    again,
  };
}
