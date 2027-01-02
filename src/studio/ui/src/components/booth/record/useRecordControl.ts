import type { RecordFrom } from '../../../ports/daw';
import { useVoiceLayout } from '../../engine/voiceLayout';
import { destinationFor } from '../../engine/destination';
import { uncheckedList, uncheckedSentence, type Unchecked } from '../../chapterTracks/chapterLink';
import { useOverlay } from '../../../overlay/OverlayProvider';
import { logUi } from '../../../api/uiLog';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useOrderedDawRead } from '../useOrderedDawRead';
import { useReadAgain } from '../../layout/useReadAgain';
import { createQuietWindow } from '../../../quietWindow';
import { ECHO_WINDOW_MS, forgetEchoClicks, handledPress, pressAgeMs, pressIsClickThrough } from '../../primitives/echoGuard';
import type { DawCapabilities, DawKind, DawProjectState, DawResult } from '../../../api/contracts/daw';
import type { ReadAloudReaperReason, ReadAloudReaperStatus } from '../../../api/contracts/teleprompter';
import { usePort } from '../../../ports/usePort';
import { stopForNarrator, type DawClient, type DawRecordStart } from '../../../ports/daw';
import { noAnswerSentence, unreachedSentence, recorderName, recorderNameCapital, recordsInApp } from '../../../studio/dawNames';
import {
  backInDaw,
  lostInDaw,
  START_GUARD_SENTENCE,
  stoppedInDaw,
  unseenTakeNotStopped,
  dawFollowedSentence,
  dawNoAnswerSentence,
  dawStoppedSentence,
  TAKE_JUST_ENDED,
} from '../toastSentences';
import { apiErrorMessage } from '../../../api/errorMessage';
import { playTakeTone } from '../takeTone';
import { sentenceOr } from './sentenceOr';
import { useHeldToast } from '../useHeldToast';
import { takeEndedIn } from './takeWords';
import { stopSample } from '../../voicesamples/samplePlayerStore';
import { useChapterTrackState } from '../../chapterTracks/ChapterTrackState';
import { limited, PRESS_LIMITS_MS, PRESS_NOTE_TOPIC, PRESS_TOPIC, recordStartLimit, START_GUARD_MS } from './pressLimits';
import { calledOffOut, calledOffRecording, endCalledOff, subscribeCalledOff } from './calledOffStart';
import { recordCheck, type ChapterRecordState, type NotFollowedWhy, type OpenProject, type RecordRefusal } from './recordCheck';
import type { RecordSetupFacts } from './recordSetupModel';

/** How often the Booth asks the DAW again while Record cannot start or the last read failed: a lost event must not leave a notice up for ever. */
export const POLL_MS = 4000;
/** The topic of what the Booth says about how a take ended without the narrator's own Stop: gone once the next take starts. */
export const TAKE_TOPIC = 'daw-take';
/** How often the Booth asks again while Record is ready and idle with no revision of the DAW's track list to follow (an older script, a DAW that does
 * not answer): another project can be opened in the DAW with no event to say so. */
export const READY_POLL_MS = 15_000;
/** How long after a take ends the DAW's state is read once more: past a DAW heartbeat (1.5 s), so the read is of a beat made since. */
export const AFTER_STOP_READ_MS = 2000;
/** The same, while the shared track state follows the DAW's track-list revision: another project, a track added or removed and a take started in the DAW each
 * arrive as an event (`daw_tracks_changed`, the transport), so the timer is the backstop for what has none (a track armed or disarmed in the DAW). */
export const READY_FOLLOWING_POLL_MS = 60_000;

export { START_GUARD_MS };
export { STOP_GUARD_MS } from '../../../input/stopGuard';
import { STOP_GUARD_MS } from '../../../input/stopGuard';
/** The topic of the sentence above: gone when the take ends. */
export const HELD_TOPIC = 'daw-held';
/** The topic a refused Record's message used before it joined the press's (`PRESS_TOPIC`, which also goes when the Booth does); still dismissed on leaving. */
const RECORD_BLOCKED_TOPIC = 'record-blocked';
/** The topic of "the Booth stopped listening" (another lane or project mid-take): up while it has stopped, gone when it follows the take again. */
const STOPPED_LISTENING_TOPIC = 'daw-stopped-listening';
/** The statuses that say the DAW records: true of the moment of the read only, so they are not kept once the transport says it stopped. */
const isRecordingStatus = (status: ReadAloudReaperStatus) => status === 'recording_here' || status === 'recording_elsewhere';

function notFollowedOf(match: { status: ReadAloudReaperStatus; armedCount?: number } | null, projectLinked: boolean): NotFollowedWhy {
  // With no project file linked nothing can be matched to this chapter, whatever else the reads say.
  if (!projectLinked) return 'no_project';
  if (!match || match.status !== 'recording_elsewhere') return 'unread';
  return match.armedCount === 0 ? 'no_track_armed' : (match.armedCount ?? 1) > 1 ? 'several_tracks' : 'other_track';
}

function tracksOf(status: ReadAloudReaperStatus, reason?: ReadAloudReaperReason): ChapterRecordState['tracks'] {
  if (status !== 'no_link') return 'linked';
  if (reason === 'several_links') return 'several';
  return reason === 'track_missing' ? 'missing' : 'unlinked';
}

/**
 * Why a press of Record did not start a take: a precondition the Booth already knew (`recordCheck`'s codes), a DAW it cannot hear (`unknown`),
 * the host's refusal at the press (`host_refused`) or a host call that failed (`failed`). The page turns each into a dialog that fixes it or a
 * message with an action, never only the footer's sentence.
 */
export type RecordBlock = { cause: RecordRefusal['code'] | 'unknown' | 'host_refused' | 'failed'; reason: string };

export type RecordControlState = {
  capabilities: DawCapabilities | null;
  /** The DAW project as last saved and whether it has unsaved changes; null until the DAW port answers. */
  project: DawProjectState | null;
  recording: boolean;
  /** The DAW's transport reads as recording, whoever's take it is and whether or not the Booth follows it. Never said of a DAW that has gone quiet. */
  dawRecords: boolean;
  /** True while the host call that starts a take is out: no take yet, and one about to be, which a leave can no longer cancel. The leave guard counts it as a take. */
  starting: boolean;
  /** A press is kept while the DAW is asked whose take it holds (#5019). */
  askingDaw: boolean;
  /** True while a Stop press waits for the DAW's answer. */
  stopPending: boolean;
  /** True while a start called off on a Booth that was left is still not answered: Record is busy here too, and nothing new starts. */
  calledOffElsewhere: boolean;
  /** Resolves when the press now out ends, with whether a take is running then; at once when none is out. */
  settle: () => Promise<boolean>;
  /** Resolves whether the take that just ended ended with the DAW answering (true), or because the DAW went quiet (false): only the first is a take known to be over. */
  endConfirmed: () => Promise<boolean>;
  /** True while a take that has ended is not yet known to have ended with the DAW answering: leaving is then not allowed silently. */
  endUnconfirmed: () => boolean;
  /** False for a take started in the DAW itself and adopted (#3666): the app never stops it, and the leave guard says so. */
  startedByApp: boolean;
  /** Why Record cannot start, or the host's refusal of the last press; '' when nothing stops it. */
  reason: string;
  /** With a `track_missing` gate: why it cannot be said the track is gone, or null. */
  unchecked: Unchecked | null;
  /**
   * `reason` is the sentence of the last press (a refusal, a limit, a failure), which the press said as a message already: the footer keeps it for Record's
   * description and does not draw it a second time (#3322). A standing reason (the gate, a read that failed) is not told by a press, so it is drawn.
   */
  told?: boolean;
  /** What stops a press now, or null when Record can start: the same precondition the press would be refused for. */
  gate: RecordBlock | null;
  disabled: boolean;
  /** Start or stop a take (the `reading.toggle` command), a start at `at` seconds when it is a punch. A start that a precondition stops says why through `notify` and starts nothing. Answers whether the take started. A narrator's press within `START_GUARD_MS` of a start is ignored (a double click or key repeat is not a Stop); an `automatic` stop, the Booth's own, is never. */
  toggle: (at?: RecordFrom, how?: { automatic?: boolean; current?: () => boolean; calledOff?: () => boolean }) => Promise<boolean>;
  /** True from the moment the DAW has the start of the press now out: calling it off can then only stop the take it starts (`calledOff`). Read now, not at the last render. */
  startSent: () => boolean;
  /**
   * Whether the press being handled is the second half of one already made, and so starts nothing: of a Stop (the same double click, a held key repeating,
   * or a key or pedal press within the double-press interval of the one that stopped, #3633, #5027), or of a click-through that opened the Booth (#4268).
   */
  echoesStop: () => boolean;
  /** A press that is not a Stop but must be followed by a quiet second (the cold read's stop) starts the same guard window. */
  noteStop: () => void;
  /** Stops the take as a narrator's Stop press does (the start guard included) and answers whether no take runs afterwards: true when
   * it stopped or none was running, false when the stop was refused, failed or another press was being answered. */
  stop: () => Promise<boolean>;
  /** The take was stopped by another path (the leave guard's "Stop and leave"): the Booth stops holding it now, not when the DAW's next heartbeat says so. */
  stopped: () => void;
  /** True while a stop is in flight and not yet answered: the narrator's Stop press, or a stop the app sends (`appStop`). A roll that lands then is for a take that is already over. */
  stopping: () => boolean;
  /**
   * Runs a stop the app itself sends outside a press (the unheard take dropped, "Stop and leave"). The transport event the stop pushes is not a take that
   * ended in the DAW, so it is not announced; a stop that did not go through is left to be heard as before (#3409).
   */
  appStop: <T extends { ok: boolean }>(stop: () => Promise<T>) => Promise<T>;
  /** Read the capabilities again, after a setting the Booth itself changed. */
  refresh: () => void;
  /** The visible Check again: a fresh read now, whatever a timer or an event last said. */
  checkAgain: () => void;
  /**
   * `checkAgain`, for a caller that says what came of it: answers once every read a reason for Record can come from (capabilities, project
   * state, link facts, the chapter's lane) has answered and the page has drawn what they said.
   */
  checkAnswered: () => Promise<CheckOutcome>;
  /** When (ms since the epoch) the DAW last answered, by a read or an event; null until it has. */
  checkedAt: number | null;
  /** What the DAW last answered about this chapter (`readAloudReaperState`), or null before the first answer, after a failed read, and for a setup that reads no tracks. */
  dawStatus: ReadAloudReaperStatus | null;
  /** Why a take the DAW holds is not followed: another track is armed, several are, none is, or the lane could not be read yet. Null while nothing is held. */
  notFollowed: NotFollowedWhy | null;
  /** True from the moment the Booth stopped listening to a take the DAW started (another lane or project) until it follows it again or the DAW stops: that take did not end. */
  stoppedListening: boolean;
  /** True while the last read of the DAW's transport failed: `project` is then the last answer, or null if it never answered. */
  projectFailed: boolean;
  /** True while the last read failed: the picture above is then the last one heard, not the DAW's answer now. */
  readFailed: boolean;
  /** The host's link facts for the setup steps (whether a project file is linked, where the launcher file is), read with the capabilities. */
  facts: RecordSetupFacts;
  /** True while the last read of those facts failed; `facts` is then the last heard, and nothing is concluded from it. */
  factsFailed: boolean;
  /** True once the link facts have been read (or failed to be): until then nothing is concluded about whether a project file is linked. */
  factsLoaded: boolean;
};

