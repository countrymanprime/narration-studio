import { DAW_CHOSEN_CHAIN, DAW_RESULT_MAX_UNDO_STEPS, type DawActionKind, type DawResult } from '../../../../api/contracts/daw';
import type { EditWordFxApi, WordFx, WordFxRequest } from '../../../../api/contracts/wordFx';
import type { DawClient, FxChoice } from '../../../../ports/daw';
import { PROJECT_CHANGED, takeBackUnsaved, type Command, type StillOpen, type Result } from '../../../../studio/journal/createJournal';
import { clock } from '../../../../clock';
import { curTime, noAudioFor, type CutSpan, type Range, type SelSummary } from '../../model';
import { tokensOf, type RangeLocator, inTitle, inTitleReason } from '../common/locate';
import type { RangePlan } from '../common/rangePlan';
import { appliedSpan, subWordNote } from '../common/spanRequest';
import type { Span } from '../../ribbon/rangeMath';
import { plural } from '../../../../plural';
import { isolatedIfRtl, stripBidi } from '../../../../visibleText';

/** The fade at each new split, in milliseconds (the mock's FX_FADE_MS). */
export const FX_FADE_MS = 8;

export const NO_AUDIO = 'There is no audio for these words.';
const CUT_ALREADY = 'These words are cut already.';
export const ONLY_SAID = 'Only words of the script can take an effect: these were said and are not in it.';
export const SPANS_TWO_TAKES = 'This selection spans two takes. An effect needs words from one take.';
export const SPANS_TWO_PARAGRAPHS = 'This selection spans two paragraphs. An effect needs words from one paragraph.';
export const NO_BACKUP = 'The audio could not be backed up, so nothing was changed.';
export const NEEDS_CONFIRM = 'The narrator has not confirmed adding this anyway, so nothing was changed.';
const CHECKING = 'Checking what the DAW can do.';

type Acting = Exclude<RangePlan, { kind: 'refused' }>;

/** A step run before the DAW is asked; a refusal stops the effect with nothing changed. A step may answer `{ backupId }`, which the record keeps. */
export interface BeforeFxStep {
  name: string;
  run(context: { chapterId: string; range: Range; label: string }): Promise<Result<unknown>>;
}

/** The steps a DAW that changes the audio itself runs before an effect. The backup slice appends its backup here; with none, such an effect is refused. */
export const beforeFx: BeforeFxStep[] = [];

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refusal = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });
const failed = (e: unknown): DawResult => ({ ok: false, changed: false, message: why(e), undoSteps: 0, refused: why(e) });
/** The words a record names: the script's (`pid:n`); a word said and not in the script has no key the record keeps. */
const scriptKeys = (keys: readonly string[]): string[] => keys.filter((k) => /:\d+$/.test(k));

/** The history entry's name: "Added Voice polish to 3 words at 0:12". */
export const addFxLabel = (chain: string, n: number, start: number): string =>
  `Added ${isolatedIfRtl(chain)} to ${plural(n, 'word', 'words')} at ${clock(start, { full: true })}`;

/** What stands in the way of confirming without being a refusal: the narrator must say "Add anyway" first. */
export interface FxOver {
  /** Effects already on some of the same words. */
  overlaps: string[];
  /** The Effects tab's cap sentence when the coverage goes over it, else ''. */
  cap: string;
  /** The sentence the dialog shows. */
  text: string;
}

export interface FxPlan {
  /** Why an effect cannot go on these words, in words; '' when it can. */
  refusal: string;
  /** The one range the effect goes on, or null while refused. */
  range: Range | null;
  /** Set when the dialog's button reads "Add anyway". */
  over: FxOver | null;
}

export interface FxPlanInput {
  /** The plan for the DAW now, or null until it has answered. */
  plan: RangePlan | null;
  summary: SelSummary;
  locator: RangeLocator;
  /** The chapter's stored effects, stale ones included (they are left out here). */
  effects: readonly WordFx[];
  /** The Effects tab's coverage cap for these words: a sentence when the effect would take the coverage over it. */
  cap?: (range: Range) => string;
}

