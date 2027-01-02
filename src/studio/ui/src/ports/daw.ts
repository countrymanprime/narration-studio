import type {
  DawGap,
  DawGapPlaces,
  DawActionKind,
  DawBackup,
  DawCapabilities,
  DawClick,
  DawCutMode,
  DawFxRangeChoice,
  DawFxRangeCompare,
  DawFxRangeSettings,
  DawGainStretch,
  DawLastAction,
  DawPreviewPosition,
  DawProjectState,
  ChapterNewerTake,
  DawResult,
  DawTransport,
} from '../api/contracts/daw';
import { DAW_CHOSEN_CHAIN, dawOffCode } from '../api/contracts/daw';
import type { PickupMarker, PickupMarkerState, PickupsState } from '../api/contracts/pickups';
import {
  backupLabelOk,
  DAW_ANSWERS,
  DAW_PROJECT,
  MockBackupTable,
  type DawProject,
  fxListOf,
  fxRangeOf,
  fxRangeBypassAnswerOf,
  fxRangeCompareAnswerOf,
  fxCompareStopAnswerOf,
  fxRangeParamsAnswerOf,
  fxRangeSetAnswerOf,
  nothingToStackOf,
  stackOf,
  fxRangeRemovedOf,
  fileRevealOf,
  filePreviewAnswer,
  plainChainName,
  fxChooseAnswerOf,
  fxChosenAnswerOf,
  fxChosenRemovedOf,
  pickupMarkersReadAnswer,
  pickupsImportedAnswer,
  projectStateOf,
  noRange,
  rangeCutOf,
  recordingFromAnswer,
  quietestOf,
  rolledOf,
  takesHiddenOf,
  splitStaleOf,
  takeSplitOf,
  rangeGainAnswerOf,
  trimRangeAnswerOf,
  repairClickAnswerOf,
} from '../fixtures/daw';
import { knownActionKind, MOCK_DAW_UNDO_LABELS, MockUndoHistory } from '../fixtures/dawUndo';
import type { NarrationApi } from '../types';

// The DAW port: what the app asks of the DAW and what it answers, one `DawResult` per call. A refusal
// carries the capability's or the host's own sentence in `refused` and `message`; this file never words one for the DAW and
// never branches on which DAW it is talking to, so behaviour differs only through the capability fields. A later DAW slice
// adds its method here together with its command (ISP).
//
// Pickup markers (SN-D44) are the DAW's truth for whether a pickup is done. The DAW addresses a marker by its time, not by the
// app's id, so each client keeps, for its own session, the time of every pickup it marked or read (`PickupRefs`). The client
// never queues a write the DAW refused: a page that wants a write to wait for the DAW keeps its own queue.

/** A pickup the app asks the DAW to mark: the app's own id, its project time in seconds, its optional tag and its note. */
export type DawPickupItem = { ref: string; start: number; tag: string; note: string };

/** A pickup marker as the DAW holds it, with the app's id when this session marked it or read it at that time before. */
export type DawPickupMarker = PickupMarker & { ref?: string };

/** `readPickupMarkers`' answer: the result, and every pickup marker in time order (none when refused). */
export type DawPickupMarkersRead = DawResult & { markers: DawPickupMarker[] };

/** A cut of the words between two tokens of a chapter's stored alignment (the research mock's `DeleteRangeRequest`, narrowed to what
 * the page may send: the host resolves the item, its times and the word count itself). `fadeMs` is the fade at each seam, 0 to 500.
 * `padMs` (0 to 500, none when left out) cuts that much less at each end; `roomTone` (mode `gap` only) fills the gap with the chapter's
 * room tone instead of silence, which a DAW with none refuses, cutting nothing. */
export type DeleteRangeRequest = {
  chapterId: string;
  firstToken: number;
  lastToken: number;
  mode: DawCutMode;
  fadeMs: number;
  padMs?: number;
  roomTone?: boolean;
  /** Words said and not in the script, by their index among the alignment's added words; `firstToken` and `lastToken` are -1 for those alone. */
  said?: number[];
};

/** A gap between words to shorten (Clean up's Gaps): `start`..`end` project seconds of `itemId`, an item of the chapter as a finding
 * recorded it, hidden on the muted Cuts track with `fadeMs` (0 to 500) at the seam, and the audio after it moved up. */
export type RangeTrimRequest = {
  chapterId: string;
  itemId: string;
  start: number;
  end: number;
  fadeMs: number;
};

/** The longest fade at a cut's seam (bridge.MaxCutFadeMs), and the most a cut leaves at each end (dawport.MaxCutPadMs). */
const MAX_CUT_FADE_MS = 500;
const MAX_CUT_PAD_MS = 500;

/** One of the narrator's saved chains on the words between two tokens (the research mock's `FxRangeRequest`, narrowed as
 * `DeleteRangeRequest` is). `chainName` is a name `fxChains()` listed; `fadeMs` is the fade at each new seam, 0 to 500. */
export type FxRangeRequest = { chapterId: string; firstToken: number; lastToken: number; chainName: string; fadeMs: number };

/** A chain to take off the words between two tokens again. */
export type FxRangeRemoval = { chapterId: string; firstToken: number; lastToken: number; chainName: string };

/** The chain on the words between two tokens whose settings to read, or to bypass (SN-E104): the same words and chain an apply was sent. */
export type FxRangeTarget = FxRangeRemoval;

/** The words to open the DAW's own FX window for (#2251): the same words an apply is sent, and the fade at each new seam. */
export type FxChooseRequest = { chapterId: string; firstToken: number; lastToken: number; fadeMs: number };

/** The words whose choice in the DAW's own FX window to read. */
export type FxChosenTarget = { chapterId: string; firstToken: number; lastToken: number };

/** One setting of the chain on the words to set: `fx` and `index` as `fxRangeParams` numbered it, and the value, in its range. */
export type FxRangeSettingChange = FxRangeTarget & { fx: number; index: number; value: number };

/** One saved chain, effect or macro as the DAW lists it (the mock's `FxChoice`). REAPER names a chain by its path under FXChains, which
 * is both its id and its name. */
export type FxChoice = { id: string; name: string };

/** What the DAW offers for Add FX (the mock's `FxList`): where the list comes from, and the entries. */
export type FxList = { source: string; choices: FxChoice[] };

/** One take a stack (or un-stack) would move, as the plan the page shows has it (the research mock's `StackMove`). */
export type StackMove = { takeId: string; from: number; to: number; len: number };

/** The takes of one passage a stack would move onto the first read's spot (the mock's `StackGroup`). */
export type StackGroup = { passageId: string; itemGuid: string; base: string; moves: StackMove[] };

/** A stack or un-stack of a chapter's passages (the mock's `StackRequest`). Only `chapterId` and each group's `passageId` reach the host:
 * it rebuilds the items, moves and shift itself (bindings_daw_stack.go), so the rest is the plan the page showed, for display. */
export type StackRequest = { chapterId: string; groups: StackGroup[]; shift: number };

/** A backup of the audio around a chapter's words before an edit (the research mock's backupAround, narrowed to what the page may
 * send: the host resolves the words' times and the chapter's track itself, and the DAW adds the narrator's window either side). `label`
 * is what the Backups list shows it was made for ("Roll at ¶ 3"). */
/** Lower `stretches` (seconds into the take's own audio file) of `takeId`, a take of the chapter, by `reduceDb` (1 to 24): Clean up's
 * Breaths, Plosives and Noise. */
export type RangeGainRequest = { chapterId: string; takeId: string; stretches: DawGainStretch[]; reduceDb: number };

/** Smooth `clicks` (seconds into the take's own audio file, each at most 50 ms) in `takeId`, a take of the chapter: Clean up's Clicks. */
export type ClickRepairRequest = { chapterId: string; takeId: string; clicks: DawClick[] };

export type BackupRequest = { chapterId: string; firstToken: number; lastToken: number; label: string; said?: number[] };

