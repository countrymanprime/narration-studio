import { dawUndoRefusal, PROJECT_CHANGED, takeBackUnsaved } from '../../../../studio/journal/createJournal';
import { DAW_RESULT_MAX_UNDO_STEPS, type DawResult } from '../../../../api/contracts/daw';
import type { EditCut, EditCutRequest, EditCutsApi } from '../../../../api/contracts/editCuts';
import type { DawClient } from '../../../../ports/daw';
import type { Command, Result, StillOpen } from '../../../../studio/journal/createJournal';
import { clock } from '../../../../clock';
import { noAudioFor, type Range, type SelSummary } from '../../model';
import { cutWordsOf, type RangeLocator, inTitle, inTitleReason } from '../common/locate';
import type { RangePlan } from '../common/rangePlan';
import { appliedSpan, subWordNote } from '../common/spanRequest';
import type { Span } from '../../ribbon/rangeMath';
import { plural } from '../../../../plural';

export interface CutOptions {
  /** `close` moves the later audio up by the cut's length; `gap` leaves room tone and moves nothing. */
  mode: 'close' | 'gap';
  /** The crossfade at the join, in milliseconds. */
  fadeMs: number;
  /** Milliseconds of audio kept at each edge of the cut, so the cut is shorter by twice this. */
  padMs?: number;
}
export const DEFAULT_CUT: CutOptions = { mode: 'close', fadeMs: 12 };
export const FADE_CHOICES = [0, 6, 12, 25] as const;
export const PAD_CHOICES = [0, 50, 100] as const;

export const CUT_ALREADY = 'These words are cut already.';
/** A cut asked for while another of some of its words was running: nothing of it is sent (#4509). */
const someCut = (mute: boolean): string =>
  `Some of these words are cut already, so nothing was ${mute ? 'muted' : 'deleted'}. Select the others and try again.`;
/** A mute keeps the audio, which the DAW's answer to a gap cut does not say (#4509). */
const mutedSentence = (n: number, dawName: string): string => `Muted ${plural(n, 'word', 'words')} in ${dawName}. ${n === 1 ? 'Its' : 'Their'} audio is kept.`;
export const NO_AUDIO = 'There is no audio for these words.';
export const NO_PLACE = 'These words cannot be cut: their place in the audio is not known.';
/** Said when a selection spans paragraphs and one of them holds only words with no place: those before were cut (keyboard walkthrough of #4253). */
const NO_PLACE_LEFT = 'The words before these were cut. These have no known place in the audio, so they and the words after them were left.';
export const NO_BACKUP = 'The audio could not be backed up, so nothing was changed.';
const CHECKING = 'Checking what the DAW can do.';

type Acting = Exclude<RangePlan, { kind: 'refused' }>;

/** A step run before the DAW is asked, for every range at once; a refusal stops the cut with nothing changed. */
export interface BeforeCutStep {
  name: string;
  run(context: { chapterId: string; ranges: readonly Range[]; label: string }): Promise<Result<unknown>>;
}

/** The steps a DAW that changes the audio itself runs before a cut. The backup slice appends its backup here; with none, such a cut is refused. */
export const beforeCut: BeforeCutStep[] = [];

/** The history entry's name: "Deleted 3 words and their audio at 0:12", or "Muted 3 words at 0:12". */
function cutLabel(n: number, start: number, mute: boolean): string {
  return `${mute ? 'Muted' : 'Deleted'} ${plural(n, 'word', 'words')}${mute ? '' : ` and ${n === 1 ? 'its' : 'their'} audio`} at ${clock(start, { full: true })}`;
}

/** Why these words cannot be cut, in words; '' when they can. */
export function cutRefusal(plan: RangePlan | null, sum: SelSummary, locator: RangeLocator): string {
  if (!plan) return CHECKING;
  if (plan.kind === 'refused') return plan.reason;
  if (inTitle(sum)) return inTitleReason(plan.kind === 'recorder' ? null : plan.dawName);
  if (!sum.audible.length) return sum.hasCut ? CUT_ALREADY : noAudioFor(sum);
  if (sum.ranges.some((r) => !cutWordsOf(locator, r))) return NO_PLACE;
  return '';
}