/** `read`: every read answered. `failed`: one of them could not be made. `late`: they had not all answered after `CHECK_ANSWER_MS`. */
export type CheckOutcome = 'read' | 'failed' | 'late';

/** How long a Check again waits for its reads before it says they have not answered. */
export const CHECK_ANSWER_MS = 20_000;

/** The sentence for a DAW that has gone quiet: what the Booth can and cannot tell, and the way out. */
export function cantTell(daw: DawKind | undefined, checkedAt: number | null, now: number): string {
  const heard = checkedAt === null ? 'not heard yet' : `last heard ${Math.max(0, Math.round((now - checkedAt) / 1000))} s ago`;
  return `Can't tell whether ${recorderName(daw)} is ready (${heard}). The app keeps checking.`;
}

/**
 * The Booth's Record control over the DAW port: the capabilities and the host's read of the chapter's track give `recordCheck`, a press
 * calls `recordStart(chapterId)` or `recordStop()` once, and a refused call shows the host's sentence and changes nothing.
 * Nothing is armed first, the host arms and starts in one call, and nothing stops a take when the Booth unmounts: the leave
 * guard (`useBoothLeaveGuard`) owns that question. The project's saved state is read when the Booth opens and again after each take
 * starts or stops, the moments its unsaved changes are likely to change.
 */
// A take this app started and has not seen end. The Booth can be left without its leave question (the mouse's Back button, a window that
// reloads its page): the take goes on in the DAW, and when the Booth is opened again that take is still the app's own to stop. Only a press's
// own answer claims a take: one the DAW started (adopted, #3666) never does, so a Booth opened again finds it like a new one. A page reload forgets this.
let appTakeRunning = false;
// The chapter that take began in, claimed by the first page that records it: a page for another chapter that adopts the take (the narrator opened it with the take still
// running) is not the take's, and writes no passage-map run of its own for it (#3712).
let appTakeChapterId: string | undefined;
/** The chapter the take this app started and has not seen end began in; undefined when there is none. */
export const appTakeChapter = (): string | undefined => appTakeChapterId;
// Whether the claiming page already wrote this take's passage-map run (it was left mid-take by the narrator's choice and flushed). The chapter opened again with the take
// still running does not start a second, overlapping run for the same take (#3720); the claim ending, or a new claim, resets it.
let appTakeRunWritten = false;
// The project this window's Booth last read, and the one the claimed take was started in: a take left recording outlives a project switch, and its undo
// entry belongs to the project it was made in (#4533).
let bookFolder: string | undefined;
let appTakeProject: string | undefined;
// A take this app started that the DAW still records though the Booth no longer follows it (another track, another project): not this chapter's take, and
// still the app's to stop (#4636). Only the DAW answering that it does not record, or a stop, ends it.
let recordingElsewhere: { chapterId: string | undefined } | null = null;
// The chapter of the newest take this app started, kept after its claim goes: the DAW's word that the take ended can follow its word that it stopped (#4637).
let startedChapter: string | undefined;
/** The chapter the newest take this app started began in, and the project it was made in. */
export const startedTake = (): { chapterId: string | undefined; project: string | undefined } => ({ chapterId: startedChapter, project: appTakeProject });
/** The chapter of the take no page owns; undefined when there is none. */
export const leftTakeChapter = (): string | undefined => (appTakeRunning ? appTakeChapterId : recordingElsewhere?.chapterId);
/** True when the take this app started and has not seen end already has its run written, by the page that was left. */
export const appTakeRunIsWritten = (): boolean => appTakeRunWritten;
/** The page that began the take was left mid-take and wrote its run. */
export const markAppTakeRunWritten = (): void => {
  appTakeRunWritten = true;
};
/** The run that was flushed was refused: the chapter opened again begins a run of its own, so the take is not left with none. */
export const clearAppTakeRunWritten = (): void => {
  appTakeRunWritten = false;
};
/** Ends the app's claim on its own take, and the chapter it began in. Only a positive answer does: a stop the DAW accepted, a DAW that answers it is not recording, or the DAW
 * recording elsewhere for the claim's own chapter. Anything that is no answer (a read that failed, a quiet DAW, a heard but unconfirmed end) keeps it: the take may still run, and is the app's. */
const dropClaim = (): void => {
  appTakeRunning = false;
  appTakeChapterId = undefined;
  appTakeRunWritten = false;
  claimChanged();
};
/** Only a DAW that answers it does not record, or a stop, ends a recording elsewhere: never an answer about the track, a failed read or a quiet DAW. */
const endElsewhere = (): void => {
  recordingElsewhere = null;
  claimChanged();
};
/** The DAW records elsewhere: the take stops being this chapter's, and is still the app's to stop until the DAW stops recording. */
const releaseToElsewhere = (): void => {
  const was = appTakeRunning ? { chapterId: appTakeChapterId } : recordingElsewhere;
  dropClaim();
  recordingElsewhere = was;
  claimChanged();
};
const claimListeners = new Set<() => void>();
const claimChanged = (): void => claimListeners.forEach((listener) => listener());
const subscribeClaim = (listener: () => void): (() => void) => {
  claimListeners.add(listener);
  return () => void claimListeners.delete(listener);
};
/** A take this app started, not known to be over, with no Booth open: it may still be recording and no page says so (#4533). */
const takeLeft = (): boolean => (appTakeRunning || recordingElsewhere !== null) && mountedBooths === 0;
export const useLeftTake = (): boolean => useSyncExternalStore(subscribeClaim, takeLeft);
/** True while a take this app started is not known to be over, wherever the narrator is. */
export const appTakeClaimed = (): boolean => appTakeRunning;
export const useAppTakeClaimed = (): boolean => useSyncExternalStore(subscribeClaim, appTakeClaimed);
// The header's stop of a take no page owns, from its call until the DAW's own word of it has had time to arrive: a Booth opened meanwhile hears the take
// end and must not say the DAW stopped it, since the header already says it was saved.
let leftStop: Promise<boolean> | null = null;
/** What a taken stop of a left take answered, and the project the take was started in. */
export type LeftTakeStopped = { result: DawResult; project: string | undefined };
/** The DAW records something this app did not start, so it stopped nothing: it is the narrator's own recording, which gets no mark (#4533). */
export const NOT_OURS = 'not_ours';
/**
 * Stops the take no page owns (the header's Stop); null when the DAW refused or left the call unanswered past its limit, and `late` then hears a stop it takes after all.
 * A stop the DAW takes ends the claim and lets go of what was held for the take.
 */
export const stopLeftTake = async (daw: DawClient, late: (stopped: LeftTakeStopped) => void): Promise<LeftTakeStopped | typeof NOT_OURS | null> => {
  const chapterId = leftTakeChapter();
  const project = appTakeProject;
  let settle: (ok: boolean) => void = () => {};
  const mine = new Promise<boolean>((resolve) => (settle = resolve));
  leftStop = mine;
  const forget = () => {
    if (leftStop === mine) leftStop = null;
  };
  const over = () => {
    // A Booth opened while the stop was out follows the take itself.
    if (mountedBooths !== 0 || leftTakeChapter() !== chapterId) return;
    dropClaim();
    endElsewhere();
    const letGo = letGoLeftTake;
    letGoLeftTake = null;
    letGo?.();
  };
  const taken = (result: DawResult): LeftTakeStopped => {
    over();
    return { result, project };
  };
  const asked = await limited(
    'recordStop',
    // Heard whenever it comes, past the limit too: a Booth that hears the take end waits for this.
    daw.recordStop().then(
      (result) => {
        settle(result.ok);
        if (result.ok) setTimeout(forget, POLL_MS);
        else forget();
        return result;
      },
      (error: unknown) => {
        settle(false);
        forget();
        throw error;
      },
    ),
    (result) => result.ok && late(taken(result)),
  ).catch(() => null);
  if (!asked || asked.timedOut) return null;
  if (asked.value.notOurs) {
    over();
    return NOT_OURS;
  }
  return asked.value.ok ? taken(asked.value) : null;
};
// What a Booth left with a take still out held for it (its listening session, #3452): let go once the take is known over with no Booth open, unless a Booth has followed it since.
let letGoLeftTake: (() => void) | null = null;
/** The Booth is going while its take is still out: `letGo` runs once, when the take is known to be over. */
export const holdLeftTake = (letGo: () => void): void => {
  letGoLeftTake = letGo;
  pollLeftTake();
};
// How many Booths are mounted, and the DAW whose transport is watched for the claim while none is: a take the app started and left running (Leave anyway) ends in the DAW with
// no Booth to hear it, and a take the DAW starts after that is not the app's. The watch is outside any page: it asks the DAW itself (reachable, and not recording) before it drops.
let mountedBooths = 0;
let claimWatch: { daw: DawClient; off: () => void } | null = null;
/** True only when the DAW answers that it is reachable and not recording: a read that fails or a quiet DAW says nothing. */
export const dawIdle = (daw: DawClient): Promise<boolean> =>
  Promise.all([daw.capabilities(), daw.projectState()]).then(
    ([picture, state]) => picture.reachable && state.playState !== 'recording',
    () => false,
  );
/** Drops the claim when the DAW answers idle and no Booth is mounted (a Booth that is has its own reads) and no start was sent while it was asked. */
const dropClaimIfIdle = async (daw: DawClient): Promise<void> => {
  const asked = startsSent;
  if ((await dawIdle(daw)) && mountedBooths === 0 && startsSent === asked) {
    dropClaim();
    endElsewhere();
  }
};
/** As `dropClaimIfIdle`, for a recording elsewhere, which a Booth that is open does not follow either. */
const endElsewhereIfIdle = async (daw: DawClient): Promise<void> => {
  const asked = startsSent;
  if ((await dawIdle(daw)) && startsSent === asked) endElsewhere();
};
// The end of a take can be learned with no event at all (lost, or pushed while the DAW was quiet), so a left take is also asked for on a timer (#3770).
let leftPoll: number | undefined;
/** Two idle answers in a row, as the Booth's own poll asks: one false stopped read ends no take and stops no listening (#4266). Only with no Booth open: a mounted one has its own reads, and its press starts a session of its own. */
const pollLeftTake = (): void => {
  window.clearInterval(leftPoll);
  const daw = claimWatch?.daw;
  const wanted = () => mountedBooths === 0 && (appTakeRunning || recordingElsewhere !== null || letGoLeftTake !== null);
  if (!daw || !wanted()) return;
  let idle = 0;
  leftPoll = window.setInterval(() => {
    if (!wanted()) return window.clearInterval(leftPoll);
    const asked = startsSent;
    void dawIdle(daw).then((answered) => {
      idle = answered ? idle + 1 : 0;
      if (idle < 2 || mountedBooths > 0 || startsSent !== asked) return;
      dropClaim();
      endElsewhere();
      const letGo = letGoLeftTake;
      letGoLeftTake = null;
      letGo?.();
    });
  }, POLL_MS);
};
const watchClaim = (daw: DawClient): void => {
  if (claimWatch?.daw === daw) return;
  claimWatch?.off();
  const ask = () => {
    if (recordingElsewhere !== null) void endElsewhereIfIdle(daw);
    if (appTakeRunning && mountedBooths === 0) void dropClaimIfIdle(daw);
  };
  const offTransport = daw.subscribeTransport?.((transport) => {
    if (!transport.recording) ask();
  });
  // A DAW that answers again after a quiet: the stop it pushed meanwhile was no answer (#3770). Only the change back is acted on, not every picture:
  // asking sends one too.
  let quiet = false;
  const offCapabilities = daw.subscribeCapabilities?.((picture) => {
    const back = quiet && picture.reachable;
    quiet = !picture.reachable;
    if (back) ask();
  });
  claimWatch = {
    daw,
    off: () => {
      offTransport?.();
      offCapabilities?.();
    },
  };
};
const NOT_RECORDING_AFTER_ALL = (daw: DawKind | undefined) => `${recorderNameCapital(daw)} is not recording now.`;
export const CALLED_OFF_NOT_STARTED = 'The take you called off did not start.';
export const CALLED_OFF_STOPPED = (daw: DawKind | undefined) =>
  `${recorderNameCapital(daw)} had started the take you called off, so the Booth stopped it. The short recording is kept in ${recorderName(daw)}.`;