/** The answer for a pickup id this session never marked or read, or one whose marker is already in the asked state. */
export const NOTHING_TO_CHANGE = 'Nothing to change.';

/** A record start's answer: a DawResult and, when the DAW says, where the take began in project seconds. */
export type DawRecordStart = DawResult & {
  position?: number;
  /** A start at a chosen place went after the last audio instead (#5060). */
  appended?: boolean;
  /** The track the take is on, where the DAW says: what a press names when the voice asked for could not be set (#5055). */
  trackGuid?: string;
  /** A refused start the DAW took and never confirmed: whether a take runs is not known, so it is not said to have failed (#4355). */
  unconfirmed?: boolean;
};

export interface DawClient {
  /** What the launch's DAW can do now, as the host or the mock setup reports it. */
  capabilities(): Promise<DawCapabilities>;
  /** What the DAW can do, again each time it changes (daw_capabilities_changed): a setting saved, the DAW connecting or going quiet.
   * Absent on a client with no live source (a mock setup), whose capabilities never change. Returns the unsubscribe. */
  subscribeCapabilities?(onUpdate: (next: DawCapabilities) => void): () => void;
  /** The DAW's transport each time it changes (daw_transport_changed), only on a change, so a stop the narrator made in the DAW is heard.
   * Absent on a client with no live source. Returns the unsubscribe. */
  subscribeTransport?(onUpdate: (next: DawTransport) => void): () => void;
  /** A take the app started that the narrator stopped in the DAW itself (daw_record_ended), with the undo points it left, for the history to take back. Absent on a client with no live source. */
  subscribeRecordEnded?(onEnded: (undoSteps: number) => void): () => void;
  /** The project as last saved, whether the DAW has unsaved changes, and the transport. `playPosition` is for display only. */
  projectState(): Promise<DawProjectState>;
  /** Start recording on the chapter's track: where the last take on it stopped while the cursor is still there, else from the end
   * of its last item, from `at` (project seconds) when the narrator chose a punch, or from the end with `'end'` wherever the cursor is. A time that is not a finite, non-negative
   * number of seconds is refused before anything changes. A start answers `position`, where the take began, when the DAW says. */
  recordStart(chapterId: string, at?: RecordFrom): Promise<DawRecordStart>;
  /** Stop a recording this app started. */
  /** `notOurs`: the DAW records something this app did not start, so nothing was stopped. */
  /** With `dawTake`, the narrator's own press on Stop on a take the app did not start, one they started in the DAW (#5052). No other stop says it, so no
   * cleanup ever ends a take of theirs. */
  recordStop(dawTake?: boolean): Promise<DawResult & { notOurs?: true }>;
  /** Make `candidateId` the active take of the passage between the two tokens. */
  useTake(chapterId: string, firstToken: number, lastToken: number, candidateId: string): Promise<DawResult>;
  /** Mute the other takes of the passage between the two tokens, keeping `keepCandidateId`, in one undo step. Nothing is deleted. */
  hideTakes(chapterId: string, firstToken: number, lastToken: number, keepCandidateId: string): Promise<DawResult>;
  /** Play `candidateId`, a take of the passage between the two tokens, through the DAW's own preview, outside the project (no undo
   * step): the host reads the take's file and range. A take it no longer offers is refused with code `stale`. */
  previewTake(chapterId: string, firstToken: number, lastToken: number, candidateId: string): Promise<DawResult>;
  /** Stop a preview this app started (`previewTake`, `playQuietest`); with none playing it changes nothing. */
  stopPreview(): Promise<DawResult>;
  /** Where the preview of a take is as the DAW plays it, and its end by itself. Absent on a client with no live source. Returns the unsubscribe. */
  subscribePreview?(onUpdate: (position: DawPreviewPosition) => void): () => void;
  /** Roll again while recording: stop the recording this app started on the chapter's track and record again from `at` (project
   * seconds), keeping the earlier audio as a take. Where `punch` is destructive it is refused until `confirmed`. */
  roll(chapterId: string, at: number, opts?: { confirmed?: boolean }): Promise<DawResult>;
  /** Cut the request's words and their audio: the DAW moves the cut audio aside rather than deleting it. `close` moves the later audio
   * up, `gap` keeps the length. Words already cut answer `changed: false`. */
  deleteRange(request: DeleteRangeRequest): Promise<DawResult>;
  /** Shorten the request's gap: the DAW moves that stretch of the item to the muted Cuts track and the later audio up, as a cut of no
   * words. A trim splits its item, so a caller trims a chapter's gaps latest first. The DAW refuses an item that is gone or a gap outside
   * it (code `stale`). */
  trimRange(request: RangeTrimRequest): Promise<DawResult>;
  /** Where the audio of listed gaps is now, one answer per gap in order; null is audio no one item holds whole. It changes nothing. */
  locateGaps(chapterId: string, gaps: DawGap[]): Promise<DawGapPlaces>;
  /** Put one of the narrator's saved chains on the request's words: the DAW splits the item at both ends and the chain goes on the middle
   * piece. The chain must be one `fxChains()` listed. */
  applyFxToRange(request: FxRangeRequest): Promise<DawResult>;
  /** Take the chain off the words again and join the piece back. A piece without the chain answers `changed: false`. */
  removeFxFromRange(request: FxRangeRemoval): Promise<DawResult>;
  /** The settings of the chain on the words, in order, read and nothing changed; a refusal (`result.ok` false) has none. A chain the DAW
   * no longer has on the words is code `stale`; a DAW that bakes the effect into the audio refuses. */
  fxRangeParams(target: FxRangeTarget): Promise<DawFxRangeSettings>;
  /** Set one setting of the chain on the words, in one undo step of the DAW's own; a setting already at the value answers `changed: false`. */
  setFxRangeParam(change: FxRangeSettingChange): Promise<DawResult>;
  /** Bypass every effect of the chain on the words, or turn them back on, in one undo step of the DAW's own. */
  bypassFxRange(target: FxRangeTarget, bypass: boolean): Promise<DawResult>;
  /** Play the words in the DAW with the chain on, then bypassed, and put the chain back as it was: the effect's Compare. It answers once
   * the first pass has started, with how long each pass plays (`pass`, seconds) and no undo step; the same refusals as a bypass. */
  compareFxRange(target: FxRangeTarget): Promise<DawFxRangeCompare>;
  /** End the Compare the DAW is playing and put the chain back as it was; with none playing, `changed: false`. */
  stopFxCompare(): Promise<DawResult>;
  /** Split the words off and open the DAW's own FX window on them, so the narrator chooses any plug-in it has there (#2251); one undo step
   * of the DAW's own, nothing recorded. A DAW with no such window refuses with a sentence. */
  chooseFxForRange(request: FxChooseRequest): Promise<DawResult>;
  /** What the narrator chose in that window, read and nothing changed; a refusal has no plug-ins. `removeFxFromRange` with DAW_CHOSEN_CHAIN
   * takes it off and joins the words back, also when nothing was chosen. */
  chosenFxForRange(target: FxChosenTarget): Promise<DawFxRangeChoice>;
  /** The DAW's own saved chains, for Add FX. Rejects when the DAW cannot list them now. */
  fxChains(): Promise<FxList>;
  /** Put the later reads of the request's passages on the first read's spot as takes, and move the audio after them up. */
  stackTakes(request: StackRequest): Promise<DawResult>;
  /** Move the stacked takes of the request's passages back to where they were recorded. */
  unstackTakes(request: StackRequest): Promise<DawResult>;
  /** Cut `takeId`, a take of the chapter that reads its line twice, into two takes of one item at `at` (project seconds), in one undo step
   * of the DAW's own. Nothing is deleted; the DAW refuses a take that is gone or a cut outside it (code `stale`). */
  splitTake(chapterId: string, takeId: string, at: number): Promise<DawResult>;
  /** Lower the request's stretches of a take by its dB, in one undo step of the DAW's own where it can; the recorded audio is left as it
   * was where the DAW can (a volume envelope). The DAW refuses a take that is gone or a stretch outside it (code `stale`). */
  reduceRangeGain(request: RangeGainRequest): Promise<DawResult>;
  /** Smooth the request's clicks in a take, in one undo step of the DAW's own where it can; the recorded audio is left as it was where the
   * DAW can (a volume envelope). The DAW refuses a take that is gone or a click outside it (code `stale`). */
  repairClick(request: ClickRepairRequest): Promise<DawResult>;
  /** Whether the DAW's next undo point is the app's own action of `kind` (docs/architecture/ui-state-and-journal.md#the-journal-and-undo): `this`, `other` (another action, or none),
   * or `unknown` when the DAW cannot tell. It never changes the project and never rejects: the `undo_last` capability refused, a DAW not
   * answering and a call that failed are all `unknown`. */
  lastAction(action: DawActionKind): Promise<DawLastAction>;
  /** Undo `steps` (1 to 12) consecutive undo points of the app's own action of `kind` from the top of the DAW's own undo history, one at
   * a time, never one of any other action. The top point not `kind`'s is refused with nothing changed, in the DAW's sentence; stopping
   * part way at another action is `ok` and `changed`, and the message says how many were undone. `undoSteps` is 0: it counts undo
   * points a call adds, and an undo adds none, so how many were undone is in the message only. */
  undoLast(action: DawActionKind, steps: number): Promise<DawResult>;
  /** Save the project this app is linked to in the DAW, on the narrator's click and never otherwise (#3262). Saved: `ok`, with the DAW's
   * sentence saying how much the project holds. Refused, with nothing written, in a sentence to show: the
   * `save_project` capability's own, no linked project file, the DAW not answering, a project that was never saved, another project open, a
   * recording in progress, a file the DAW could not write. */
  saveProject(): Promise<DawResult>;
  /** Whether the DAW has audio on the chapter's track that the saved project does not: a take recorded since the last save. */
  newerTake(chapterId: string): Promise<ChapterNewerTake>;
  /** Bring the linked project in front in the DAW (#5053), on the narrator's click; nothing open is saved, closed or changed. Refused in a
   * sentence, with code `file_missing` or `no_answer` where the page has its own next step. */
  openProject(): Promise<DawResult>;
  /** Clone the audio around the request's words before an edit, so it can be put back. It changes no audio (`changed: false`). */
  backupAround(request: BackupRequest): Promise<DawResult>;
  /** Put a backup's audio back over the window it came from. Refused when the DAW has no backup with that id. */
  restoreBackup(backupId: string): Promise<DawResult>;
  /** The project's backups, newest first. */
  backups(): Promise<DawBackup[]>;
  /** Add the approved marker for a finding. */
  addMarker(findingId: string): Promise<DawResult>;
  /** Mark pickups as open pickup markers in one undo step. One already marked near its time is left alone, so adding twice adds nothing. */
  addPickupMarkers(items: readonly DawPickupItem[]): Promise<DawResult>;
  /** Mark the pickup `ref` done, or open again, by renaming its marker. `ref` is an id this session marked or read. */
  setPickupMarkerDone(ref: string, done: boolean): Promise<DawResult>;
  /** Every pickup marker the DAW holds, open and done; the DAW's names win over what the app thought. */
  readPickupMarkers(): Promise<DawPickupMarkersRead>;
  /** Play the 5 s of a measured file around its quietest stretch, outside the project. `fileId` is a file of the last measurement;
   * any other is refused stale, and a file with no quiet stretch says so. */
  playQuietest(fileId: string): Promise<DawResult>;
  /** Show a measured file in the DAW's own file browser, without adding it to the project. `fileId` is as for `playQuietest`. */
  openFile(fileId: string): Promise<DawResult>;
}