/**
 * What adding an effect to the selected words comes to: one range, the plan's refusal, and whether it needs "Add anyway". A selection across
 * two takes (or two paragraphs) is refused with the reason, the DAW is not asked, and a DAW that changes the audio itself and has no backup step is refused.
 */
export function fxPlanFor({ plan, summary, locator, effects, cap }: FxPlanInput): FxPlan {
  const none = (reason: string): FxPlan => ({ refusal: reason, range: null, over: null });
  if (!plan) return none(CHECKING);
  if (plan.kind === 'refused') return none(plan.reason);
  if (inTitle(summary)) return none(inTitleReason(plan.kind === 'recorder' ? null : plan.dawName));
  if (!summary.audible.length) return none(summary.hasCut ? CUT_ALREADY : noAudioFor(summary));
  if (summary.ranges.length > 1) return none(new Set(summary.ranges.map((r) => r.pid)).size > 1 ? SPANS_TWO_PARAGRAPHS : SPANS_TWO_TAKES);
  const range = summary.ranges[0];
  if (!tokensOf(locator, range)) return none(ONLY_SAID);
  if (plan.kind === 'backup-then-daw' && !beforeFx.length) return none(NO_BACKUP);
  const overlaps = effects.filter((f) => !f.stale && f.keys.some((k) => range.keys.includes(k))).map((f) => f.chainName);
  const capText = cap?.(range) ?? '';
  if (!overlaps.length && !capText) return { refusal: '', range, over: null };
  const parts = [
    overlaps.length ? `${[...new Set(overlaps)].join(', ')} is already on some of these words; this chain goes on top of it.` : '',
    capText,
  ].filter(Boolean);
  return { refusal: '', range, over: { overlaps, cap: capText, text: parts.join(' ') } };
}

export interface FxAsk {
  chapterId: string;
  /** The one range, snapped. */
  range: Range;
  chain: FxChoice;
  /** Where the list came from, kept with the effect ("Your REAPER FX chains"). */
  source: string;
  locator: RangeLocator;
  /** The narrator has seen the overlap or the cap and said "Add anyway". */
  confirmedOver: boolean;
  /** The plan said it needs that. */
  needsOver: boolean;
  fadeMs?: number;
  /** The exact time range drawn on the waveform; the DAW still takes the words' tokens, so an edge inside a word is said so in the answer. */
  span?: Span;
}

export interface FxDeps {
  daw: Pick<DawClient, 'applyFxToRange' | 'removeFxFromRange' | 'undoLast'>;
  log: Pick<EditWordFxApi, 'editingWordFxRecord' | 'editingWordFxRemove'>;
  /** The chapter's effects after each record or removal, so the page underlines the words. */
  onEffects: (effects: WordFx[]) => void;
}

export interface FxDone {
  /** The effect recorded. */
  id: string;
  /** The DAW's sentence (or the recorder's). */
  message: string;
}

const recordOf = (a: FxAsk, daw: string, backupId?: string): WordFxRequest => ({
  pid: a.range.pid,
  ...(a.range.takeId ? { takeId: a.range.takeId } : {}),
  keys: scriptKeys(a.range.keys),
  text: a.range.text,
  a: a.range.a,
  b: a.range.b,
  off0: a.range.off0,
  off1: a.range.off1,
  chainId: a.chain.id,
  chainName: a.chain.name,
  source: a.source,
  fadeMs: a.fadeMs ?? FX_FADE_MS,
  daw,
  guid: '',
  ...(backupId ? { backupId } : {}),
});

const tokenSpan = (locator: RangeLocator, keys: readonly string[]): { firstToken: number; lastToken: number } | null =>
  tokensOf(locator, { keys: [...keys] } as Range);