export interface CutAsk {
  chapterId: string;
  /** The words, snapped, one range for each paragraph. */
  summary: SelSummary;
  options: CutOptions;
  mute: boolean;
  locator: RangeLocator;
  /**
   * The exact time range the narrator drew, when it came from the waveform. The DAW takes words by their tokens, so it never sees this: the
   * words are `summary`'s, and a range with an edge inside a word is said so in the answer (`subWordNote`) instead of being cut as drawn.
   */
  span?: Span;
}

export interface CutDeps {
  daw: Pick<DawClient, 'deleteRange' | 'undoLast'>;
  log: Pick<EditCutsApi, 'editingCutCheck' | 'editingCutRecord' | 'editingCutRemove'>;
  /** The chapter's cuts after each record or removal, so the page strikes the words and rebuilds its times. */
  onCuts: (cuts: EditCut[]) => void;
}

export interface CutDone {
  /** The cuts recorded, one for each range the DAW cut. */
  ids: string[];
  /** The DAW's sentence for the first range. */
  message: string;
  /** Why a later range was not cut; the ranges before it stay cut and are in this entry. */
  refused?: string;
  /** The undo points the DAW made for these cuts (one for each range it cut), which an undo asks it to take back. */
  undoSteps: number;
}

/** The sentence added when the DAW would not lay room tone and the cut was made with silence instead. */
const silentGap = (reason: string): string => `The gap is silent: ${reason}`;

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refusal = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });
const failed = (e: unknown): DawResult => ({ ok: false, changed: false, message: why(e), undoSteps: 0, refused: why(e) });
/** The script words a cut record names (`pid:n`), which the host checks against the manuscript. */
const scriptKeys = (r: Range): string[] => r.keys.filter((k) => /:\d+$/.test(k));
/** The words a cut record names that were said and are not in the script (`pid:xn`), with what was heard and where the host finds it. */
const saidWords = (r: Range, locator: RangeLocator) =>
  r.items
    .filter((i) => /:x\d+$/.test(i.key))
    .map((i) => {
      const index = locator.said?.(i.key);
      const token = index === undefined ? locator.spoken?.(i.key) : undefined;
      return { key: i.key, text: i.text, ...(index !== undefined ? { index } : {}), ...(token !== undefined ? { token } : {}) };
    });
/** The kind of DAW change a cut is, in the DAW port's words (`DawActionKind`). */
const CUT_KIND = 'cut_range';

/** A cut being made: the words it asks for, and which of them it had cut once it is over. */
type Running = { words: ReadonlySet<string>; done: Promise<ReadonlySet<string>> };
/** The cuts being made through each records port, so words asked for again (a mute over a delete still waiting) are not sent twice (#4509). */
const running = new WeakMap<CutDeps['log'], Set<Running>>();

/**
 * Cuts the words and their audio, one range for each paragraph, as one history entry. The DAW is asked first for each range; only a cut it
 * accepted is recorded through the Editing records, in the recording's time before any cut. A refusal of the first range changes nothing. The
 * inverse asks the DAW to undo the cuts and then forgets the records; for a DAW change the journal runs it only when the DAW's last action is
 * these cuts (docs/architecture/ui-state-and-journal.md#the-journal-and-undo).
 */