/** Where a take starts when it is not the DAW's own rule: a punch (project seconds), or the end of the chapter's audio. */
export type RecordFrom = number | 'end';

/** The `NarrationApi` methods the host adapter calls. */
export type DawHostApi = Pick<
  NarrationApi,
  | 'dawCapabilities'
  | 'dawProjectState'
  | 'readAloudRecordStart'
  | 'readAloudRecordStartAt'
  | 'readAloudRecordStartAtEnd'
  | 'readAloudRecordStop'
  | 'readAloudRecordStopDawTake'
  | 'workspaceUseTake'
  | 'workspaceHideTakes'
  | 'workspacePreviewTake'
  | 'dawStopFilePreview'
  | 'dawRoll'
  | 'dawDeleteRange'
  | 'dawTrimRange'
  | 'dawLocateGaps'
  | 'dawApplyFxToRange'
  | 'dawRemoveFxFromRange'
  | 'dawFxRangeParams'
  | 'dawSetFxRangeParam'
  | 'dawBypassFxRange'
  | 'dawCompareFxRange'
  | 'dawStopFxCompare'
  | 'dawChooseFxForRange'
  | 'dawChosenFxForRange'
  | 'workspaceListFXChains'
  | 'dawStackTakes'
  | 'dawUnstackTakes'
  | 'dawSplitTake'
  | 'dawReduceRangeGain'
  | 'dawRepairClick'
  | 'dawLastAction'
  | 'dawUndoLast'
  | 'dawSaveProject'
  | 'chapterNewerTake'
  | 'dawOpenProject'
  | 'dawBackupAround'
  | 'dawRestoreBackup'
  | 'dawBackups'
  | 'findingsAddMarker'
  | 'pickupsImport'
  | 'pickupsResolve'
  | 'pickupsReopen'
  | 'pickupsListMarkers'
  | 'pickupsState'
  | 'subscribePickups'
  | 'subscribeDawCapabilities'
  | 'subscribeDawTransport'
  | 'subscribeDawPreview'
  | 'subscribeDawRecordEnded'
  | 'masterPlayQuietest'
  | 'masterOpenInDaw'
>;

/** How far apart a pickup's time and its marker's may be and still be the same pickup (narration_pickups.lua's tolerance). */
const PICKUP_TOLERANCE = 0.15;

/** The time of each pickup this session marked or read, and its state when the session knows it. */
class PickupRefs {
  private readonly known = new Map<string, { start: number; state?: PickupMarkerState }>();

  get(ref: string): { start: number; state?: PickupMarkerState } | undefined {
    return this.known.get(ref);
  }

  /** After an import: each item is at its time; its state is known only when none was already there (`allNew`). */
  marked(items: readonly DawPickupItem[], allNew: boolean): void {
    for (const item of items) this.known.set(item.ref, { start: item.start, state: allNew ? 'open' : this.known.get(item.ref)?.state });
  }

  set(ref: string, state: PickupMarkerState): void {
    const entry = this.known.get(ref);
    if (entry) this.known.set(ref, { ...entry, state });
  }

  /** Each marker with the id of the nearest known pickup within the tolerance, whose state becomes the marker's. */
  read(markers: readonly PickupMarker[]): DawPickupMarker[] {
    return markers.map((marker) => {
      let nearest: { ref: string; gap: number } | undefined;
      for (const [ref, { start }] of this.known) {
        const gap = Math.abs(start - marker.start);
        if (gap <= PICKUP_TOLERANCE && (!nearest || gap < nearest.gap)) nearest = { ref, gap };
      }
      if (!nearest) return { ...marker };
      this.set(nearest.ref, marker.state);
      return { ...marker, ref: nearest.ref };
    });
  }
}

/** One pickups run: subscribe, start it, and answer the first finished state of a run other than the one before. A start that
 * throws (no pickups service, a bad position) rejects, as the other host calls do. */
async function settledPickupsRun(api: DawHostApi, start: () => Promise<unknown>): Promise<PickupsState> {
  const before = (await api.pickupsState()).runId;
  return new Promise<PickupsState>((resolve, reject) => {
    let finished = false;
    // The settle waits a microtask, so `unsubscribe` is assigned even when a state arrives while subscribing.
    const finish = (settle: () => void) => {
      if (finished) return;
      finished = true;
      queueMicrotask(() => {
        unsubscribe();
        settle();
      });
    };
    const unsubscribe = api.subscribePickups((state) => {
      if (state.runId === undefined || state.runId === before || (state.phase !== 'success' && state.phase !== 'error')) return;
      finish(() => resolve(state));
    });
    start().catch((error: unknown) => finish(() => reject(error)));
  });
}