const now = (): number => Date.now();
/** How long after a start of unknown outcome a Stop press on a followed take still asks the host to stop it. */
const UNCONFIRMED_MS = 60_000;
/** The topic of "Recording just started": gone once the take it is about has stopped. */
const START_GUARD_TOPIC = 'daw-start-guard';
/** Whether `since` (a time on `now()`'s clock) is less than `ms` ago. A clock set back makes the span negative: the window is over, not open for as long as it was set back. */
const within = (since: number, ms: number): boolean => {
  const span = now() - since;
  return span >= 0 && span < ms;
};
// Open for START_GUARD_MS after a take starts: a stop pressed inside it is ignored. Module-level, as the take outlives a Booth.
const justStarted = createQuietWindow(START_GUARD_MS);
/** How long after a stop a "not recording" from the DAW is taken for that stop's own, heard late. */
const OWN_STOP_TAIL_MS = 5000;
// The last stop of a take, on `now()`'s clock: when its press was made, when it was answered (Record replaced Stop then) and how it was made. A press
// of Record that is the second half of it is ignored, so a stopped take never restarts by a double press (#3633); any other starts (#5027).
// `end`: the take ended with no press of the narrator's (the chapter's last word, a cold read that ended, the leave question's stop); `daw`: the DAW ended it.
type StopPress = { at: number; by: 'click' | 'key' | 'daw' | 'end' };
/** A take that ended without a press on Stop: what is pressed next may have been aimed at Stop, so only time can tell (UI review of #5028). */
const endedByItself = (by: StopPress['by']) => by === 'daw' || by === 'end';
let lastStop: (StopPress & { answeredAt: number }) | null = null;
/** The stop a press being handled now asks for; a key, a pedal or anything without a DOM event counts as a key. Read before any await. */
const stopPressNow = (): StopPress => ({ at: now() - pressAgeMs(), by: handledPress()?.click ? 'click' : 'key' });
/** A stop noted with no press being handled ended by itself. */
const notedStop = (): StopPress => (handledPress() ? stopPressNow() : { at: now(), by: 'end' });
// The host's take is one: a start answered late by an abandoned press (a Booth left, a chapter changed, a press given up on) must stop only a take
// that press began. `startsSent` numbers each start asked of the DAW; `runningStart` is the newest start that answered and runs. A late answer of an
// older start finds a newer one running and stops nothing (the DAW would have refused the older one), so it never ends the take that Booth began (#3320).
let startsSent = 0;
let runningStart = 0;
// The host's word of its take is taken once a page: at load, or by the Booth for a start that was still out then. After that a chapter the host
// still names can be a take that ended unheard (the DAW crashed), and a take read now would be the narrator's.
let hostTakeSeen = false;
/** The page's load saw the host name a take, whether or not it is claimed. */
export const noteHostTake = (): void => {
  hostTakeSeen = true;
};
/** The host says it is recording `chapterId` with a take this app started: a page that was reloaded takes the claim back, so the take is stopped here (#4769).
 * `daw` is watched for the take's end, for a page that opens no Booth (the Companion): without it the claim would outlive a take stopped in the DAW. */
export const claimHostTake = (chapterId: string, project: string | undefined, daw: DawClient): void => {
  hostTakeSeen = true;
  appTakeRunning = true;
  appTakeChapterId = chapterId;
  startedChapter = chapterId;
  appTakeProject = project;
  claimChanged();
  watchClaim(daw);
  pollLeftTake();
};
/** Forgets a take the app started; for tests that share the module. */
export const forgetAppTake = (): void => {
  window.clearInterval(leftPoll);
  letGoLeftTake = null;
  claimWatch?.off();
  claimWatch = null;
  mountedBooths = 0;
  startsSent = 0;
  runningStart = 0;
  appTakeRunning = false;
  appTakeChapterId = undefined;
  appTakeRunWritten = false;
  recordingElsewhere = null;
  startedChapter = undefined;
  hostTakeSeen = false;
  justStarted.reset();
  lastStop = null;
  forgetEchoClicks();
  endCalledOff();
};
/** Lets the next Stop through as if the start guard had passed; for tests that start and stop at once. */
export const skipStartGuard = (): void => {
  justStarted.reset();
  lastStop = null;
  forgetEchoClicks();
};