/** The action the DAW's call left on top of its undo history: its kind, once for each undo point it added, or none when it added none. */
const dawActionOf = (kind: DawActionKind, undoSteps: number) =>
  undoSteps >= 1 && undoSteps <= DAW_RESULT_MAX_UNDO_STEPS ? { kind, steps: undoSteps } : undefined;

/** The answer for a DAW effect change the records could not keep: the app takes it back, if the change left an undo point to ask for. */
async function unsaved(
  deps: Pick<FxDeps, 'daw'>,
  kind: DawActionKind,
  steps: number,
  said: { what: string; why: string; dawName: string; stillOpen: StillOpen },
): Promise<Result<never>> {
  const action = dawActionOf(kind, steps);
  return (await takeBackUnsaved(action ? () => deps.daw.undoLast(action.kind, action.steps) : undefined, said)).result;
}

/** The DAW's `changed: false` after an accepted call: nothing happened, so nothing is recorded. */
const nothingChanged = (res: DawResult): Result<never> => refusal('nothing_changed', res.message);

/**
 * Puts the chain on the words as one history entry. The DAW is asked first (the recorder keeps an effect entry and asks no DAW; a DAW that changes
 * the audio itself runs the backup steps first); only an effect it accepted is recorded through the Editing records, in the recording's time before
 * any cut. A refusal records nothing and adds no entry. The inverse is the DAW's `removeFxFromRange`, then forgetting the record.
 */
export function applyFxCommand(deps: FxDeps, plan: Acting, ask: FxAsk): Command<FxDone> {
  const { chapterId, range, chain, locator } = ask;
  const label = addFxLabel(chain.name, range.items.length, range.start);
  const viaDaw = plan.kind !== 'recorder';
  // What the DAW's call added to its undo history, read by `dawAction` as soon as `run` has answered.
  let dawSteps = 0;
  return {
    label,
    touches: [`editing/${chapterId}/wordfx`],
    daw: viaDaw,
    waiting: viaDaw ? 'Adding the effect' : undefined,
    same: JSON.stringify(['add-fx', chapterId, chain.id, ask.fadeMs, tokensOf(locator, range)]),
    dawAction: () => (viaDaw ? dawActionOf('add_range_fx', dawSteps) : undefined),
    async run(stillOpen = () => true) {
      dawSteps = 0;
      if (ask.needsOver && !ask.confirmedOver) return refusal('needs_confirm', NEEDS_CONFIRM);
      const tokens = tokensOf(locator, range);
      if (!tokens) return refusal('only_said', ONLY_SAID);
      let backupId: string | undefined;
      if (plan.kind === 'backup-then-daw') {
        if (!beforeFx.length) return refusal('no_backup', NO_BACKUP);
        for (const step of beforeFx) {
          // The Backups list keeps this text in the host's row (backups.json, 256 bytes): it gets the label without the isolate marks the journal entry carries.
          const done = await step.run({ chapterId, range, label: stripBidi(label) });
          if (!done.ok) return done;
          const id = (done.value as { backupId?: unknown } | undefined)?.backupId;
          if (typeof id === 'string') backupId = id;
          if (!(await stillOpen())) return PROJECT_CHANGED;
        }
      }
      let message = `${isolatedIfRtl(chain.name)} is kept as an effect entry on these words.`;
      if (viaDaw) {
        const res = await deps.daw.applyFxToRange({ chapterId, ...tokens, chainName: chain.id, fadeMs: ask.fadeMs ?? FX_FADE_MS }).catch(failed);
        if (!(await stillOpen())) return PROJECT_CHANGED;
        if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
        if (!res.changed) return nothingChanged(res);
        message = res.message;
        dawSteps = res.undoSteps;
      }
      try {
        const change = await deps.log.editingWordFxRecord(chapterId, {
          ...recordOf(ask, plan.dawName, backupId),
          guid: `${chapterId}/${tokens.firstToken}-${tokens.lastToken}/${chain.id}`,
        });
        deps.onEffects(change.effects);
        const note = ask.span ? subWordNote(ask.span, appliedSpan(range.items)) : '';
        return { ok: true, value: { id: change.changed[0] ?? '', message: note ? `${message} ${note}` : message } };
      } catch (e) {
        if (!viaDaw) return refusal('record_failed', why(e));
        return unsaved(deps, 'add_range_fx', dawSteps, { what: 'The effect', why: why(e), dawName: plan.dawName, stillOpen });
      }
    },
    async undo({ id }, stillOpen = () => true) {
      if (viaDaw) {
        const tokens = tokensOf(locator, range);
        if (!tokens) return refusal('only_said', ONLY_SAID);
        const res = await deps.daw.removeFxFromRange({ chapterId, ...tokens, chainName: chain.id }).catch(failed);
        if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        deps.onEffects((await deps.log.editingWordFxRemove(chapterId, id)).effects);
        return { ok: true, value: id };
      } catch (e) {
        return refusal('host_refused', why(e));
      }
    },
  };
}