/** CSV text in the columns `pickupsImport` reads (start,note,tag), each cell on one line (the host reads a row per line, and a
 * marker name is one line anyway) and quoted when it needs to be. */
function pickupsCsv(items: readonly DawPickupItem[]): string {
  const cell = (text: string) => {
    const value = text.replace(/[\r\n]+/g, ' ');
    return /[",]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
  };
  return ['start,note,tag', ...items.map((item) => [String(item.start), cell(item.note), cell(item.tag)].join(','))].join('\n') + '\n';
}

/** A refused call changed nothing; `refused` holds the sentence and `message` repeats it. `stale` adds the one code. */
function refused(sentence: string | undefined, call: string, stale = false): DawResult {
  if (!sentence) throw new Error(`${call} was refused with no sentence to show`);
  const result: DawResult = { ok: false, changed: false, message: sentence, undoSteps: 0, refused: sentence };
  return stale ? { ...result, code: 'stale' } : result;
}

/** The checks the three effect edits share with a removal, in the host's order (bindings_daw_fx_range.go): the fx_range capability's
 * sentence, a chapter the project does not have or a range read backwards (code stale), then a chain name that could be a path. */
function fxTargetRefusal(setup: DawCapabilities, project: DawProject, target: FxRangeTarget, call: string): DawResult | null {
  const sentence = unavailable(setup, 'fx_range', call);
  if (sentence) return refused(sentence, call);
  if (!project.chapterIds.includes(target.chapterId) || target.firstToken < 0 || target.lastToken < target.firstToken)
    return refused(DAW_ANSWERS.rangeStale, call, true);
  if (!plainChainName(target.chainName) && target.chainName !== DAW_CHOSEN_CHAIN) return refused(DAW_ANSWERS.fxBadChain, call);
  return null;
}

/** The host sends no sentence with a plain success, so `message` is empty then rather than worded here. */
const done = (changed: boolean, undoSteps: number, message = ''): DawResult => ({ ok: true, changed, message, undoSteps });

/** The three pickup marker calls over the host's pickups bindings, each refused first with the `pickups` capability's own sentence. */
function hostPickupMarkers(api: DawHostApi): Pick<DawClient, 'addPickupMarkers' | 'setPickupMarkerDone' | 'readPickupMarkers'> {
  const refs = new PickupRefs();
  /** The pickups capability's refusal when it cannot be used now, coded as the host codes a DAW that is off. */
  const unavailableNow = async (call: string): Promise<DawResult | null> => {
    const capabilities = await api.dawCapabilities();
    const sentence = unavailable(capabilities, 'pickups', call);
    if (!sentence) return null;
    const code = dawOffCode(capabilities.capabilities.pickups?.reason);
    return code ? { ...refused(sentence, call), code } : refused(sentence, call);
  };
  return {
    async addPickupMarkers(items) {
      const off = await unavailableNow('addPickupMarkers');
      if (off) return off;
      if (items.length === 0) return done(false, 0);
      const state = await settledPickupsRun(api, () => api.pickupsImport(pickupsCsv(items)));
      if (state.phase === 'error') return refused(state.message, 'addPickupMarkers');
      const added = state.importReport?.added ?? 0;
      refs.marked(items, (state.importReport?.existing ?? 0) === 0);
      return done(added > 0, added > 0 ? 1 : 0, state.message);
    },
    async setPickupMarkerDone(ref, isDone) {
      const off = await unavailableNow('setPickupMarkerDone');
      if (off) return off;
      const known = refs.get(ref);
      const want: PickupMarkerState = isDone ? 'done' : 'open';
      if (!known || known.state === want) return done(false, 0, NOTHING_TO_CHANGE);
      const state = await settledPickupsRun(api, () => (isDone ? api.pickupsResolve(known.start) : api.pickupsReopen(known.start)));
      if (state.phase === 'error') return refused(state.message, 'setPickupMarkerDone');
      refs.set(ref, want);
      return done(true, 1, state.message);
    },
    async readPickupMarkers() {
      const off = await unavailableNow('readPickupMarkers');
      if (off) return { ...off, markers: [] };
      const state = await settledPickupsRun(api, () => api.pickupsListMarkers());
      if (state.phase === 'error') return { ...refused(state.message, 'readPickupMarkers'), markers: [] };
      return { ...done(false, 0, state.message), markers: refs.read(state.markers ?? []) };
    },
  };
}

/**
 * The stop of the narrator's own press or answer (the Booth's Stop, "Stop and leave"): it stops whatever records, also
 * when the take was not the app's to the host's mind after all, such as a start it never confirmed (#5052). Never for an automatic stop.
 */
export async function stopForNarrator(daw: Pick<DawClient, 'recordStop'>, dawTake?: boolean): ReturnType<DawClient['recordStop']> {
  const result = await daw.recordStop(dawTake);
  return !dawTake && !result.ok && result.notOurs ? daw.recordStop(true) : result;
}

/** Maps today's host results to `DawResult`. A record start or stop is a transport action, not an edit, so it adds no undo point.
 * A host refusal whose `reason` is `stale` (or, for a record start, `track_missing`: the linked track is gone) answers code
 * `stale` with the host's own sentence. */
export function createHostDawClient(api: DawHostApi): DawClient {
  return {
    capabilities: () => api.dawCapabilities(),
    subscribeCapabilities: (onUpdate) => api.subscribeDawCapabilities(onUpdate),
    subscribeTransport: (onUpdate) => api.subscribeDawTransport(onUpdate),
    subscribeRecordEnded: (onEnded) => api.subscribeDawRecordEnded((ended) => onEnded(ended.undoSteps)),
    projectState: () => api.dawProjectState(),
    async recordStart(chapterId, at) {
      const result = await (at === undefined
        ? api.readAloudRecordStart(chapterId)
        : at === 'end'
          ? api.readAloudRecordStartAtEnd(chapterId)
          : api.readAloudRecordStartAt(chapterId, at));
      if (result.outcome === 'refused') {
        const answer = refused(result.message, 'recordStart', result.reason === 'track_missing');
        return result.reason === 'unconfirmed' ? { ...answer, unconfirmed: true } : answer;
      }
      return {
        ...done(true, 0, result.message),
        ...(result.position === undefined ? {} : { position: result.position }),
        ...(result.appended ? { appended: true } : {}),
        ...(result.trackGuid ? { trackGuid: result.trackGuid } : {}),
      };
    },
    async recordStop(dawTake) {
      const result = await (dawTake ? api.readAloudRecordStopDawTake() : api.readAloudRecordStop());
      // The points the take left in the DAW's undo history, which the Booth's Undo takes back; an older host or script reports none.
      if (result.outcome !== 'refused') return done(true, result.undoPoints ?? 0, result.message);
      const answer = refused(result.message, 'recordStop');
      return result.reason === 'not_our_recording' ? { ...answer, notOurs: true } : answer;
    },
    async useTake(chapterId, firstToken, lastToken, candidateId) {
      const result = await api.workspaceUseTake(chapterId, firstToken, lastToken, candidateId);
      if (result.outcome === 'refused') {
        const answer = refused(result.message, 'useTake', result.reason === 'stale');
        const off = dawOffCode(result.reason);
        return off ? { ...answer, code: off } : answer;
      }
      return done(result.changed, result.changed ? 1 : 0, result.message);
    },
    /** The binding answers a DawResult already, with code `stale` for a kept take it no longer offers (the #1164 mapping). */
    hideTakes: (chapterId, firstToken, lastToken, keepCandidateId) => api.workspaceHideTakes(chapterId, firstToken, lastToken, keepCandidateId),
    /** The bindings answer a DawResult already: the host resolves the take, and code `stale` marks one it no longer offers. */
    previewTake: (chapterId, firstToken, lastToken, candidateId) => api.workspacePreviewTake(chapterId, firstToken, lastToken, candidateId),
    stopPreview: () => api.dawStopFilePreview(),
    subscribePreview: (onUpdate) => api.subscribeDawPreview(onUpdate),
    /** The binding answers a DawResult already: it looks up the track, checks `at` and holds the confirmation rule itself. */
    roll: (chapterId, at, opts) => api.dawRoll(chapterId, at, opts?.confirmed ?? false),
    /** The binding answers a DawResult already: it resolves the range to an item and its times on the host. */
    deleteRange: ({ chapterId, firstToken, lastToken, mode, fadeMs, padMs = 0, roomTone = false, said = [] }) =>
      api.dawDeleteRange(chapterId, firstToken, lastToken, mode, fadeMs, padMs, roomTone, said),
    /** The binding answers a DawResult already: it looks the item up on the chapter's track and checks the gap is inside it. */
    trimRange: ({ chapterId, itemId, start, end, fadeMs }) => api.dawTrimRange(chapterId, itemId, start, end, fadeMs),
    locateGaps: (chapterId, gaps) => api.dawLocateGaps(chapterId, gaps),
    /** The bindings answer a DawResult already: they resolve the range on the host and check the chain against the DAW's list. */
    applyFxToRange: ({ chapterId, firstToken, lastToken, chainName, fadeMs }) => api.dawApplyFxToRange(chapterId, firstToken, lastToken, chainName, fadeMs),
    removeFxFromRange: ({ chapterId, firstToken, lastToken, chainName }) => api.dawRemoveFxFromRange(chapterId, firstToken, lastToken, chainName),
    /** The bindings answer already and take the words and the chain only: the host resolves the item, and the DAW the piece it is on. */
    fxRangeParams: ({ chapterId, firstToken, lastToken, chainName }) => api.dawFxRangeParams(chapterId, firstToken, lastToken, chainName),
    setFxRangeParam: ({ chapterId, firstToken, lastToken, chainName, fx, index, value }) =>
      api.dawSetFxRangeParam(chapterId, firstToken, lastToken, chainName, fx, index, value),
    bypassFxRange: ({ chapterId, firstToken, lastToken, chainName }, bypass) => api.dawBypassFxRange(chapterId, firstToken, lastToken, chainName, bypass),
    compareFxRange: ({ chapterId, firstToken, lastToken, chainName }) => api.dawCompareFxRange(chapterId, firstToken, lastToken, chainName),
    stopFxCompare: () => api.dawStopFxCompare(),
    /** The bindings answer already and take the words and the fade only: the host resolves the item, and the DAW the piece it split off. */
    chooseFxForRange: ({ chapterId, firstToken, lastToken, fadeMs }) => api.dawChooseFxForRange(chapterId, firstToken, lastToken, fadeMs),
    chosenFxForRange: ({ chapterId, firstToken, lastToken }) => api.dawChosenFxForRange(chapterId, firstToken, lastToken),
    /** The bindings answer a DawResult already and take passage ids only: the host rebuilds the plan from what the DAW reports now. */
    stackTakes: ({ chapterId, groups }) =>
      api.dawStackTakes(
        chapterId,
        groups.map((group) => group.passageId),
      ),
    unstackTakes: ({ chapterId, groups }) =>
      api.dawUnstackTakes(
        chapterId,
        groups.map((group) => group.passageId),
      ),
    /** The binding answers a DawResult already: it looks the take up on the chapter's track and checks the cut is inside it. */
    splitTake: (chapterId, takeId, at) => api.dawSplitTake(chapterId, takeId, at),
    /** The binding answers a DawResult already: it looks the take up on the chapter's track and checks each stretch is inside it. */
    reduceRangeGain: ({ chapterId, takeId, stretches, reduceDb }) => api.dawReduceRangeGain(chapterId, takeId, stretches, reduceDb),
    /** The binding answers a DawResult already: it looks the take up on the chapter's track and checks each click is inside it. */
    repairClick: ({ chapterId, takeId, clicks }) => api.dawRepairClick(chapterId, takeId, clicks),
    /** The binding answers `unknown` itself for a capability it refuses; a call that fails is `unknown` too, so a read never rejects. */
    async lastAction(action) {
      try {
        return await api.dawLastAction(action);
      } catch {
        return 'unknown';
      }
    },
    /** The binding answers a DawResult already: the host checks the action and the DAW reads its own history before each step. */
    undoLast: (action, steps) => api.dawUndoLast(action, steps),
    /** The binding answers a DawResult already and takes nothing: the host sends the project file it is linked to. */
    saveProject: () => api.dawSaveProject(),
    newerTake: (chapterId) => api.chapterNewerTake(chapterId),
    openProject: () => api.dawOpenProject(),
    /** The bindings answer a DawResult already and take ids only: the host resolves the window and the track itself. */
    backupAround: ({ chapterId, firstToken, lastToken, label, said = [] }) => api.dawBackupAround(chapterId, firstToken, lastToken, label, said),
    restoreBackup: (backupId) => api.dawRestoreBackup(backupId),
    backups: async () => (await api.dawBackups()).backups,
    /** WorkspaceListFXChains, the list the Add FX menu shows, named for the launch's DAW. */
    async fxChains() {
      const [capabilities, listing] = await Promise.all([api.dawCapabilities(), api.workspaceListFXChains()]);
      return fxListOf(capabilities, listing.names);
    },
    async addMarker(findingId) {
      const result = await api.findingsAddMarker(findingId);
      if (result.outcome === 'refused') return refused(result.message, 'addMarker', result.reason === 'stale');
      return result.outcome === 'added' ? done(true, 1) : done(false, 0);
    },
    ...hostPickupMarkers(api),
    /** The bindings answer a DawResult already and take the file id only: the host finds the file and its stretch in its last run. */
    playQuietest: (fileId) => api.masterPlayQuietest(fileId),
    openFile: (fileId) => api.masterOpenInDaw(fileId),
  };
}

/** A stack or un-stack as the host answers it on `setup`: the stack_takes sentence first, then a passage `project` does not list (code
 * stale), then nothing to move; then the takes the request's plan moves, by the capability's mode. */
function restack(setup: DawCapabilities, project: DawProject, { chapterId, groups }: StackRequest, unstack: boolean): DawResult {
  const call = unstack ? 'unstackTakes' : 'stackTakes';
  const sentence = unavailable(setup, 'stack_takes', call);
  if (sentence) return refused(sentence, call);
  const known = project.passageIds ?? [];
  if (!project.chapterIds.includes(chapterId) || groups.some((group) => !known.includes(group.passageId))) {
    return refused(DAW_ANSWERS.stackNotAPassage, call, true);
  }
  const takes = groups.reduce((sum, group) => sum + group.moves.length, 0);
  if (takes === 0) return refused(nothingToStackOf(setup), call);
  const stack = stackOf(setup, takes, unstack);
  return { ...done(true, stack.undoSteps, stack.message), ...(stack.steps ? { steps: stack.steps } : {}) };
}

/** The capability's own sentence when it is not available, else null. */
function unavailable(capabilities: DawCapabilities, name: string, call: string): string | null {
  const support = capabilities.capabilities[name];
  if (support?.available) return null;
  if (!support?.message) throw new Error(`${call}: the setup gives no sentence for ${name}`);
  return support.message;
}

/** The track the mock says a take is on, as the host's golden start answers it. */
const MOCK_CHAPTER_TRACK = '{11111111-1111-4111-8111-111111111111}';

/** The mock, driven by one setup from `fixtures/daw.ts`. It refuses what the host refuses, with the host's sentences, and answers the rest as the host does.
 * `projectState` defaults to the setup's own from the fixtures. */
export function createMockDawClient(
  setup: DawCapabilities,
  project: DawProject = DAW_PROJECT,
  projectState: DawProjectState = projectStateOf(setup),
): DawClient {
  const history = new MockUndoHistory();
  const client = mockDawCalls(setup, project, projectState);
  return codedOff(setup, { ...client, ...recordingUndo(client, history), ...mockUndoLast(setup, history) });
}

/** As the host does (`dawport.RefusedSupport`): a refusal in the sentence of a capability that is off because the DAW is carries `daw_off`. */
function codedOff(setup: DawCapabilities, client: DawClient): DawClient {
  const off = new Set(Object.values(setup.capabilities).flatMap((support) => (dawOffCode(support.reason) ? [support.message] : [])));
  if (off.size === 0) return client;
  const coded = (answer: unknown): unknown => {
    const held = answer as (Partial<DawResult> & { result?: unknown }) | null;
    if (held?.result) return { ...held, result: coded(held.result) };
    return held?.refused && off.has(held.refused) ? { ...held, code: 'daw_off' } : answer;
  };
  const wrapped = Object.entries(client).map(([name, call]) => [
    name,
    (...args: never[]) => {
      const answer: unknown = (call as (...a: never[]) => unknown)(...args);
      return answer instanceof Promise ? answer.then(coded) : answer;
    },
  ]);
  return Object.fromEntries(wrapped) as DawClient;
}

/** The mock's calls, each answering as the host does; createMockDawClient adds the undo history over them. */
function mockDawCalls(setup: DawCapabilities, project: DawProject, projectState: DawProjectState): Omit<DawClient, 'lastAction' | 'undoLast'> {
  return {
    capabilities: () => Promise.resolve(setup),
    projectState: () => Promise.resolve(projectState),
    newerTake: () => Promise.resolve({ newer: false }),
    async recordStart(chapterId, from) {
      // The mock keeps no last stop, so a start from the end is a plain one.
      const at = from === 'end' ? undefined : from;
      if (at !== undefined && (!Number.isFinite(at) || at < 0)) return refused(DAW_ANSWERS.recordBadTime, 'recordStart');
      const sentence = unavailable(setup, 'record', 'recordStart');
      if (sentence) return refused(sentence, 'recordStart');
      // The host places the cursor at a punch with the punch role, so a start at a time needs that capability too.
      const punch = at === undefined ? null : unavailable(setup, 'punch', 'recordStart');
      if (punch) return refused(punch, 'recordStart');
      if (!project.chapterIds.includes(chapterId)) return refused(DAW_ANSWERS.noTrack, 'recordStart', true);
      // The mock's track is empty, so a plain start begins at 0, as the host's golden does.
      const started = { position: at ?? 0, trackGuid: MOCK_CHAPTER_TRACK };
      return at === undefined ? { ...done(true, 0), ...started } : { ...done(true, 0, recordingFromAnswer(at)), ...started };
    },
    async saveProject() {
      const sentence = unavailable(setup, 'save_project', 'saveProject');
      return sentence ? refused(sentence, 'saveProject') : { ...done(false, 0), message: DAW_ANSWERS.projectSaved };
    },
    async openProject() {
      const sentence = unavailable(setup, 'open_project', 'openProject');
      return sentence ? refused(sentence, 'openProject') : { ...done(false, 0), message: DAW_ANSWERS.projectOpened };
    },
    async recordStop() {
      const sentence = unavailable(setup, 'record', 'recordStop');
      // A stop leaves one undo point in the DAW's history (REAPER's "Recorded media"); the Booth journals it only when a DAW records.
      return sentence ? refused(sentence, 'recordStop') : done(true, 1);
    },
    async useTake(chapterId, _firstToken, _lastToken, candidateId) {
      const sentence = unavailable(setup, 'takes', 'useTake');
      if (sentence) return refused(sentence, 'useTake');
      if (!project.chapterIds.includes(chapterId) || !project.candidateIds.includes(candidateId)) return refused(DAW_ANSWERS.staleTake, 'useTake', true);
      return done(true, 1, DAW_ANSWERS.takeUsed);
    },
    async hideTakes(chapterId, _firstToken, _lastToken, keepCandidateId) {
      const sentence = unavailable(setup, 'takes', 'hideTakes');
      if (sentence) return refused(sentence, 'hideTakes');
      if (!project.chapterIds.includes(chapterId) || !project.candidateIds.includes(keepCandidateId)) return refused(DAW_ANSWERS.staleHide, 'hideTakes', true);
      const hidden = takesHiddenOf(setup, project.otherTakes?.[keepCandidateId] ?? 1);
      return done(hidden.changed, hidden.changed ? 1 : 0, hidden.message);
    },
    async roll(chapterId, at, opts = {}) {
      const sentence = unavailable(setup, 'punch', 'roll');
      if (sentence) return refused(sentence, 'roll');
      if (!Number.isFinite(at) || at < 0) return refused(DAW_ANSWERS.rollBadTime, 'roll');
      if (!project.chapterIds.includes(chapterId)) return refused(DAW_ANSWERS.rollStale, 'roll', true);
      if (setup.capabilities.punch?.destructive && !opts.confirmed) return refused(DAW_ANSWERS.rollConfirm, 'roll');
      const rolled = rolledOf(setup, at);
      return done(true, rolled.undoSteps, rolled.message);
    },
    async deleteRange({ chapterId, firstToken, lastToken, mode, fadeMs, padMs = 0, roomTone = false, said = [] }) {
      const sentence = unavailable(setup, 'cut_range', 'deleteRange');
      if (sentence) return refused(sentence, 'deleteRange');
      if (mode !== 'close' && mode !== 'gap') return refused(DAW_ANSWERS.cutBadMode, 'deleteRange');
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > MAX_CUT_FADE_MS) return refused(DAW_ANSWERS.cutBadFade, 'deleteRange');
      if (!Number.isInteger(padMs) || padMs < 0 || padMs > MAX_CUT_PAD_MS) return refused(DAW_ANSWERS.cutBadPad, 'deleteRange');
      if (roomTone && mode !== 'gap') return refused(DAW_ANSWERS.cutRoomToneNeedsGap, 'deleteRange');
      if (!project.chapterIds.includes(chapterId) || noRange(firstToken, lastToken, said.length)) return refused(DAW_ANSWERS.rangeStale, 'deleteRange', true);
      const cut = rangeCutOf(setup, (firstToken < 0 ? 0 : lastToken - firstToken + 1) + said.length);
      return { ...done(true, cut.undoSteps, cut.message), ...(cut.steps ? { steps: cut.steps } : {}) };
    },
    async trimRange({ chapterId, itemId, start, end, fadeMs }) {
      const sentence = unavailable(setup, 'cut_range', 'trimRange');
      if (sentence) return refused(sentence, 'trimRange');
      const answer = trimRangeAnswerOf(setup, project, chapterId, itemId, start, end, fadeMs);
      return 'refused' in answer ? refused(answer.refused, 'trimRange', answer.stale) : answer.result;
    },
    // The mock reads no track, so each gap is where it was asked.
    async locateGaps(_chapterId, gaps) {
      return { places: gaps.map((gap) => ({ ...gap })) };
    },
    async applyFxToRange({ chapterId, firstToken, lastToken, chainName, fadeMs }) {
      const sentence = unavailable(setup, 'fx_range', 'applyFxToRange');
      if (sentence) return refused(sentence, 'applyFxToRange');
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > MAX_CUT_FADE_MS) return refused(DAW_ANSWERS.cutBadFade, 'applyFxToRange');
      if (!project.chapterIds.includes(chapterId) || firstToken < 0 || lastToken < firstToken) return refused(DAW_ANSWERS.rangeStale, 'applyFxToRange', true);
      if (!(project.fxChains ?? []).includes(chainName)) return refused(DAW_ANSWERS.fxBadChain, 'applyFxToRange');
      const fx = fxRangeOf(setup, chainName, lastToken - firstToken + 1);
      return { ...done(true, fx.undoSteps, fx.message), ...(fx.steps ? { steps: fx.steps } : {}) };
    },
    async removeFxFromRange({ chapterId, firstToken, lastToken, chainName }) {
      const sentence = unavailable(setup, 'fx_range', 'removeFxFromRange');
      if (sentence) return refused(sentence, 'removeFxFromRange');
      if (!project.chapterIds.includes(chapterId) || firstToken < 0 || lastToken < firstToken)
        return refused(DAW_ANSWERS.rangeStale, 'removeFxFromRange', true);
      if (chainName === DAW_CHOSEN_CHAIN) {
        const off = fxChosenRemovedOf(setup);
        return 'refused' in off ? refused(off.refused, 'removeFxFromRange') : off.result;
      }
      if (!plainChainName(chainName)) return refused(DAW_ANSWERS.fxBadChain, 'removeFxFromRange');
      const fx = fxRangeRemovedOf(setup, chainName);
      return { ...done(true, fx.undoSteps, fx.message), ...(fx.steps ? { steps: fx.steps } : {}) };
    },
    async fxRangeParams({ chapterId, firstToken, lastToken, chainName }) {
      const none = (result: DawResult): DawFxRangeSettings => ({ result, settings: [], truncated: false, bypassed: false });
      const refusal = fxTargetRefusal(setup, project, { chapterId, firstToken, lastToken, chainName }, 'fxRangeParams');
      if (refusal) return none(refusal);
      const answer = fxRangeParamsAnswerOf(setup, chainName);
      return 'refused' in answer ? none(refused(answer.refused, 'fxRangeParams')) : answer.settings;
    },
    async setFxRangeParam(change) {
      const refusal = fxTargetRefusal(setup, project, change, 'setFxRangeParam');
      if (refusal) return refusal;
      const answer = fxRangeSetAnswerOf(setup, change.chainName, change.fx, change.index, change.value);
      return 'refused' in answer ? refused(answer.refused, 'setFxRangeParam') : answer.result;
    },
    async bypassFxRange(target, bypass) {
      const refusal = fxTargetRefusal(setup, project, target, 'bypassFxRange');
      if (refusal) return refusal;
      const answer = fxRangeBypassAnswerOf(setup, target.chainName, bypass);
      return 'refused' in answer ? refused(answer.refused, 'bypassFxRange') : answer.result;
    },
    async compareFxRange(target) {
      const refusal = fxTargetRefusal(setup, project, target, 'compareFxRange');
      if (refusal) return { result: refusal, pass: 0 };
      const answer = fxRangeCompareAnswerOf(setup, target.chainName);
      return 'refused' in answer ? { result: refused(answer.refused, 'compareFxRange'), pass: 0 } : answer.compare;
    },
    async stopFxCompare() {
      const sentence = unavailable(setup, 'fx_range', 'stopFxCompare');
      return sentence ? refused(sentence, 'stopFxCompare') : fxCompareStopAnswerOf(setup);
    },
    async chooseFxForRange({ chapterId, firstToken, lastToken, fadeMs }) {
      const sentence = unavailable(setup, 'fx_range', 'chooseFxForRange');
      if (sentence) return refused(sentence, 'chooseFxForRange');
      if (!Number.isInteger(fadeMs) || fadeMs < 0 || fadeMs > MAX_CUT_FADE_MS) return refused(DAW_ANSWERS.cutBadFade, 'chooseFxForRange');
      if (!project.chapterIds.includes(chapterId) || firstToken < 0 || lastToken < firstToken) return refused(DAW_ANSWERS.rangeStale, 'chooseFxForRange', true);
      const opened = fxChooseAnswerOf(setup, lastToken - firstToken + 1);
      return 'refused' in opened ? refused(opened.refused, 'chooseFxForRange') : opened.result;
    },
    async chosenFxForRange(target) {
      const none = (result: DawResult): DawFxRangeChoice => ({ result, fx: [], label: '', chainOpen: false, truncated: false });
      const refusal = fxTargetRefusal(setup, project, { ...target, chainName: DAW_CHOSEN_CHAIN }, 'chosenFxForRange');
      if (refusal) return none(refusal);
      const answer = fxChosenAnswerOf(setup);
      return 'refused' in answer ? none(refused(answer.refused, 'chosenFxForRange')) : answer.choice;
    },
    stackTakes: (request) => Promise.resolve(restack(setup, project, request, false)),
    unstackTakes: (request) => Promise.resolve(restack(setup, project, request, true)),
    async splitTake(chapterId, takeId, at) {
      const sentence = unavailable(setup, 'takes', 'splitTake');
      if (sentence) return refused(sentence, 'splitTake');
      if (!Number.isFinite(at) || at < 0) return refused(DAW_ANSWERS.splitBadTime, 'splitTake');
      const take = project.chapterIds.includes(chapterId) ? project.splitTakes?.[takeId] : undefined;
      if (!take) return refused(splitStaleOf(setup).gone, 'splitTake', true);
      if (at <= take.start || at >= take.start + take.length) return refused(splitStaleOf(setup).outside, 'splitTake', true);
      const split = takeSplitOf(setup);
      return 'refused' in split ? refused(split.refused, 'splitTake') : done(true, 1, split.message);
    },
    async reduceRangeGain({ chapterId, takeId, stretches, reduceDb }) {
      const sentence = unavailable(setup, 'range_gain', 'reduceRangeGain');
      if (sentence) return refused(sentence, 'reduceRangeGain');
      const answer = rangeGainAnswerOf(setup, project, chapterId, takeId, stretches, reduceDb);
      return 'refused' in answer ? refused(answer.refused, 'reduceRangeGain', answer.stale) : answer.result;
    },
    async repairClick({ chapterId, takeId, clicks }) {
      const sentence = unavailable(setup, 'click_repair', 'repairClick');
      if (sentence) return refused(sentence, 'repairClick');
      const answer = repairClickAnswerOf(setup, project, chapterId, takeId, clicks);
      return 'refused' in answer ? refused(answer.refused, 'repairClick', answer.stale) : answer.result;
    },
    ...mockBackups(setup, project),
    ...mockMasterFiles(setup, project),
    async fxChains() {
      const sentence = unavailable(setup, 'fx_chains', 'fxChains');
      if (sentence) throw new Error(sentence);
      return fxListOf(setup, project.fxChains ?? []);
    },
    async addMarker(findingId) {
      const sentence = unavailable(setup, 'markers', 'addMarker');
      if (sentence) return refused(sentence, 'addMarker');
      if (!project.findingIds.includes(findingId)) throw new Error(`no finding ${findingId} in the project`);
      return done(true, 1);
    },
    ...mockPickupMarkers(setup),
  };
}