export function cutCommand(deps: CutDeps, plan: Acting, ask: CutAsk): Command<CutDone> {
  const { chapterId, summary, options, mute, locator, span } = ask;
  const mode = mute ? 'gap' : options.mode;
  const label = cutLabel(summary.audible.length, summary.start, mute);
  const recordOf = (r: Range, guid: string, undoSteps: number): EditCutRequest => ({
    pid: r.pid,
    ...(r.takeId ? { takeId: r.takeId } : {}),
    keys: scriptKeys(r),
    ...(saidWords(r, locator).length ? { said: saidWords(r, locator) } : {}),
    text: r.text,
    a: r.a,
    b: r.b,
    off0: r.off0,
    off1: r.off1,
    mode,
    fadeMs: options.fadeMs,
    daw: plan.dawName,
    guid,
    undoSteps,
  });
  async function cutRanges(stillOpen: StillOpen, made: Set<string>): Promise<Result<CutDone>> {
    // Every rule a record is held to is asked before anything is changed, so a refusal never follows a cut (#4564).
    for (const r of summary.ranges) {
      try {
        await deps.log.editingCutCheck(chapterId, recordOf(r, 'check', 0));
      } catch (e) {
        return refusal('host_refused', `These words were not ${mute ? 'muted' : 'deleted'}: ${why(e)}.`);
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
    }
    if (plan.kind === 'backup-then-daw') {
      if (!beforeCut.length) return refusal('no_backup', NO_BACKUP);
      for (const step of beforeCut) {
        const done = await step.run({ chapterId, ranges: summary.ranges, label });
        if (!done.ok) return done;
        if (!(await stillOpen())) return PROJECT_CHANGED;
      }
    }
    const ids: string[] = [];
    let undoSteps = 0;
    let message = '';
    // Room tone fills a gap that keeps its length; muting keeps the audio, so there is nothing to fill. A DAW with none refuses before changing anything.
    let roomTone = !mute && mode === 'gap';
    let silent = '';
    const partly = (reason: string): Result<CutDone> =>
      ids.length ? { ok: true, value: { ids, message, refused: reason, undoSteps } } : refusal('daw_refused', reason);
    for (const r of summary.ranges) {
      const words = cutWordsOf(locator, r);
      if (!words) return partly(ids.length ? NO_PLACE_LEFT : NO_PLACE);
      const ask = (withTone: boolean) =>
        deps.daw
          .deleteRange({
            chapterId,
            ...words,
            mode,
            fadeMs: options.fadeMs,
            ...(options.padMs ? { padMs: options.padMs } : {}),
            ...(withTone ? { roomTone: true } : {}),
          })
          .catch(failed);
      let res = await ask(roomTone);
      if (roomTone && !res.ok && res.code !== 'stale') {
        if (!(await stillOpen())) return PROJECT_CHANGED;
        // Nothing was cut: say why there is no room tone and cut again, leaving silence. Any other refusal comes back the same.
        const reason = res.refused ?? res.message;
        roomTone = false;
        res = await ask(false);
        if (res.ok) silent = silentGap(reason);
      }
      // The chapter id may name another book's chapter by now: nothing more is recorded or cut.
      if (!(await stillOpen())) return PROJECT_CHANGED;
      if (!res.ok) return ids.length ? partly(res.refused ?? res.message) : refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
      message ||= silent ? `${res.message} ${silent}` : res.message;
      if (!res.changed) continue;
      undoSteps += res.undoSteps;
      try {
        const change = await deps.log.editingCutRecord(
          chapterId,
          recordOf(r, `${chapterId}/${words.firstToken}-${words.lastToken}${words.said ? `+${words.said.join(',')}` : ''}`, res.undoSteps),
        );
        ids.push(...change.changed);
        for (const key of r.keys) made.add(`${chapterId}/${key}`);
        deps.onCuts(change.cuts);
        if (mute) message = mutedSentence(made.size, plan.dawName);
      } catch (e) {
        const steps = res.undoSteps;
        const askable = steps >= 1 && steps <= DAW_RESULT_MAX_UNDO_STEPS;
        const { takenBack, result } = await takeBackUnsaved(askable ? () => deps.daw.undoLast(CUT_KIND, steps) : undefined, {
          what: mute ? 'The mute' : 'The cut',
          why: why(e),
          dawName: plan.dawName,
          stillOpen,
        });
        if (result.ok || result.refusal.code !== 'record_failed') return result;
        if (takenBack) undoSteps -= steps;
        // With earlier ranges kept, the message over them counts what is left rather than saying nothing changed.
        if (takenBack && ids.length) {
          const total = summary.audible.length;
          return partly(
            `${total - made.size} of the ${plural(total, 'word', 'words')} ${total - made.size === 1 ? 'was' : 'were'} not ${mute ? 'muted' : 'deleted'}: ${why(e).replace(/[.\s]+$/, '')}.`,
          );
        }
        return partly(result.refusal.reason);
      }
    }
    const note = span ? subWordNote(span, appliedSpan(summary.audible)) : '';
    return ids.length
      ? { ok: true, value: { ids, message: note ? `${message} ${note}` : message, undoSteps } }
      : refusal('nothing_cut', message || CUT_ALREADY);
  }

  // The DAW has put the audio back: a retry that only has records left to forget does not ask it again (#4417).
  let dawUndone = false;
  return {
    label,
    touches: [`editing/${chapterId}/cuts`],
    daw: plan.kind !== 'recorder',
    // On a slow link the cut answers long after its question closed (#4486).
    waiting: plan.kind !== 'recorder' ? (mute ? 'Muting the words' : 'Deleting the words') : undefined,
    same: JSON.stringify(['cut', chapterId, summary.ranges, mode, options, span ?? null]),
    // The DAW's own history holds one undo point for each range it cut. More than one result reports (or none) cannot be asked for, so the entry
    // names no action and the journal refuses its undo with the DAW's own sentence.
    dawAction: ({ undoSteps }) =>
      plan.kind !== 'recorder' && undoSteps >= 1 && undoSteps <= DAW_RESULT_MAX_UNDO_STEPS ? { kind: CUT_KIND, steps: undoSteps } : undefined,
    async run(stillOpen = () => true) {
      const asked = new Set(summary.ranges.flatMap((r) => r.keys.map((k) => `${chapterId}/${k}`)));
      const others = running.get(deps.log) ?? new Set<Running>();
      running.set(deps.log, others);
      const earlier = [...others].filter((other) => [...asked].some((word) => other.words.has(word)));
      let finish: (cut: ReadonlySet<string>) => void = () => undefined;
      const mine: Running = { words: asked, done: new Promise((resolve) => (finish = resolve)) };
      // Taken before the wait, so a third ask waits for this one too.
      others.add(mine);
      const made = new Set<string>();
      try {
        if (earlier.length) {
          const cut = await Promise.all(earlier.map((other) => other.done));
          if (!(await stillOpen())) return PROJECT_CHANGED;
          const already = [...asked].filter((word) => cut.some((words) => words.has(word))).length;
          if (already) return refusal('nothing_cut', already === asked.size ? CUT_ALREADY : someCut(mute));
        }
        return await cutRanges(stillOpen, made);
      } finally {
        others.delete(mine);
        finish(made);
      }
    },
    dawSettled: () => dawUndone,
    async undo({ ids, undoSteps }, stillOpen = () => true) {
      // A cut the DAW made is taken back there first, and only if its history still ends with these cuts (the journal asked, and the DAW checks again);
      // the app's records are forgotten once the DAW has put the audio back, so the words never read as restored over audio that is still cut.
      if (plan.kind !== 'recorder' && !dawUndone) {
        // A call that fails here may still have run in the DAW, so it is not sent again (#4417).
        const res = await deps.daw.undoLast(CUT_KIND, undoSteps).catch((e: unknown) => ({ ...failed(e), code: 'unconfirmed' as const }));
        if (!res.ok) return dawUndoRefusal(res);
        dawUndone = true;
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      for (const id of [...ids].reverse()) {
        try {
          deps.onCuts((await deps.log.editingCutRemove(chapterId, id)).cuts);
        } catch (e) {
          return refusal('host_refused', why(e));
        }
      }
      return { ok: true, value: ids };
    },
  };
}