export function useRecordControl({
  chapterId,
  notify,
  onBlocked,
  onStopped,
  onStarted,
}: {
  chapterId: string;
  notify: (sentence: string, topic?: string) => void;
  /** A press that did not start a take, and why; absent, the sentence is said as a message. */
  onBlocked?: (block: RecordBlock) => void;
  /** A DAW (not the app's own recorder) stopped the take on a press: its answer, with the undo points it left. Awaited before the take reads as stopped. */
  onStopped?: (result: DawResult) => void | Promise<void>;
  /** A take started: the answer, with `position` where it began when the DAW says. Called before the take reads as recording. */
  onStarted?: (result: DawRecordStart) => void;
}): RecordControlState {
  const daw = usePort('daw');
  const system = usePort('system');
  const teleprompter = usePort('teleprompter');
  const tracks = usePort('tracks');
  const trackLive = useChapterTrackState({ items: false }).live;
  const following = trackLive.following;
  const unchecked = uncheckedList(trackLive);
  const noun = destinationFor(useVoiceLayout()).noun;
  const recorder = usePort('recording');
  const [capabilities, setCapabilities] = useState<DawCapabilities | null>(null);
  const [project, setProject] = useState<DawProjectState | null>(null);
  const [match, setMatch] = useState<{
    chapterId: string;
    tracks: ChapterRecordState['tracks'];
    message: string;
    status: ReadAloudReaperStatus;
    armedCount?: number;
    /** The DAW itself answered that it is not recording: newer than a play state that still says it is. */
    idle: boolean;
  } | null>(null);
  const [recording, setRecording] = useState(false);
  // False from the moment the DAW goes quiet until a read of its transport answers: the project's play state kept from before says nothing of what it does now.
  const [projectHeard, setProjectHeard] = useState(true);
  const [projectAsk, setProjectAsk] = useState(0);
  // The last read of the transport failed: `project` is then what was last heard, or null; a page that waits for it must not wait for ever.
  const [projectFailed, setProjectFailed] = useState(false);
  // Which read of the link and of the chapter's lane answered last: `readSeq` numbers the reads as they start, so an answer can be told from one begun before an event.
  const readSeq = useRef(0);
  const [matchSeq, setMatchSeq] = useState(0);
  const [linkSeq, setLinkSeq] = useState(0);
  const [refused, setRefused] = useState<{ chapterId: string; sentence: string } | null>(null);
  const busy = useRef(false);
  // The press now out and its `current`: one the narrator left behind before the DAW had its start gives way to a new press.
  const pressNumber = useRef(0);
  const pressCurrent = useRef<(() => boolean) | undefined>(undefined);
  const overlay = useOverlay();
  const held = useHeldToast(overlay);
  // A start whose outcome is not known (#4355). A take followed soon after may be it, so a Stop press then asks the host, which refuses to stop
  // one the app did not start; only an accepted stop makes it the app's.
  const unanswered = useRef<{ chapterId: string; at: number } | null>(null);
  const [starting, setStarting] = useState(false);
  const [stopPending, setStopPending] = useState(false);
  const calledOffElsewhere = useSyncExternalStore(subscribeCalledOff, calledOffOut) && !starting;
  const sent = useRef(false);
  // The press now out, so a leave can wait for it; and whether this control is still on a page (a start that lands after it is gone is stopped).
  const inflight = useRef<Promise<boolean> | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    mountedBooths += 1;
    claimChanged();
    watchClaim(daw);
    return () => {
      alive.current = false;
      mountedBooths = Math.max(0, mountedBooths - 1);
      claimChanged();
      pollLeftTake();
    };
  }, [daw]);
  const readsTracks = !!capabilities?.capabilities.track_state?.available;

  // Read on open, on refresh() and checkAgain(), when the window is focused again, and on a timer while Record cannot start or the last read
  // failed; kept current by daw_capabilities_changed. An event that arrives while a read is out wins: that read is dropped as stale.
  const [reads, setReads] = useState(0);
  // A Check again that waits to be answered: the reads it started, gathered by the effects that send them. The timer and the window's focus
  // ask nothing meanwhile, so a read slower than their pace is not replaced by the next before it can be heard.
  const asking = useRef<Promise<unknown>[] | null>(null);
  const checkOut = useRef(false);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const events = useRef(0);
  // Whether the DAW answered the last time it was heard, kept apart from state so a transport event in the same tick sees it.
  const reachableRef = useRef<boolean | null>(null);
  // Set when a take ended because the DAW went quiet: the next time it answers, the narrator is told what became of the take.
  const lostTake = useRef<'app' | 'daw' | null>(null);
  // What `endConfirmed` answers: set where a take ends, so the leave guard can tell a take the DAW ended from a DAW that went quiet. Null (a stop of ours) is confirmed.
  const endCheck = useRef<Promise<boolean> | null>(null);
  const endOpen = useRef(false);
  const endConfirmed = useCallback(() => (endOpen.current ? (endCheck.current ?? Promise.resolve(true)) : Promise.resolve(true)), []);
  // True from the moment a take is seen to end until a read says the DAW answers: a take that ended with the DAW quiet, or not yet known to be answering, may
  // still be recording, so leaving is not silently allowed on `recording` being false alone (`endUnconfirmed`, read by the leave guard).
  const endUnconfirmed = useCallback(() => endOpen.current, []);
  const markEnd = (read: Promise<void>) => {
    endOpen.current = true;
    const check: Promise<boolean> = read.then(() => {
      const answering = reachableRef.current !== false;
      if (endCheck.current === check) endOpen.current = !answering;
      if (answering && !recordingRef.current) setStartedInDaw(false);
      return answering;
    });
    endCheck.current = check;
  };
  const notifyRef = useRef(notify);
  notifyRef.current = notify;
  const blockedRef = useRef(onBlocked);
  blockedRef.current = onBlocked;
  const block = (blocked: RecordBlock) => (blockedRef.current ? blockedRef.current(blocked) : notifyRef.current(blocked.reason));
  // A take the recorder ended by itself (the microphone unplugged, the disk full): its own sentence says why, read when the end is heard.
  const recorderRef = useRef(recorder);
  recorderRef.current = recorder;
  const announceEnd = (name: DawKind | undefined, byDaw: boolean) => {
    // A take the narrator was told to stop in the DAW ended as told: nothing unexpected happened.
    if (byDaw) return void notifyRef.current(takeEndedIn(recorderName(name)), TAKE_TOPIC);
    if (!recordsInApp(name)) return void notifyRef.current(stoppedInDaw(name), TAKE_TOPIC);
    void recorderRef.current
      .recorderState()
      .then((state) => state.message)
      .catch(() => '')
      .then((why) => notifyRef.current(stoppedInDaw(name, why), TAKE_TOPIC));
  };
  // A later picture that says the DAW answers while no take runs here settles a take whose end was not known to be with the DAW answering (it went quiet and
  // came back): nothing is left to stop, so leaving is silent again.
  const answeringAgain = (next: DawCapabilities) => {
    if (next.reachable && !recordingRef.current) {
      endOpen.current = false;
      setStartedInDaw(false);
    }
  };
  const hearAgain = (next: DawCapabilities) => {
    if (next.reachable && lostTake.current) {
      const byDaw = lostTake.current === 'daw';
      lostTake.current = null;
      notifyRef.current(backInDaw(next.daw, byDaw), TAKE_TOPIC);
    }
  };
  useEffect(() => {
    let current = true;
    const unsubscribe = daw.subscribeCapabilities?.((next) => {
      events.current += 1;
      if (!current) return;
      reachableRef.current = next.reachable;
      answeringAgain(next);
      hearAgain(next);
      setCapabilities(next);
      setReadFailed(false);
      setCheckedAt(Date.now());
    });
    return () => {
      current = false;
      unsubscribe?.();
    };
  }, [daw]);
  useEffect(() => {
    let current = true;
    const heard = events.current;
    const sent = daw.capabilities();
    asking.current?.push(sent);
    sent
      .then((c) => {
        if (!current || heard !== events.current) return;
        reachableRef.current = c.reachable;
        answeringAgain(c);
        hearAgain(c);
        setCapabilities(c);
        setReadFailed(false);
        setCheckedAt(Date.now());
      })
      // The last picture stays, marked as not current: the narrator is told the Booth cannot tell, never shown a stale answer as fact.
      .catch(() => {
        if (!current || heard !== events.current) return;
        reachableRef.current = false;
        setReadFailed(true);
      });
    return () => {
      current = false;
    };
  }, [daw, reads]);
  const refresh = useCallback(() => setReads((n) => n + 1), []);

  // The link facts the setup steps and the wrong-project refusal read, re-read with every capability read and when the DAW's reachability changes.
  const [link, setLink] = useState<{ facts: RecordSetupFacts; open: OpenProject; failed: boolean; loaded: boolean }>({
    facts: { dawFileLinked: false, launcherPath: '' },
    open: 'unknown',
    failed: false,
    loaded: false,
  });
  const reachable = capabilities?.reachable;
  useEffect(() => {
    let live = true;
    const mine = ++readSeq.current;
    const read = system
      .bootstrap()
      .then((data) => {
        if (!live) return;
        bookFolder = data.projectFolder;
        // A take read as the DAW's own that the host then says is this app's (a page reloaded while its start was still out).
        // Never for a page that has started a take of its own, or has heard the host's word already (`noteHostTake`).
        if (data.takeChapterId === chapterId && startedInDawRef.current && !hostTakeSeen && startedChapter === undefined) {
          claimHostTake(chapterId, data.projectFolder, daw);
          setStartedInDaw(false);
        }
        setLinkSeq(mine);
        const facts = { dawFileLinked: data.dawFileLinked, launcherPath: data.runtime.Reaper?.launcherPath ?? '' };
        // The host reports "does not match" as false while nothing is linked or the DAW is silent: only a linked, heard DAW that disagrees is a refusal.
        const open: OpenProject = !data.dawFileLinked || !data.dawReachable ? 'unknown' : data.dawProjectMatches ? 'same' : 'different';
        setLink({ facts, open, failed: false, loaded: true });
      })
      // A failed read keeps what was last heard and says it failed: it never turns a linked project into "not linked" or a refusal.
      .catch(() => {
        if (!live) return;
        setLinkSeq(mine);
        setLink((last) => ({ ...last, failed: true, loaded: true }));
        // What a waiting Check again reads as a read that could not be made.
        return { status: 'unavailable' };
      });
    asking.current?.push(read);
    return () => {
      live = false;
    };
  }, [system, daw, reads, reachable, chapterId]);
  // Record is refused for the chapter's own track, or by a take running in the DAW that this app did not start: a notice is up for something the
  // narrator fixes in the DAW, so it is read again on the timer as well.
  // The app's own take, still running in the DAW after the Booth was left and opened again, is taken back; any other take is "elsewhere".
  // The app's own recorder's take is always the app's: nothing else starts one, so a take it reports when the Booth opens is taken back too.
  // Only then: a take this window started and ended is over, whatever the project state it has not yet re-read still says.
  const inApp = recordsInApp(capabilities?.daw);
  const recordedHere = useRef(false);
  // A quiet DAW's take is not adopted back meanwhile. Only the app's own recorder is taken back on its word alone: a DAW's take, the app's own claim on it included,
  // goes through the same lane and project read as any take the DAW holds (`heldHere`).
  const answering = capabilities?.reachable !== false;
  const adopt = !recording && !calledOffElsewhere && answering && projectHeard && inApp && !recordedHere.current && project?.playState === 'recording';
  const wasRecording = useRef(false);
  // In this order: a take that just ended clears the flag before the next effect asks whether to take one back.
  useEffect(() => {
    if (recording) {
      // The chapter the take began in, claimed by the first page that records it (#3712); a claim on the take itself is only a press's (`appTakeRunning`).
      appTakeChapterId ??= chapterId;
      recordedHere.current = true;
      // This page follows the take now, and ends what goes with it itself.
      letGoLeftTake = null;
      // Told as soon as the take is on screen: the host's close guard is armed from the claim, not from whatever renders the app next (#4769).
      // Not from the press itself, whose sync render would run before `recording` is set.
      claimChanged();
    }
    wasRecording.current = recording;
  }, [recording, chapterId]);
  useEffect(() => {
    // Read here, after the effect above has run: a take that just ended has cleared its flag by now.
    if (!recording && !calledOffOut() && answering && projectHeard && inApp && !recordedHere.current && project?.playState === 'recording') {
      heardRecording.current = true;
      endCheck.current = null;
      endOpen.current = false;
      setRecording(true);
    }
  }, [recording, project?.playState, inApp, answering, projectHeard]);
  // A page that reads the DAW as not recording, while it records nothing itself, holds no take: a claim left by a take that ended with no page to see it is stale, and would
  // write off the next take this page adopts as another chapter's (#3712).
  useEffect(() => {
    if (!recording && !appTakeRunning && project?.playState && project.playState !== 'recording') {
      appTakeChapterId = undefined;
      appTakeRunWritten = false;
    }
  }, [recording, project?.playState]);
  // A take the DAW holds that this app neither pressed nor can claim: the narrator pressed Record in the DAW itself (#3666). It is the Booth's running take
  // when the linked project is the open one and the chapter's lane is the one armed (the host answers `recording_here`), as the reads above (`link`, `match`) say
  // once they have been made after the take was seen (`readSeq`); any other is "elsewhere". Nothing but this app starts a take of its own recorder.
  // A press in flight owns the transport events of its own start, so it is never taken for a take of the DAW's.
  // Nor is the play state a quiet DAW left behind (`answering`): an answer about the transport is heard and, while the DAW is quiet, unheard again by the
  // effect below, and without this each such answer read as a held take and then not, asked the DAW again, and that answer began the next turn (#3840).
  const heldInDaw = !recording && !adopt && !inApp && !starting && !calledOffElsewhere && answering && projectHeard && project?.playState === 'recording';
  const [startedInDaw, setStartedInDaw] = useState(false);
  const startedInDawRef = useRef(false);
  startedInDawRef.current = startedInDaw;
  const wasHeld = useRef(false);
  const heldSeq = useRef(0);
  // Set in the render that first sees the take, not in an effect after it: a read made before the take says nothing of it, and not for one committed render.
  const heldSeen = useRef(false);
  if (heldInDaw !== heldSeen.current) {
    heldSeen.current = heldInDaw;
    if (heldInDaw) heldSeq.current = readSeq.current;
  }
  useEffect(() => {
    if (heldInDaw && !wasHeld.current) {
      // Asked now, not at the next poll.
      setReads((n) => n + 1);
    } else if (!heldInDaw && wasHeld.current) setReads((n) => n + 1);
    wasHeld.current = heldInDaw;
  }, [heldInDaw]);
  const read = heldSeq.current < matchSeq && heldSeq.current < linkSeq;
  // Not decided until the DAW has been heard once (what it reads is not known before), nor before the reads that follow the take have answered.
  const undecided = heldInDaw && (readsTracks || !capabilities || capabilities.reachable === false) && !read;
  // A take the Booth stopped following (another lane, another project) is followed again once the linked project and this chapter's lane answer that it is this chapter's: the
  // Booth stopped listening, the take did not end. `stoppedListening` says so until the take is followed again or the DAW stops recording.
  const [stoppedListening, setStoppedListening] = useState(false);
  const heldHere = heldInDaw && read && match?.chapterId === chapterId && match.status === 'recording_here' && link.open === 'same';
  useEffect(() => {
    if (stoppedListening && (recording || (project !== null && project.playState !== 'recording'))) setStoppedListening(false);
  }, [stoppedListening, recording, project]);
  // Who started the take is kept until its end is confirmed: a DAW that went quiet after the take ended may still be recording, and it is still not the app's to stop.
  useEffect(() => {
    if (!recording && !endOpen.current) setStartedInDaw(false);
  }, [recording]);
  // The play state comes with the heartbeat, which can be a beat behind: right after a Stop it still says `recording`. The lane read asks
  // the DAW itself, after the take was seen, so its "not recording" wins and there is no take to follow or to name (#5019).
  const dawIdle = heldInDaw && read && match?.chapterId === chapterId && match.idle;
  const takeElsewhere = heldInDaw && !undecided && !heldHere && !dawIdle;
  // The claim is over only on a positive answer for its own chapter: the DAW, asked after the take was seen, says the take is on another lane or in another project. A read that
  // failed or said nothing, a quiet DAW, or another chapter's page looking at the take, is no answer, and the claim stays.
  const saysElsewhere =
    heldInDaw && read && !link.failed && ((match?.chapterId === chapterId && match.status === 'recording_elsewhere') || link.open === 'different');
  useEffect(() => {
    if (saysElsewhere && appTakeChapterId === chapterId) releaseToElsewhere();
  }, [saysElsewhere, chapterId]);
  const adoptedSeq = useRef(0);
  const projectRef = useRef(project);
  projectRef.current = project;
  useEffect(() => {
    if (!heldHere) return;
    heardRecording.current = true;
    endCheck.current = null;
    endOpen.current = false;
    adoptedSeq.current = readSeq.current;
    // A take is running: what an earlier press said about its start (that it could not tell, say) is over. A start the DAW never
    // confirmed is not claimed here: the host's stop went behind it, so a take seen now is not one the app can stop (#4355).
    setRefused(null);
    // The app's own claim on a take that is on this chapter's lane in the linked project (a Booth left and opened again, a DAW that went quiet and came back): it is
    // still the app's. Any other take, claim or not, is the DAW's.
    if (appTakeRunning) {
      recordingRef.current = true;
      setStartedInDaw(false);
      setRecording(true);
      return;
    }
    setStartedInDaw(true);
    // A press aimed at Record as the narrator started the take in the DAW must not end it: the same short guard as after a start of the app's.
    justStarted.start();
    // Where the take began, as a press's answer gives it: the roll and the passage map count from there: the transport event's position when there was one. A take
    // found already running has no known start: the DAW's play position is where it is now, and the clock counts from here.
    const position = seenStart.current ?? projectRef.current?.playPosition;
    startedRef.current?.({ ok: true, changed: false, undoSteps: 0, message: '', ...(position === undefined ? {} : { position }) });
    recordingRef.current = true;
    setRecording(true);
  }, [heldHere, chapterId]);
  // Presses kept until it is known what the DAW is recording (`toggle`). Declared after the adoption above, so a press woken here sees the
  // take as followed.
  const awaitingDaw = useRef(new Set<() => void>());
  const [askingDaw, setAskingDaw] = useState(false);
  const wakePresses = useCallback(() => {
    awaitingDaw.current.forEach((wake) => wake());
    awaitingDaw.current.clear();
  }, []);
  useEffect(() => {
    if (!undecided) wakePresses();
  });
  useEffect(() => wakePresses, [wakePresses]);
  // The take the Booth follows is read again with every read (the timer while it runs): once the DAW records another track or has another project open the
  // take is not the chapter's any more, and the Booth stops following it, with one sentence. The DAW goes on recording; nothing is sent to it.
  useEffect(() => {
    if (!recording || !startedInDaw || matchSeq <= adoptedSeq.current || linkSeq <= adoptedSeq.current) return;
    const otherProject = link.open === 'different';
    const otherTrack = match?.chapterId === chapterId && match.status === 'recording_elsewhere';
    if (!otherProject && !otherTrack) return;
    heardRecording.current = false;
    recordingRef.current = false;
    setStoppedListening(true);
    setRecording(false);
    notifyRef.current(
      `${recorderNameCapital(capabilitiesRef.current?.daw)} ${otherProject ? 'has another project open' : 'is recording another track'} now, so the Booth stopped listening.`,
      STOPPED_LISTENING_TOPIC,
    );
  }, [recording, startedInDaw, match, matchSeq, link, linkSeq, chapterId]);
  useEffect(() => {
    if (recording) return;
    overlay.dismissTopic(HELD_TOPIC);
    overlay.dismissTopic(START_GUARD_TOPIC);
  }, [recording, overlay]);
  // The sentence that the Booth stopped listening stays up while it has stopped, and goes when the take is followed again or the DAW stops recording.
  useEffect(() => {
    if (!stoppedListening) overlay.dismissTopic(STOPPED_LISTENING_TOPIC);
  }, [stoppedListening, overlay]);
  // Leaving the Booth takes its messages about a take and a refused Record with it: they would follow the narrator to the next page.
  useEffect(
    () => () => {
      overlay.dismissTopic(HELD_TOPIC);
      overlay.dismissTopic(STOPPED_LISTENING_TOPIC);
      overlay.dismissTopic(RECORD_BLOCKED_TOPIC);
    },
    [overlay],
  );
  const refusedForChapter =
    takeElsewhere || (match?.chapterId === chapterId && (match.tracks === 'unlinked' || match.tracks === 'several' || match.tracks === 'missing'));
  const unready = !capabilities || !!capabilities.capabilities.record?.available === false || readFailed || refusedForChapter || link.open === 'different';
  // A change of the DAW's track list (another project, a track added or removed: `daw_tracks_changed`) is read on the next idle second: held while a take or a press runs
  // and read after, so it is not lost (during a take the 4 s timer reads too). The flag is a ref, so the effect below restarting does not drop it.
  const listChanged = useRef(false);
  const followingRef = useRef(following);
  followingRef.current = following;
  useEffect(() => {
    let since = 0;
    const again = () => {
      if (checkOut.current) return;
      since = 0;
      listChanged.current = false;
      setReads((n) => n + 1);
    };
    const onVisible = () => document.visibilityState === 'visible' && again();
    window.addEventListener('focus', again);
    document.addEventListener('visibilitychange', onVisible);
    // One tick a second counts toward the timer, so `following` changing its length (a first read that carries a revision, a failed one) never restarts the count.
    const timer = window.setInterval(() => {
      since += 1000;
      const quick = unready || recording || projectFailed || undecided || dawIdle;
      const limit = quick ? POLL_MS : followingRef.current ? READY_FOLLOWING_POLL_MS : READY_POLL_MS;
      const idle = !recordingRef.current && !busy.current;
      if (since >= limit || (idle && listChanged.current)) again();
    }, 1000);
    return () => {
      window.removeEventListener('focus', again);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [unready, recording, projectFailed, undecided, dawIdle]);
  useEffect(
    () =>
      tracks.subscribeTracksChanged(() => {
        listChanged.current = true;
      }),
    [tracks],
  );

  // The take is heard to have ended (the narrator's stop in the DAW, a quiet DAW): said once the DAW is asked whether it answers. A stopped transport is
  // also what a DAW that went quiet leaves behind, and the heartbeat has not been missed yet: ask whether it answers now before the end is believed
  // (`endConfirmed`), and before saying what became of the take.
  // The sentence for an end heard during a stop the app is sending: said if that stop did not go through, dropped if it did (`appStop`).
  const heldSay = useRef<(() => void) | null>(null);
  const announceTakeEnd = (hold = false) => {
    const daw_ = capabilitiesRef.current?.daw;
    // Whether it was the DAW's own take, asked now: the flag is cleared once the take reads as over.
    const byDaw = startedInDawRef.current;
    const read = daw
      .capabilities()
      .then((c) => {
        reachableRef.current = c.reachable;
      })
      .catch(() => {
        reachableRef.current = false;
      });
    // Whether the end is believed is asked at once, held or not: the leave guard reads it (`endUnconfirmed`).
    markEnd(read);
    const byHeader = leftStop;
    const say = () =>
      void read.then(async () => {
        if (reachableRef.current === false) lostTake.current = byDaw ? 'daw' : 'app';
        if (reachableRef.current === false) notifyRef.current(lostInDaw(daw_), TAKE_TOPIC);
        else {
          // The DAW answers and the take is over: the app's claim on it ends too (a quiet DAW keeps it, its take may still run), unless another take began meanwhile:
          // this is the late confirmation of the one before it.
          if (!recordingRef.current) {
            // A Booth that is gone has no say: the DAW is asked again, and the claim goes only if no Booth is open and the DAW still does not record (a Booth opened since may have pressed a take).
            if (alive.current) dropClaim();
            else void dropClaimIfIdle(daw);
          }
          if (!(await byHeader)) announceEnd(daw_, byDaw);
        }
      });
    // A stop the app is sending: the take ended all the same, but saying so waits until it answers (`appStop`).
    if (hold) heldSay.current = say;
    else say();
  };
  const announceTakeEndRef = useRef(announceTakeEnd);
  announceTakeEndRef.current = announceTakeEnd;
  // A take the narrator stopped in the DAW itself ends here too, once the DAW has been heard recording: the transport is pushed only on
  // a change, so the stopped state the subscription hears first, from before the take started, is not taken for its end.
  const heardRecording = useRef(false);
  // The DAW answered a stop: the play state read before it is over, ahead of the next event or read (the REC pill and a new press go by it).
  const forgetRecording = useCallback((): void => setProject((last) => (last?.playState === 'recording' ? { ...last, playState: 'stopped' } : last)), []);
  const markStopped = useCallback(
    (press: StopPress = notedStop()): void => {
      forgetRecording();
      // The end that follows the narrator's own Stop (the cold read's flag going off) is that stop: its press keeps saying how it was made.
      if (press.by === 'end' && lastStop && !endedByItself(lastStop.by) && now() - lastStop.answeredAt < STOP_GUARD_MS) return;
      lastStop = { ...press, answeredAt: now() };
    },
    [forgetRecording],
  );
  // Stops the app itself sent outside a press and has not seen answered (`appStop`): their transport event is not the narrator's, nor a take that ended.
  const appStops = useRef(0);
  const appStopReleases = useRef(new Set<() => void>());
  // An end the transport pushed during such a stop, to be heard if that stop failed; and the function that hears an end.
  useEffect(() => {
    if (!recording) {
      heardRecording.current = false;
      return;
    }
    const unsubscribe = daw.subscribeTransport?.((transport) => {
      if (transport.recording) heardRecording.current = true;
      // A press is being answered: the stop it asks for pushes this very event before its own answer, and that is the narrator's Stop, not a take that ended.
      else if (heardRecording.current && !busy.current) {
        heardRecording.current = false;
        setRecording(false);
        // The DAW ended the take: a pedal stop that reaches both the DAW and the app is one stop, so the press after it is not a new take (#4261).
        markStopped({ at: now(), by: 'daw' });
        announceTakeEndRef.current(appStops.current > 0);
      }
    });
    return unsubscribe;
  }, [daw, recording, notify, capabilities?.daw, markStopped]);

  // The transport is pushed only on a change, so one lost event would leave the REC pill wrong for ever. While a take runs the project's
  // play state is read on a timer too: a DAW that says it is not recording twice running after having said it was (or three times, for a
  // take whose start and stop were both missed) ends the take here, in the same sentence as the event would have. Never on one read: a
  // false one would drop a take the DAW goes on recording (#4266).
  useEffect(() => {
    if (!recording) return;
    let current = true;
    let misses = 0;
    let failures = 0;
    const timer = window.setInterval(() => {
      daw
        .projectState()
        .then((state) => {
          if (!current) return;
          failures = 0;
          if (state.playState === 'recording') {
            heardRecording.current = true;
            misses = 0;
            return;
          }
          misses += 1;
          if (misses >= (heardRecording.current ? 2 : 3)) {
            heardRecording.current = false;
            setRecording(false);
            // No stop window here: the poll finds an end seconds after it happened (or when the transport event was lost), so a press now is not the echo of that stop (#4261).
            announceTakeEndRef.current(appStops.current > 0);
          }
        })
        // The take stays: a read that fails says nothing about it. Said once, after three in a row, so a narrator is not left trusting a pill nothing can vouch for.
        .catch(() => {
          failures += 1;
          if (current && failures === 3) {
            notify(`Can't tell whether ${recorderName(capabilitiesRef.current?.daw)} is still recording. Check it there before you rely on this take.`);
          }
        });
    }, POLL_MS);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [daw, recording, notify]);

  // The DAW answered that it does not record: a claim on a take that was kept through a quiet DAW is dropped (a take that ended while it was quiet is over),
  // so the next take in the DAW is the DAW's and is followed only on this chapter's lane. Not while a press is out or a take runs here.
  const dawAnswersStopped = () => {
    if (!recordingRef.current && !busy.current && reachableRef.current === true) dropClaim();
  };
  // Where the DAW's take began, as its transport event said it: the play head a later read finds has moved on.
  const transportRecording = useRef(false);
  // How many times the transport has said the DAW is not recording: a press kept for a take the DAW holds must not start one after that
  // take is stopped there (#5019).
  const dawStops = useRef(0);
  const seenStart = useRef<number | undefined>(undefined);
  // The transport is pushed on a change: a take the narrator starts or stops in the DAW itself is heard here at once, not at the next read.
  useEffect(
    () =>
      daw.subscribeTransport?.((transport) => {
        setProjectHeard(true);
        if (transport.recording && !transportRecording.current) seenStart.current = transport.position;
        if (!transport.recording) {
          dawStops.current += 1;
          seenStart.current = undefined;
          dawAnswersStopped();
        }
        transportRecording.current = transport.recording;
        const playState = transport.recording ? 'recording' : transport.playing ? 'playing' : 'stopped';
        // Heard even when no read of the project has answered (it failed, or is out): the take is seen now, not at the next poll.
        setProject((last) =>
          last
            ? { ...last, playState, ...(transport.position === undefined ? {} : { playPosition: transport.position }) }
            : { savedAt: null, unsavedChanges: false, playState, playPosition: transport.position ?? 0 },
        );
      }),
    [daw],
  );
  // Back from a quiet: the transport is asked at once, and nothing is adopted from the play state kept from before.
  useEffect(() => {
    if (capabilities?.reachable === false) setProjectHeard(false);
    else if (!projectHeard) setProjectAsk((n) => n + 1);
  }, [capabilities?.reachable, projectHeard]);

  // A take started in the DAW right after a stop may never be pushed: between two of its beats the DAW went from recording to recording (#5029).
  const ran = useRef(false);
  useEffect(() => {
    if (recording) {
      ran.current = true;
      return;
    }
    if (!ran.current) return;
    ran.current = false;
    const timer = window.setTimeout(() => setProjectAsk((n) => n + 1), AFTER_STOP_READ_MS);
    return () => window.clearTimeout(timer);
  }, [recording]);

  // Read with every capability read too (focus, Check again, the timer), so what the DAW last saved is never older than the window's last focus.
  useEffect(() => {
    let current = true;
    const sent = daw.projectState();
    asking.current?.push(sent);
    sent
      // A failed read keeps the last answer: the saved time is a note beside the take, and the notice about a quiet DAW is the capability read's.
      .then((state) => {
        if (!current) return;
        setProject(state);
        setProjectFailed(false);
        setProjectHeard(true);
        if (state.playState !== 'recording') dawAnswersStopped();
      })
      .catch(() => {
        if (!current) return;
        setProject((last) => last);
        setProjectFailed(true);
      });
    return () => {
      current = false;
    };
  }, [daw, recording, reads, projectAsk]);

  // The chapter's lane, read through useOrderedDawRead: a slow answer is shown (#3647); another chapter or setup, or a take starting or
  // ending, drops the reads out, as what was asked before says nothing of now (#4365).
  const askLane = useOrderedDawRead<Awaited<ReturnType<typeof teleprompter.readAloudReaperState>>>([teleprompter, chapterId, readsTracks, recording]);
  useEffect(() => {
    if (!readsTracks) {
      // What the DAW last said about this chapter is not kept once the setup stops reading tracks (the DAW stopped answering, or this setup
      // has none): the chip and the gate must not name a cause that was true before.
      setMatch(null);
      return;
    }
    const mine = ++readSeq.current;
    return askLane(
      () => {
        const read = teleprompter.readAloudReaperState(chapterId);
        asking.current?.push(read);
        return read;
      },
      (state) => {
        setMatchSeq(mine);
        // A failed read leaves the tracks unknown, as before the first read: Record then says what the host says at the press.
        if (!state) return setMatch(null);
        const { status, reason, message, armedCount } = state;
        // `unavailable` and `no_link` are answered without asking the DAW, so their `recording: false` says nothing.
        const idle = !state.recording && status !== 'unavailable' && status !== 'no_link';
        setMatch({ chapterId, message, tracks: tracksOf(status, reason), status, idle, ...(armedCount === undefined ? {} : { armedCount }) });
      },
    );
  }, [teleprompter, chapterId, readsTracks, reads, recording, askLane]);

  // Declared after every effect that reads, so the reads of this `reads` are all gathered by now. An answer can start another read (the link facts
  // when the DAW's reachability changes), so it waits until no more are gathered. It is given after the render that draws them.
  const [drawn, setDrawn] = useState<{ outcome: CheckOutcome; resolve: (outcome: CheckOutcome) => void }>();
  const waiting = useRef<(outcome: CheckOutcome) => void>(undefined);
  useEffect(() => {
    const sent = asking.current;
    const resolve = waiting.current;
    if (!sent || !resolve) return;
    waiting.current = undefined;
    let done = false;
    const give = (outcome: CheckOutcome) => {
      if (done) return;
      done = true;
      clearTimeout(late);
      setDrawn({ outcome, resolve });
    };
    const late = setTimeout(() => give('late'), CHECK_ANSWER_MS);
    void (async () => {
      let results: PromiseSettledResult<unknown>[] = [];
      while (results.length < sent.length) {
        results = await Promise.allSettled(sent);
        await new Promise((next) => setTimeout(next));
      }
      // The host answers a lane it gave up on as `unavailable`, not as a failed call.
      const failed = results.some((r) => r.status === 'rejected' || (r.value as { status?: string } | undefined)?.status === 'unavailable');
      give(failed ? 'failed' : 'read');
    })();
  }, [reads]);
  useEffect(() => {
    if (!drawn) return;
    asking.current = null;
    checkOut.current = false;
    drawn.resolve(drawn.outcome);
  }, [drawn]);
  const checkAnswered = useCallback(
    () =>
      new Promise<CheckOutcome>((resolve) => {
        waiting.current = resolve;
        asking.current = [];
        checkOut.current = true;
        refresh();
      }),
    [refresh],
  );

  // The DAW reports a take this app did not start (the narrator pressed Record there): a second start would fight it, so Record says so first.
  const base: ChapterRecordState = match?.chapterId === chapterId ? match : { tracks: 'unread', message: '' };
  const notFollowed = takeElsewhere
    ? notFollowedOf(match?.chapterId === chapterId ? match : null, !link.loaded || link.failed || link.facts.dawFileLinked)
    : null;
  const chapter: ChapterRecordState = { ...base, elsewhere: takeElsewhere, notFollowed };
  const found = capabilities ? recordCheck(capabilities, chapter, link.open) : null;
  // The host's "track missing" is judged on the list the page has: while that list cannot be trusted the refusal says so instead (#3416).
  const untold = found?.code === 'track_missing' ? unchecked : null;
  const check = found && untold ? { ...found, reason: uncheckedSentence(untold, noun) } : found;
  const shown = refused?.chapterId === chapterId ? refused.sentence : '';
  // Never read at all: Record is off, not silently on. Read once and quiet since: the last answer stands but is not given as fact.
  const blind = !capabilities && readFailed;
  const quiet = readFailed ? cantTell(capabilities?.daw, checkedAt, Date.now()) : '';
  const reason = check?.reason ?? (shown || quiet);

  const gate: RecordBlock | null = check ? { cause: check.code, reason: check.reason } : blind ? { cause: 'unknown', reason: quiet } : null;
  const undecidedRef = useRef(undecided);
  undecidedRef.current = undecided;
  const gateRef = useRef(gate);
  gateRef.current = gate;
  const capabilitiesRef = useRef(capabilities);
  capabilitiesRef.current = capabilities;
  const recordingRef = useRef(recording);
  recordingRef.current = recording;
  const stoppedRef = useRef(onStopped);
  stoppedRef.current = onStopped;
  const startedRef = useRef(onStarted);
  startedRef.current = onStarted;

  /** Ends a take that started where nobody can see it: the page is gone, or the press had been given up on. A failure is said, because the DAW is still recording. */
  const stopUnseenTake = useCallback(
    (how: 'late' | 'leaving') => {
      // The page may be gone, so a stop that fails is said as an app message: the take is still recording in the DAW. (This stop skips the Booth's own
      // bookkeeping, so a take it kept is not in Undo.)
      const name = recorderName(capabilitiesRef.current?.daw);
      const unstopped = (why: string) => {
        logUi('ui.record', `The late take was not stopped: ${why}`);
        overlay.toast(unseenTakeNotStopped(how, why, name), { tone: 'error' });
        // Still the app's take and no press holds it: claimed, so it can be stopped once the Booth is left (#4533).
        appTakeRunning = true;
        appTakeProject = bookFolder;
        appTakeChapterId = chapterId;
        startedChapter = chapterId;
        recordingElsewhere = null;
        claimChanged();
        pollLeftTake();
      };
      // Bounded for a caller that waits for it; the stop's own answer is heard whenever it comes.
      return limited(
        'recordStop',
        daw.recordStop().then(
          (stopped) => {
            if (!stopped.ok) unstopped(stopped.refused ?? stopped.message);
            return stopped.ok;
          },
          (error: unknown) => {
            unstopped(apiErrorMessage(error));
            return false;
          },
        ),
      );
    },
    [daw, overlay, chapterId],
  );

  /**
   * The answer of a start the press had given up on (`limited`). Another press may have started a take since, and that take is the Booth's:
   * a take running, or a press still asking, is left alone and its own answer decides. Otherwise this one is stopped.
   */
  const stopLateStart = useCallback(
    async (late: DawRecordStart, seq: number, calledOff: boolean) => {
      if (!late.ok) return;
      if (runningStart > seq) return;
      // One the narrator called off is stopped, however it is shown meanwhile.
      if (calledOff) return void stopUnseenTake('late');
      // The newer press's own answer (`done(running)`), not a render's `recording`, which can lag behind it.
      if ((await inflight.current) || recordingRef.current) {
        // A take the DAW seemed to start by itself, running now, is this very start: the app sent it, so it is the app's (the next Stop reaches the DAW).
        if (recordingRef.current && startedInDawRef.current) {
          appTakeRunning = true;
          appTakeProject = bookFolder;
          appTakeChapterId = chapterId;
          startedChapter = chapterId;
          recordingElsewhere = null;
          runningStart = Math.max(runningStart, seq);
          setStartedInDaw(false);
        }
        return;
      }
      logUi('ui.record', 'A take started after its press had given up waiting; stopping it.');
      void stopUnseenTake('late');
    },
    [stopUnseenTake, chapterId],
  );

  // Set by a stop the DAW accepted, so `stop` can say whether its press stopped the take.
  const stopAccepted = useRef(false);
  const echoesStop = useCallback((): boolean => {
    // Silent: the press is the echo of a Stop the narrator just made, whose own answer ("Take saved") is on screen. A sentence for the echo would queue behind it and
    // the check offer and show seconds later, when "just stopped" is no longer true.
    if (recordingRef.current) return false;
    // The second press of a click-through (a click on a control that opened the Booth and has gone) is not a take key either (#4268): nothing stands after the double-click interval.
    if (pressIsClickThrough()) return true;
    const press = handledPress();
    // A held key's repeats are the press already made, however long it is held.
    if (press?.held) return true;
    if (!lastStop) return false;
    const made = now() - pressAgeMs();
    // Made before the stop was answered and handled after it (a busy page): what was pressed was still Stop.
    if (made < lastStop.answeredAt && pressAgeMs() > 0) return true;
    // Nobody pressed Stop, so there is no pair of presses to compare: a press this soon after was aimed at Stop. Said, so it is not ignored in silence.
    if (endedByItself(lastStop.by)) {
      const since = made - lastStop.answeredAt;
      const justEnded = since >= 0 && since < STOP_GUARD_MS;
      if (justEnded) overlay.toast(TAKE_JUST_ENDED, { topic: PRESS_TOPIC, answer: true });
      return justEnded;
    }
    // The second of the double click whose first one was the Stop.
    if (press && press.sinceSequenceBegan !== null && press.sinceSequenceBegan >= now() - lastStop.at - 50) return true;
    // Any other click of the mouse says it is a new one, and starts (#5027).
    if (press?.click) return false;
    // Two key, pedal or finger presses carry nothing to tell them apart but their time. A stop made with the mouse has no second one.
    // A clock set back since the stop puts the press before it: that holds nothing off.
    const apart = made - lastStop.at;
    return lastStop.by !== 'click' && apart >= 0 && apart < ECHO_WINDOW_MS;
  }, [overlay]);
  /** Says a start's outcome is not known. Never "failed": the take may still begin. The app asks until it knows (#5046), so there is nothing to press. */
  const [unsure, setUnsure] = useState<{ chapterId: string; sentence: string } | null>(null);
  const unsureRef = useRef(unsure);
  unsureRef.current = unsure;
  const sayUnconfirmed = useCallback(
    (sentence: string) => {
      setUnsure({ chapterId, sentence });
      held.toast(sentence, { tone: 'error', topic: PRESS_TOPIC });
    },
    [chapterId, held],
  );
  /** Puts what is now true where the "cannot tell" sentence was. */
  const settleUnsure = (sentence: string) => {
    setUnsure(null);
    setRefused(null);
    held.release(PRESS_TOPIC);
    overlay.toast(sentence, { topic: PRESS_TOPIC });
  };
  const settleUnsureRef = useRef(settleUnsure);
  settleUnsureRef.current = settleUnsure;
  const asksDaw = unsure?.chapterId === chapterId && !recording && !starting;
  useReadAgain(asksDaw, async () => {
    const asked = unsureRef.current;
    const answer = await limited('dawAnswer', Promise.all([daw.capabilities(), daw.projectState()]));
    // An answer a newer press or take has overtaken says nothing.
    if (answer.timedOut || !alive.current || !asked || unsureRef.current !== asked || recordingRef.current || busy.current) return;
    const [picture, state] = answer.value;
    if (!picture.reachable) return;
    // A take that runs is read and followed (`heldHere`), as any take the DAW holds, and said once it is (below).
    if (state.playState !== 'recording') settleUnsureRef.current(NOT_RECORDING_AFTER_ALL(picture.daw));
    setReads((n) => n + 1);
    setProjectAsk((n) => n + 1);
  });
  useEffect(() => {
    if (recording && unsureRef.current) settleUnsureRef.current(dawFollowedSentence(recorderNameCapital(capabilitiesRef.current?.daw)));
  }, [recording]);
  const toggle = useCallback(
    async (at?: RecordFrom, how?: { automatic?: boolean; current?: () => boolean; calledOff?: () => boolean }): Promise<boolean> => {
      if (busy.current && (sent.current || !pressCurrent.current || pressCurrent.current())) return false;
      // A start called off on a page that was left is still with the DAW: a second one would fight it.
      if (!recordingRef.current && calledOffOut()) return false;
      // A gate built on a take not yet read is not said yet: the press waits for the answer first.
      if (!recordingRef.current && !undecidedRef.current && gateRef.current) {
        block(gateRef.current);
        return false;
      }
      const asked = unanswered.current;
      const mayBeOurs = !how?.automatic && asked?.chapterId === chapterId && within(asked.at, UNCONFIRMED_MS);
      // Stop stops a take the narrator started in the DAW too (#5052). Only their own press does: the end of the chapter ends the listening alone (#3666).
      const dawTake = recordingRef.current && startedInDawRef.current && !mayBeOurs;
      if (dawTake && how?.automatic) return false;
      if (recordingRef.current && !how?.automatic && justStarted.quiet()) {
        notify(START_GUARD_SENTENCE, START_GUARD_TOPIC);
        return false;
      }
      // The mirror of the guard above (#3633): Stop and Record are one button, so the second click of a double click on Stop lands on Record and would start a new take.
      // A press the page passes on (`current`) was judged there, at the press itself: judged again after its waits it would be read as a pedal's.
      if (!how?.automatic && !how?.current && echoesStop()) return false;
      // How a stop was pressed is only known now, before anything is awaited.
      const stopPress = stopPressNow();
      busy.current = true;
      pressCurrent.current = how?.current;
      const press = ++pressNumber.current;
      const starting = !recordingRef.current;
      // The last start's outcome is not known yet: this press asks the DAW first, and stops the take if one runs (#5046).
      const askFirst = starting && unsureRef.current?.chapterId === chapterId;
      // What an earlier start said about itself is not true of this one.
      if (starting) {
        setUnsure(null);
        setRefused(null);
        held.release(PRESS_TOPIC);
      } else setStopPending(true);
      let sentByThis = false;
      // A called-off start whose Booth is gone is still answered, wherever the narrator is now.
      const sayLeft = (text: string) => {
        if (!alive.current && calledOffOut()) overlay.toast(text, { topic: PRESS_NOTE_TOPIC });
      };
      // Whether a take runs once this press is answered.
      let running = !starting;
      let done: (took: boolean) => void = () => {};
      inflight.current = new Promise<boolean>((resolve) => (done = resolve));
      // The narrator stopping the DAW while this press waits for its take is not a go-ahead for a new one. Right after the app's own stop
      // the DAW's late "stopped" is that stop's, and the press goes on.
      const heldAtPress = starting && undecidedRef.current && !(lastStop && now() - lastStop.answeredAt < OWN_STOP_TAIL_MS);
      const stopsAtPress = dawStops.current;
      // The DAW reads as recording and whose take that is is not known yet: the press is kept, asks the DAW now, and goes on from the
      // answer, so it is never answered with "press again" (#5019). Asked again after each wait: a take the DAW began meanwhile would
      // be fought by a start. `start` is free to go on; `followed` is the chapter's own take, now the Booth's; `ended` has said why.
      const clearToStart = async (): Promise<'start' | 'followed' | 'ended'> => {
        const wanted = () => alive.current && !how?.calledOff?.() && (!how?.current || how.current());
        if (undecidedRef.current) {
          refresh();
          setAskingDaw(true);
          const answer = await limited('dawAnswer', new Promise<void>((resolve) => awaitingDaw.current.add(resolve)));
          // A newer press that is asking owns the flag now.
          if (press === pressNumber.current) setAskingDaw(false);
          if (!wanted()) return 'ended';
          if (answer.timedOut) {
            const name = recorderNameCapital(capabilitiesRef.current?.daw);
            // An error with no Check again: the next press asks the DAW afresh, and a check would compare the sentence with itself.
            overlay.toast(dawNoAnswerSentence(name), { tone: 'error', topic: PRESS_TOPIC });
            return 'ended';
          }
        }
        if (heldAtPress && dawStops.current > stopsAtPress) {
          const name = recorderNameCapital(capabilitiesRef.current?.daw);
          overlay.toast(dawStoppedSentence(name), { tone: 'error', topic: PRESS_TOPIC });
          return 'ended';
        }
        if (recordingRef.current) {
          const name = recorderNameCapital(capabilitiesRef.current?.daw);
          notifyRef.current(dawFollowedSentence(name), HELD_TOPIC);
          return 'followed';
        }
        if (gateRef.current) {
          block(gateRef.current);
          return 'ended';
        }
        return 'start';
      };
      try {
        if (starting) {
          if (askFirst) {
            const state = await limited('dawAnswer', daw.projectState());
            if (how?.current && !how.current()) return false;
            if (state.timedOut) {
              overlay.toast(dawNoAnswerSentence(recorderNameCapital(capabilitiesRef.current?.daw)), { tone: 'error', topic: PRESS_TOPIC });
              setUnsure(unsureRef.current);
              return false;
            }
            if (state.value.playState === 'recording') {
              // Stop stops any take (#5052): this is the narrator's press.
              const stopAsked = await limited('recordStop', stopForNarrator(daw, false));
              if (stopAsked.timedOut) throw new Error(noAnswerSentence(recorderName(capabilitiesRef.current?.daw)));
              const answer = stopAsked.value;
              if (!answer.ok) {
                block({ cause: 'host_refused', reason: answer.refused ?? answer.message });
                return false;
              }
              if (!recordsInApp(capabilitiesRef.current?.daw)) await stoppedRef.current?.(answer);
              forgetRecording();
              markStopped(stopPress);
              return false;
            }
          }
          const clear = await clearToStart();
          if (clear !== 'start') return clear === 'followed';
          // The narrator's own take takes the room: a voice sample still sounding stops here, quietly, so the recording it starts has nothing
          // to stop and does not say "stop recording first" about the take just asked for (#4477). Only once the DAW is known to be free.
          stopSample();
        }
        // Another project can be opened in the DAW with no event to say so, and the last read may be seconds old: a start asks once more first, so a
        // take never begins in a project that is not the linked one. A read that fails claims nothing and the start goes on.
        if (starting && capabilitiesRef.current) {
          const checked = await limited(
            'projectCheck',
            system.bootstrap().catch(() => null),
          );
          if (how?.current && !how.current()) return false;
          // A take the DAW started while this press was asking is followed (`heldHere`), or not yet known to be: this press must not start another.
          const clear = await clearToStart();
          if (clear !== 'start') return clear === 'followed';
          if (checked.timedOut) {
            // Not knowing which project is open is not a reason to record: the press ends, and the next one asks again.
            const sentence = `${recorderNameCapital(capabilitiesRef.current.daw)} could not confirm the open project in time, so no take was started.`;
            setRefused({ chapterId, sentence });
            block({ cause: 'failed', reason: sentence });
            return false;
          }
          const fresh = checked.value;
          if (fresh && fresh.dawFileLinked && fresh.dawReachable && !fresh.dawProjectMatches) {
            setLink((last) => ({ ...last, open: 'different' }));
            const wrong = recordCheck(capabilitiesRef.current, { tracks: 'unread', message: '' }, 'different');
            if (wrong) block({ cause: wrong.code, reason: wrong.reason });
            return false;
          }
        }
        // The start tone, if the narrator turned it on, ends before the take begins so it is not on the recording. A stop has none.
        if (starting && how?.current && !how.current()) return false;
        if (starting) await playTakeTone();
        if (starting && how?.current && !how.current()) return false;
        if (starting) {
          const clear = await clearToStart();
          if (clear !== 'start') return clear === 'followed';
        }
        // Called off before the DAW had the start: nothing is sent.
        if (starting && how?.calledOff?.()) return false;
        if (starting) {
          sent.current = true;
          sentByThis = true;
          unanswered.current = null;
        }
        // From here the host has the start: a leave can no longer cancel it, so it asks (`starting`) and waits for the answer (`settle`).
        if (starting) setStarting(true);
        let result: DawRecordStart;
        const seq = starting ? ++startsSent : 0;
        if (starting) {
          let calledOffWhenGivenUp = false;
          const answered = await limited(
            recordStartLimit(recordsInApp(capabilitiesRef.current?.daw)),
            daw.recordStart(chapterId, at),
            (late) => void stopLateStart(late, seq, calledOffWhenGivenUp),
          );
          if (answered.timedOut) {
            // The host never answered: it may still be starting. Record is free, and an answer that comes later is stopped (`stopLateStart`),
            // so the DAW is never left recording behind a take nobody sees.
            const name = recorderName(capabilitiesRef.current?.daw);
            const sentence = `The Booth gave up waiting for ${name}, so it cannot tell whether the take started.`;
            calledOffWhenGivenUp = how?.calledOff?.() === true;
            sayLeft(sentence);
            if (how?.current && !how.current()) return false;
            const inApp = recordsInApp(capabilitiesRef.current?.daw);
            setRefused({ chapterId, sentence });
            if (!inApp) unanswered.current = { chapterId, at: now() };
            if (inApp) block({ cause: 'failed', reason: sentence });
            else sayUnconfirmed(sentence);
            return false;
          }
          result = answered.value;
        } else {
          // A stop the DAW never answers does not hold Record for good: past the limit the press ends with the failure sentence below (the take may still be
          // recording, and pressing Stop again asks once more). An answer that comes later changes nothing here.
          const stopAsked = await limited('recordStop', how?.automatic ? daw.recordStop(dawTake) : stopForNarrator(daw, dawTake));
          if (stopAsked.timedOut) throw new Error(noAnswerSentence(recorderName(capabilitiesRef.current?.daw)));
          result = stopAsked.value;
        }
        if (result.ok && starting && !alive.current && runningStart > seq) {
          // A newer press's take is the one running: this late start is not the Booth's to end.
          logUi('ui.record', 'A late start from a Booth that was left was not stopped: a newer take runs.');
          return false;
        }
        if (result.ok && starting && !alive.current && how?.calledOff?.()) {
          calledOffRecording();
          const stopped = await stopUnseenTake('leaving');
          if (!stopped.timedOut && stopped.value) sayLeft(CALLED_OFF_STOPPED(capabilitiesRef.current?.daw));
          return false;
        }
        if (result.ok && starting && !alive.current) {
          // The Booth is gone: nobody can see this take or stop it, so it ends here, once. (The leave guard waits for a start that is out, so this is
          // only a start that nothing could wait for.)
          logUi('ui.record', 'A take started after the Booth was left; stopping it.');
          void stopUnseenTake('leaving');
          return false;
        }
        // Why a take the narrator called off could not be stopped; it is held like any take.
        let stillRecording = '';
        if (result.ok && starting && how?.calledOff?.()) {
          // The narrator called this take off while its start was out: it is stopped now, and what it recorded is kept.
          // A stop call that fails is a stop that did not go through: the take runs, and is never said to have not started.
          calledOffRecording();
          const stopAsked = await limited(
            'recordStop',
            daw.recordStop().catch((): DawResult => ({
              ok: false,
              changed: false,
              undoSteps: 0,
              message: unreachedSentence(recorderName(capabilitiesRef.current?.daw)),
            })),
          );
          if (!stopAsked.timedOut && stopAsked.value.ok) {
            if (!recordsInApp(capabilitiesRef.current?.daw)) await stoppedRef.current?.(stopAsked.value);
            // The app's own stop: no stop guard starts (#3633 is for the narrator's double press), so the next press starts a take.
            forgetRecording();
            setRefused(null);
            overlay.toast(CALLED_OFF_STOPPED(capabilitiesRef.current?.daw), { topic: PRESS_NOTE_TOPIC });
            return false;
          }
          // It is still recording: the Booth holds it like any take, so Stop can be pressed again.
          stillRecording = stopAsked.timedOut
            ? noAnswerSentence(recorderName(capabilitiesRef.current?.daw))
            : (stopAsked.value.refused ?? stopAsked.value.message);
        }
        if (result.ok) {
          running = starting;
          runningStart = starting ? Math.max(runningStart, seq) : 0;
          if (starting) startedRef.current?.(result);
          // Said after the start's own tidying, which takes the press's messages away.
          if (stillRecording) overlay.toast(`The take you called off is still recording: ${stillRecording}`, { tone: 'error', topic: PRESS_TOPIC });
          if (!starting && !recordsInApp(capabilitiesRef.current?.daw)) await stoppedRef.current?.(result);
          setRefused(null);
          if (!starting) {
            stopAccepted.current = true;
            // The app's own end of a take (the chapter's last word) is no press of the narrator's: counted from when Record replaces Stop.
            markStopped(how?.automatic ? { at: now(), by: 'end' } : stopPress);
            dropClaim();
          }
          if (starting) {
            justStarted.start();
            // A take this page starts is this chapter's, whatever claim a take it never saw end left behind (the Booth was left while it ran, and it ended with no page to see it).
            appTakeChapterId = chapterId;
            startedChapter = chapterId;
            recordingElsewhere = null;
            // Only a press's own answer claims a take for the app, and a take it started is never one the DAW did.
            appTakeRunning = true;
            appTakeProject = bookFolder;
            setStartedInDaw(false);
            appTakeRunWritten = false;
          }
          // At once, not at the next render: a start that answers late reads this to tell a take that runs from one nobody owns.
          recordingRef.current = starting;
          if (starting) {
            endCheck.current = null;
            endOpen.current = false;
          }
          setRecording(starting);
          return starting;
        } else {
          const sentence = sentenceOr(
            result.refused,
            sentenceOr(result.message, starting ? 'The DAW did not start recording.' : 'The DAW did not stop recording.'),
          );
          const unknown = starting && 'unconfirmed' in result && result.unconfirmed === true;
          if (starting) sayLeft(unknown ? sentence : CALLED_OFF_NOT_STARTED);
          // A press the narrator has left behind ends quietly: no message on whatever page they are on now.
          if (starting && how?.current && !how.current()) return false;
          if (starting && !unknown && how?.calledOff?.()) {
            setRefused(null);
            setReads((n) => n + 1);
            overlay.toast(CALLED_OFF_NOT_STARTED, { topic: PRESS_NOTE_TOPIC });
            return false;
          }
          if (unknown) unanswered.current = { chapterId, at: now() };
          setRefused({ chapterId, sentence });
          // The app's own recorder refuses a stop only when no take is recording: the take is over, so the Booth stops holding it.
          if (!starting && recordsInApp(capabilitiesRef.current?.daw)) {
            setRecording(false);
            markStopped();
          }
          // The host knew something the last read did not (a track gone, a link removed elsewhere): read again, so the notice that fixes it shows.
          setReads((n) => n + 1);
          if (unknown) sayUnconfirmed(sentence);
          else block({ cause: result.code === 'stale' ? 'no_track' : 'host_refused', reason: sentence });
        }
      } catch (error) {
        if (starting) sayLeft(`Record did not start: ${apiErrorMessage(error)}`);
        if (starting && how?.current && !how.current()) return false;
        // A host call that failed (not a refusal): nothing changed that this app knows of, and the narrator is told so.
        const what = starting ? 'Record did not start' : 'Stop did not go through';
        const sentence = `${what}: ${apiErrorMessage(error)
          .trim()
          .replace(/[.!?]+$/, '')}. Check ${recorderName(capabilitiesRef.current?.daw)} first.`;
        setRefused({ chapterId, sentence });
        block({ cause: 'failed', reason: sentence });
      } finally {
        if (sentByThis) endCalledOff();
        if (!starting) setStopPending(false);
        // A press that gave way to a newer one leaves that one's state alone.
        if (press === pressNumber.current) {
          busy.current = false;
          sent.current = false;
          inflight.current = null;
          if (starting && alive.current) setStarting(false);
        }
        done(running);
      }
      return false;
    },
    [daw, system, chapterId, notify, stopLateStart, stopUnseenTake, echoesStop, markStopped, forgetRecording, overlay, sayUnconfirmed, held, refresh],
  );
  const startSent = useCallback(() => sent.current, []);

  // A take that ended in the DAW (the transport stopped, a quiet DAW) is no longer the running one: a start of an abandoned press that answers
  // after it is stopped like any other orphan (`runningStart`).
  const endedInDaw = useRef(recording);
  useEffect(() => {
    if (endedInDaw.current && !recording) runningStart = 0;
    endedInDaw.current = recording;
  }, [recording]);

  const settle = useCallback(() => inflight.current ?? Promise.resolve(recordingRef.current), []);

  const stopped = useCallback(() => {
    runningStart = 0;
    dropClaim();
    heardRecording.current = false;
    setRecording(false);
  }, []);

  const appStop = useCallback(async <T extends { ok: boolean }>(stopIt: () => Promise<T>): Promise<T> => {
    appStops.current += 1;
    // Released once, when the stop answers, fails, or has outlived its limit (a stop that never answers must not mute the end of every later take).
    let released = false;
    // 'unknown' is the page going away before the stop answered: what became of the stop is not known, so nothing is said about it.
    const release = (outcome: 'ok' | 'failed' | 'unknown') => {
      if (released) return;
      released = true;
      window.clearTimeout(timer);
      appStopReleases.current.delete(drop);
      appStops.current = Math.max(0, appStops.current - 1);
      // A push that comes just after the answer is the same stop's: the take is over, so there is no recording left to hear end. A stop that did not
      // go through leaves the take running, and an end heard meanwhile is heard now.
      if (outcome === 'ok') heardRecording.current = false;
      if (appStops.current === 0) {
        const say = heldSay.current;
        heldSay.current = null;
        if (outcome === 'failed') say?.();
      }
    };
    const giveUp = () => release('failed');
    const drop = () => release('unknown');
    const timer = window.setTimeout(giveUp, PRESS_LIMITS_MS.recordStop);
    appStopReleases.current.add(drop);
    try {
      const result = await stopIt();
      release(result.ok ? 'ok' : 'failed');
      return result;
    } catch (error) {
      release('failed');
      throw error;
    }
  }, []);
  // The page is gone: no stop still in flight may keep the next Booth's control from hearing a take end.
  useEffect(
    () => () => {
      for (const drop of [...appStopReleases.current]) drop();
    },
    [],
  );

  const stopping = useCallback(() => appStops.current > 0 || (busy.current && recordingRef.current), []);

  const stop = useCallback(async () => {
    if (!recordingRef.current) return true;
    stopAccepted.current = false;
    await toggle();
    return stopAccepted.current;
  }, [toggle]);

  return {
    capabilities,
    project,
    projectFailed,
    stoppedListening,
    recording,
    askingDaw,
    dawRecords: capabilities?.reachable !== false && project?.playState === 'recording' && !dawIdle,
    starting,
    stopPending,
    calledOffElsewhere,
    settle,
    endConfirmed,
    endUnconfirmed,
    stopped,
    appStop,
    stopping,
    stop,
    startedByApp: !startedInDaw,
    reason,
    unchecked: untold,
    told: !check && shown !== '',
    gate,
    disabled: !recording && (!!check || blind),
    toggle,
    startSent,
    echoesStop,
    noteStop: markStopped,
    refresh,
    checkAgain: refresh,
    checkAnswered,
    checkedAt,
    notFollowed,
    dawStatus: match?.chapterId === chapterId && !(isRecordingStatus(match.status) && project?.playState !== 'recording') ? match.status : null,
    readFailed,
    facts: { ...link.facts, openProject: link.open, ...(heldInDaw && !dawIdle ? { dawRecording: true } : {}) },
    factsFailed: link.failed,
    factsLoaded: link.loaded,
  };
}