/** The DAW edits that add an undo point, each answering as `client` does and leaving on `history` the label REAPER's script closes its
 * block with when it added one (MOCK_DAW_UNDO_LABELS). */
function recordingUndo(
  client: Omit<DawClient, 'lastAction' | 'undoLast'>,
  history: MockUndoHistory,
): Pick<
  DawClient,
  | 'recordStop'
  | 'useTake'
  | 'hideTakes'
  | 'deleteRange'
  | 'trimRange'
  | 'applyFxToRange'
  | 'removeFxFromRange'
  | 'setFxRangeParam'
  | 'bypassFxRange'
  | 'stackTakes'
  | 'unstackTakes'
  | 'splitTake'
  | 'reduceRangeGain'
  | 'repairClick'
  | 'addMarker'
  | 'addPickupMarkers'
  | 'setPickupMarkerDone'
> {
  const labels = MOCK_DAW_UNDO_LABELS;
  const record =
    <A extends unknown[]>(label: string | ((...args: NoInfer<A>) => string), call: (...args: A) => Promise<DawResult>) =>
    async (...args: A) =>
      history.record(typeof label === 'string' ? label : label(...args), await call(...args));
  return {
    recordStop: record(labels.recordedMedia, client.recordStop),
    useTake: record(labels.useTake, client.useTake),
    hideTakes: record(labels.hideTakes, client.hideTakes),
    deleteRange: record(labels.cut, client.deleteRange),
    trimRange: record(labels.cut, client.trimRange),
    applyFxToRange: record(labels.addChain, client.applyFxToRange),
    removeFxFromRange: record(labels.removeChain, client.removeFxFromRange),
    setFxRangeParam: record(labels.setParam, client.setFxRangeParam),
    bypassFxRange: record((_target: FxRangeTarget, bypass: boolean) => (bypass ? labels.bypass : labels.enable), client.bypassFxRange),
    stackTakes: record(labels.stack, client.stackTakes),
    unstackTakes: record(labels.unstack, client.unstackTakes),
    splitTake: record(labels.split, client.splitTake),
    reduceRangeGain: record(labels.reduceGain, client.reduceRangeGain),
    repairClick: record(labels.repairClicks, client.repairClick),
    addMarker: record(labels.addMarker, client.addMarker),
    addPickupMarkers: record(labels.importPickups, client.addPickupMarkers),
    setPickupMarkerDone: record((_ref: string, isDone: boolean) => (isDone ? labels.resolvePickup : labels.reopenPickup), client.setPickupMarkerDone),
  };
}