export interface KeepChosenAsk {
  chapterId: string;
  /** The one range the DAW's FX window was opened for, as it was when it opened. */
  range: Range;
  /** The plug-ins' names as the DAW's read joined them (DawFxRangeChoice.label): what the effect is called and recorded as. */
  label: string;
  /** Where the effect came from, kept with it ("Chosen in REAPER"). */
  source: string;
  locator: RangeLocator;
}

/** Why taking a chosen effect off cannot be undone from the app: the DAW alone knows the plug-in and its settings. */
export const CHOSEN_NOT_REAPPLIED = 'This effect was chosen in the DAW, so the app cannot put it back. Use Edit > Undo in the DAW to bring it back.';

/**
 * Records the plug-ins the narrator chose in the DAW's own FX window (#2251) as an effect on the words, as one history entry. The DAW already
 * holds them (`chooseFxForRange` split the words off and the narrator chose there), so `run` only records, under DAW_CHOSEN_CHAIN. The inverse
 * takes them off in the DAW, which joins the words back, then forgets the record.
 */
export function keepChosenCommand(
  deps: Pick<FxDeps, 'log' | 'onEffects'> & { daw: Pick<DawClient, 'removeFxFromRange'> },
  plan: Acting,
  ask: KeepChosenAsk,
): Command<FxDone> {
  const { chapterId, range, label, locator } = ask;
  return {
    label: addFxLabel(label, range.items.length, range.start),
    touches: [`editing/${chapterId}/wordfx`],
    // The narrator's own edits in the DAW's FX window sit on top of the choose point by the time this is recorded, so the DAW has no last
    // action of the app's to be asked about; the inverse takes the chosen plug-ins off by name and the DAW answers if they are gone.
    daw: false,
    async run() {
      const tokens = tokensOf(locator, range);
      if (!tokens) return refusal('only_said', ONLY_SAID);
      try {
        const change = await deps.log.editingWordFxRecord(chapterId, {
          ...recordOf(
            { chapterId, range, chain: { id: DAW_CHOSEN_CHAIN, name: label }, source: ask.source, locator, confirmedOver: true, needsOver: false },
            plan.dawName,
          ),
          guid: `${chapterId}/${tokens.firstToken}-${tokens.lastToken}/${DAW_CHOSEN_CHAIN}`,
        });
        deps.onEffects(change.effects);
        return { ok: true, value: { id: change.changed[0] ?? '', message: `Added ${isolatedIfRtl(label)} to the words in ${plan.dawName}.` } };
      } catch (e) {
        return refusal('record_failed', `${why(e)} ${isolatedIfRtl(label)} is still on the words in ${plan.dawName}: take it off there, or press Cancel.`);
      }
    },
    async undo({ id }, stillOpen = () => true) {
      const tokens = tokensOf(locator, range);
      if (!tokens) return refusal('only_said', ONLY_SAID);
      const res = await deps.daw.removeFxFromRange({ chapterId, ...tokens, chainName: DAW_CHOSEN_CHAIN }).catch(failed);
      if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        deps.onEffects((await deps.log.editingWordFxRemove(chapterId, id)).effects);
        return { ok: true, value: id };
      } catch (e) {
        return refusal('host_refused', why(e));
      }
    },
  };
}