/** lastAction and undoLast over the mock's undo history, as bindings_daw_undo_last.go answers them: the undo_last capability's refusal is
 * `unknown` for a read and its sentence for an undo, and an action the host does not know is `unknown` for a read and rejects an undo. */
function mockUndoLast(setup: DawCapabilities, history: MockUndoHistory): Pick<DawClient, 'lastAction' | 'undoLast'> {
  return {
    async lastAction(action) {
      if (!knownActionKind(action) || !setup.capabilities.undo_last?.available) return 'unknown';
      return history.lastAction(action);
    },
    async undoLast(action, steps) {
      if (!knownActionKind(action)) throw new Error(`${String(action)} is not an action the app can read or undo in the DAW`);
      const sentence = unavailable(setup, 'undo_last', 'undoLast');
      if (sentence) return refused(sentence, 'undoLast');
      return history.undoLast(setup, action, steps);
    },
  };
}

/** The backups calls over a table the mock keeps as the Audacity adapter does: the backups sentence first, then a label the host would
 * not keep, then a chapter `project` does not list or tokens that are no range (code stale). The list answers on any setup. */
function mockBackups(setup: DawCapabilities, project: DawProject): Pick<DawClient, 'backupAround' | 'restoreBackup' | 'backups'> {
  const table = new MockBackupTable();
  return {
    async backupAround({ chapterId, firstToken, lastToken, label, said = [] }) {
      const sentence = unavailable(setup, 'backups', 'backupAround');
      if (sentence) return refused(sentence, 'backupAround');
      if (!backupLabelOk(label)) return refused(DAW_ANSWERS.backupLabel, 'backupAround');
      if (!project.chapterIds.includes(chapterId) || noRange(firstToken, lastToken, said.length)) return refused(DAW_ANSWERS.rangeStale, 'backupAround', true);
      return table.backup(setup, chapterId, firstToken, lastToken, label);
    },
    async restoreBackup(backupId) {
      const sentence = unavailable(setup, 'backups', 'restoreBackup');
      if (sentence) return refused(sentence, 'restoreBackup');
      return table.restore(setup, backupId);
    },
    backups: () => Promise.resolve(table.list()),
  };
}

/** Play the quietest 5 s and Open in the DAW over `project`'s last measurement as bindings_master_files.go answers them: the capability's
 * sentence first, then a file not in that run (code stale), then a file with no quietest window. */
function mockMasterFiles(setup: DawCapabilities, project: DawProject): Pick<DawClient, 'playQuietest' | 'openFile' | 'previewTake' | 'stopPreview'> {
  return {
    async previewTake(chapterId, _firstToken, _lastToken, candidateId) {
      if (!project.chapterIds.includes(chapterId) || !project.candidateIds.includes(candidateId)) {
        return refused(DAW_ANSWERS.takePreviewNotOffered, 'previewTake', true);
      }
      const sentence = unavailable(setup, 'file_preview', 'previewTake');
      return sentence ? refused(sentence, 'previewTake') : done(false, 0, filePreviewAnswer(`${candidateId}.wav`, 0, 4));
    },
    async stopPreview() {
      const sentence = unavailable(setup, 'file_preview', 'stopPreview');
      return sentence ? refused(sentence, 'stopPreview') : done(false, 0, DAW_ANSWERS.fileStopped);
    },
    async playQuietest(fileId) {
      const sentence = unavailable(setup, 'file_preview', 'playQuietest');
      if (sentence) return refused(sentence, 'playQuietest');
      const file = project.measuredFiles?.find((candidate) => candidate.path === fileId);
      if (!file) return refused(DAW_ANSWERS.masterNotInRun, 'playQuietest', true);
      const stretch = quietestOf(file);
      return 'refused' in stretch ? refused(stretch.refused, 'playQuietest') : done(false, 0, stretch.message);
    },
    async openFile(fileId) {
      const sentence = unavailable(setup, 'file_reveal', 'openFile');
      if (sentence) return refused(sentence, 'openFile');
      if (!project.measuredFiles?.some((candidate) => candidate.path === fileId)) return refused(DAW_ANSWERS.masterNotInRun, 'openFile', true);
      return done(false, 0, fileRevealOf(setup, fileId));
    },
  };
}