export interface RemoveFxAsk {
  chapterId: string;
  fx: WordFx;
  locator: RangeLocator;
}

/** The record to put back when taking an effect off is undone: the stored effect without what the host adds. */
function requestOf(fx: WordFx): WordFxRequest {
  return {
    pid: fx.pid,
    ...(fx.takeId ? { takeId: fx.takeId } : {}),
    keys: fx.keys,
    text: fx.text,
    a: fx.a,
    b: fx.b,
    off0: fx.off0,
    off1: fx.off1,
    chainId: fx.chainId,
    chainName: fx.chainName,
    source: fx.source,
    fadeMs: fx.fadeMs,
    daw: fx.daw,
    guid: fx.guid,
    ...(fx.backupId ? { backupId: fx.backupId } : {}),
  };
}

/**
 * Takes the effect off the words as one history entry: the DAW's `removeFxFromRange` first (it joins the pieces again), then the record is removed.
 * A refusal changes nothing. The inverse puts the chain back through the DAW and records it again.
 */
export function removeFxCommand(deps: FxDeps, plan: Acting, ask: RemoveFxAsk): Command<WordFx> {
  const { chapterId, fx, locator } = ask;
  const viaDaw = plan.kind !== 'recorder';
  let dawSteps = 0;
  return {
    label: `Took ${isolatedIfRtl(fx.chainName)} off ${isolatedIfRtl(fx.text)}`,
    touches: [`editing/${chapterId}/wordfx`],
    daw: viaDaw,
    waiting: viaDaw ? 'Taking the effect off' : undefined,
    same: JSON.stringify(['remove-fx', chapterId, fx]),
    dawAction: () => (viaDaw ? dawActionOf('remove_range_fx', dawSteps) : undefined),
    async run(stillOpen = () => true) {
      dawSteps = 0;
      if (viaDaw) {
        const tokens = tokenSpan(locator, fx.keys);
        if (!tokens) return refusal('only_said', ONLY_SAID);
        const res = await deps.daw.removeFxFromRange({ chapterId, ...tokens, chainName: fx.chainId }).catch(failed);
        if (!(await stillOpen())) return PROJECT_CHANGED;
        if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
        dawSteps = res.undoSteps;
      }
      try {
        deps.onEffects((await deps.log.editingWordFxRemove(chapterId, fx.id)).effects);
        return { ok: true, value: fx };
      } catch (e) {
        if (!viaDaw) return refusal('record_failed', why(e));
        return unsaved(deps, 'remove_range_fx', dawSteps, { what: 'Removing the effect', why: why(e), dawName: plan.dawName, stillOpen });
      }
    },
    async undo(removed, stillOpen = () => true) {
      // The DAW alone knows a plug-in chosen in its own window, so taking one off is undone there, not here.
      if (removed.chainId === DAW_CHOSEN_CHAIN) return refusal('chosen_in_daw', CHOSEN_NOT_REAPPLIED);
      if (viaDaw) {
        const tokens = tokenSpan(locator, removed.keys);
        if (!tokens) return refusal('only_said', ONLY_SAID);
        const res = await deps.daw.applyFxToRange({ chapterId, ...tokens, chainName: removed.chainId, fadeMs: removed.fadeMs }).catch(failed);
        if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        const change = await deps.log.editingWordFxRecord(chapterId, requestOf(removed));
        deps.onEffects(change.effects);
        return { ok: true, value: change.changed };
      } catch (e) {
        return refusal('host_refused', why(e));
      }
    },
  };
}

/** Where an effect sounds now: its original-time span moved up by the cuts that closed their gaps before it. */
export function fxSpan(fx: Pick<WordFx, 'a' | 'b'>, cuts: readonly CutSpan[]): { start: number; end: number } {
  return { start: curTime(cuts, fx.a), end: curTime(cuts, fx.b) };
}