/** The pickup marker calls over a marker list the mock keeps as the DAW would, answering with the host's sentences. */
function mockPickupMarkers(setup: DawCapabilities): Pick<DawClient, 'addPickupMarkers' | 'setPickupMarkerDone' | 'readPickupMarkers'> {
  const refs = new PickupRefs();
  let markers: PickupMarker[] = [];
  const near = (start: number, state?: PickupMarkerState) =>
    markers
      .filter((marker) => Math.abs(marker.start - start) <= PICKUP_TOLERANCE && (state === undefined || marker.state === state))
      .sort((a, b) => Math.abs(a.start - start) - Math.abs(b.start - start))[0];
  return {
    async addPickupMarkers(items) {
      const sentence = unavailable(setup, 'pickups', 'addPickupMarkers');
      if (sentence) return refused(sentence, 'addPickupMarkers');
      if (items.length === 0) return done(false, 0);
      const fresh = items.filter((item) => !near(item.start));
      markers = [...markers, ...fresh.map((item) => ({ start: item.start, state: 'open' as const, tag: item.tag, note: item.note }))];
      refs.marked(items, fresh.length === items.length);
      return done(fresh.length > 0, fresh.length > 0 ? 1 : 0, pickupsImportedAnswer(fresh.length, items.length - fresh.length));
    },
    async setPickupMarkerDone(ref, isDone) {
      const sentence = unavailable(setup, 'pickups', 'setPickupMarkerDone');
      if (sentence) return refused(sentence, 'setPickupMarkerDone');
      const known = refs.get(ref);
      const want: PickupMarkerState = isDone ? 'done' : 'open';
      if (!known || known.state === want) return done(false, 0, NOTHING_TO_CHANGE);
      const marker = near(known.start, isDone ? 'open' : 'done');
      if (!marker) return refused(isDone ? DAW_ANSWERS.noOpenPickup : DAW_ANSWERS.noResolvedPickup, 'setPickupMarkerDone');
      markers = markers.map((each) => (each === marker ? { ...each, state: want } : each));
      refs.set(ref, want);
      return done(true, 1, isDone ? DAW_ANSWERS.pickupResolved : DAW_ANSWERS.pickupReopened);
    },
    async readPickupMarkers() {
      const sentence = unavailable(setup, 'pickups', 'readPickupMarkers');
      if (sentence) return { ...refused(sentence, 'readPickupMarkers'), markers: [] };
      const listed = [...markers].sort((a, b) => a.start - b.start);
      const open = listed.filter((marker) => marker.state === 'open').length;
      return { ...done(false, 0, pickupMarkersReadAnswer(open, listed.length - open)), markers: refs.read(listed) };
    },
  };
}
