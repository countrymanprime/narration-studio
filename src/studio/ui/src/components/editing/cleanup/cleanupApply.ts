import { DAW_RESULT_MAX_UNDO_STEPS, type DawGap, type DawGapPlaces, type DawResult } from '../../../api/contracts/daw';
import { PROJECT_CHANGED, takeBackUnsaved, undoInDaw, type Command } from '../../../studio/journal/createJournal';
import type { MarkApplied } from './appliedRows';
import type { ClickRepairRequest, RangeGainRequest } from '../../../ports/daw';
import { actionText, appliedLabel, measureText, type CleanupKind, type CleanupParams } from './cleanupOps';
import { trimRange, type CleanupRow, type TrimmedCheck } from './cleanupRows';
import { plural } from '../../../plural';

// Preview and Apply. Nothing is called until Apply: the preview is a pure function of the selected rows. An apply is one journal
// entry. Each trim hides its piece on the muted Cuts track through the DAW, resolved by the item's GUID and never by position, and
// is recorded in the cuts only after the DAW accepted it. A reduction (breaths, plosives, noise) or a click repair names the take by
// its GUID and the stretches by their seconds in the take's own file, one DAW call per take, and leaves the cuts alone. Source media is
// never rendered, trimmed or deleted.

/** The most stretches or clicks one DAW call takes (the host refuses more). */
const MAX_PER_CALL = 500;

const CUTS_TRACK = 'the muted Cuts track';

/** One piece the DAW hides: the item as the finding recorded it, and the range inside the chapter, in project seconds. */
export interface RangeTrim {
  chapterId: string;
  itemGuid: string;
  start: number;
  end: number;
  /** The piece is muted and goes to the Cuts track; it is never deleted. */
  mode: 'mute';
  /** The item and start the finding listed, once the audio was found somewhere else: the cut is recorded under them, so it reads done. */
  listed?: { itemGuid: string; start: number };
}

/**
 * What an apply needs of the world, lent by the page that mounts the tab: the DAW's range cut and the cuts port. A page that has no
 * trim yet leaves `trim` out, and Apply stays off with the reason.
 */
export interface CleanupDeps {
  trim: (trim: RangeTrim) => Promise<DawResult>;
  /** The record's own rules, asked before the trim: a refusal to answer in the trim's place, or null (#4564). */
  checkTrim?: (trim: RangeTrim) => Promise<DawResult | null>;
  /** Records an accepted trim in the chapter's cuts, and answers the ids of the records it made. */
  record: (trim: RangeTrim, result: DawResult) => Promise<readonly string[] | void>;
  /** Takes the app's own trims back in the DAW and forgets their records; without it a gap apply can only be undone in the DAW. */
  takeBack?: {
    undoLast: (kind: 'cut_range' | 'range_gain' | 'click_repair', steps: number) => Promise<DawResult>;
    forget: (chapterId: string, id: string) => Promise<void>;
    /** Whether the DAW can take a lowered stretch or a repaired click back (`undo_last`). A trim's Undo is offered either way. */
    canUndo?: boolean;
  };
  /** The DAW's reduction of stretches of a take (Breaths, Plosives, Noise); a page that lends none keeps those Apply buttons off. */
  reduce?: (request: RangeGainRequest) => Promise<DawResult>;
  /** The DAW's repair of clicks in a take (Clicks). */
  repair?: (request: ClickRepairRequest) => Promise<DawResult>;
  /** Where listed audio is now, after earlier cuts moved or split it (#5176); without it the listed places are cut. */
  locate?: (chapterId: string, gaps: DawGap[]) => Promise<DawGapPlaces>;
  /** Whether the chapter's cuts already hold a trim of a gap, so the list shows it done and Apply leaves it. */
  trimmed?: TrimmedCheck;
}

interface PreviewLine {
  key: string;
  sec: number;
  measure: string;
  action: string;
}

export interface CleanupPreview {
  kind: CleanupKind;
  lines: PreviewLine[];
  /** Total seconds hidden (a gap) or the pieces' length (a reduction). */
  seconds: number;
  /** Where the hidden audio goes, or null when the operation hides none. */
  where: string | null;
  /** The DAW's undo sentence. */
  undo: string;
}

export function previewOf(kind: CleanupKind, rows: readonly CleanupRow[], params: CleanupParams, dawName: string, canUndo = false): CleanupPreview {
  const hides = kind === 'gaps';
  const seconds = rows.reduce((sum, r) => {
    const range = trimRange(r, params);
    return sum + (hides ? Math.max(0, range.end - range.start) : r.dur);
  }, 0);
  return {
    kind,
    lines: rows.map((r) => ({ key: r.key, sec: r.sec, measure: measureText(kind, r), action: actionText(kind, params) })),
    seconds: Math.round(seconds * 100) / 100,
    where: hides ? CUTS_TRACK : null,
    undo: hides || canUndo ? 'Undo takes it back.' : `Undo it with Edit > Undo in ${dawName}.`,
  };
}

/** How an apply went: what was hidden, what was stale and so left alone, and the sentence of a refusal that stopped it. */
export interface ApplyOutcome {
  applied: string[];
  stale: string[];
  refused?: string;
  undoSteps: number;
  /** The cut records a gap apply made, which its undo forgets. */
  cuts?: string[];
}

const STALE_ROW = 'This finding no longer matches an item in the project, so it was left alone.';

const reducing = (kind: CleanupKind): boolean => kind === 'breaths' || kind === 'plosives' || kind === 'noise';

/** The history label and the toast of an apply, in the words of what it did: a trim hides, a reduction lowers, a repair smooths. */
export function outcomeSentence(kind: CleanupKind, outcome: ApplyOutcome, params: CleanupParams): string {
  const parts = [kind === 'gaps' ? `Shortened ${plural(outcome.applied.length, 'gap')}.` : `${appliedLabel(kind, outcome.applied.length, params)}.`];
  const { stale, refused } = outcome;
  if (stale.length) parts.push(`${stale.length} no longer matched an item and ${stale.length === 1 ? 'was' : 'were'} left alone.`);
  if (refused) parts.push(refused);
  return parts.join(' ');
}

/**
 * The selected findings as one journal entry. A finding with no item (no take or source time, for a reduction or a repair), or whose
 * item the DAW no longer finds, is reported stale and skipped; findings already done are not touched; none selected calls nothing. A
 * refusal stops the apply: nothing after it is tried, and the entry is refused outright when nothing had been applied yet. A trim the
 * DAW made that the cuts refuse to record also stops it: the app takes that trim back and says why. A gap apply's undo takes the trims
 * back in the DAW (the same `cut_range` action a cut is) and forgets their records.
 */
export function applyCleanupCommand(
  kind: CleanupKind,
  rows: readonly CleanupRow[],
  params: CleanupParams,
  chapterId: string,
  deps: CleanupDeps,
  dawName: string,
  mark?: MarkApplied,
): Command<ApplyOutcome> {
  const todo = rows.filter((r) => !r.done);
  const takeBack = kind === 'gaps' || deps.takeBack?.canUndo ? deps.takeBack : undefined;
  const undoKind = kind === 'gaps' ? ('cut_range' as const) : kind === 'clicks' ? ('click_repair' as const) : ('range_gain' as const);
  const outcome: ApplyOutcome = { applied: [], stale: [], undoSteps: 0 };
  const soundsOf = (keys: readonly string[]) => todo.filter((r) => keys.includes(r.key)).map((r) => r.sound);
  return {
    waiting: 'Cleaning up',
    same: JSON.stringify(['clean-up', kind, chapterId, params, todo]),
    // Read again by the journal after the run, so the history counts what was applied, not what was selected.
    get label() {
      return appliedLabel(kind, outcome.applied.length || todo.length, params);
    },
    touches: kind === 'gaps' ? ['cuts'] : [],
    daw: true,
    ...(takeBack
      ? undoInDaw<ApplyOutcome, typeof undoKind>({
          kind: undoKind,
          steps: (outcome) => outcome.undoSteps,
          limit: DAW_RESULT_MAX_UNDO_STEPS,
          undoLast: takeBack.undoLast,
          after: async ({ applied, cuts = [] }) => {
            mark?.(soundsOf(applied), false);
            for (const id of [...cuts].reverse()) await takeBack.forget(chapterId, id);
          },
        })
      : { notUndoableReason: `Use Edit > Undo in ${dawName}.` }),
    async run(stillOpen = () => true) {
      if (!todo.length) return { ok: false, refusal: { code: 'nothing_selected', reason: 'Nothing is selected.' } };
      const calls = kind === 'gaps' ? trimCalls(todo, params, chapterId, deps, outcome) : takeCalls(kind, todo, params, chapterId, deps, outcome);
      // A trim is known from the cuts it recorded; a lowered or repaired sound only from here.
      const done = (value: ApplyOutcome): { ok: true; value: ApplyOutcome } => {
        if (kind !== 'gaps') mark?.(soundsOf(value.applied), true);
        return { ok: true, value };
      };
      if (!calls) return { ok: false, refusal: { code: 'no_daw_command', reason: 'No DAW command for this yet.' } };
      for (const call of calls) {
        const no = await call.check?.();
        // The check is a wait of its own: nothing is sent once another project is open.
        if (call.check && !(await stillOpen())) return PROJECT_CHANGED;
        const result = no ?? (await call.send());
        if (!(await stillOpen())) return PROJECT_CHANGED;
        if (!result.ok) {
          if (result.code === 'stale') {
            outcome.stale.push(...call.keys);
            continue;
          }
          const reason = result.refused ?? result.message;
          if (!outcome.applied.length) return { ok: false, refusal: { code: result.code ?? 'daw_refused', reason } };
          return done({ ...outcome, refused: reason });
        }
        let recordError: string | undefined;
        await call.done?.(result).then(
          (ids: readonly string[] | void) => {
            if (ids?.length) (outcome.cuts ??= []).push(...ids);
          },
          (e: unknown) => {
            recordError = e instanceof Error ? e.message : String(e);
          },
        );
        let takenBack = false;
        let recorded = '';
        if (recordError !== undefined) {
          const steps = result.undoSteps;
          const askable = takeBack && steps >= 1 && steps <= DAW_RESULT_MAX_UNDO_STEPS;
          const back = await takeBackUnsaved(askable ? () => takeBack.undoLast('cut_range', steps) : undefined, {
            what: 'The trim',
            why: recordError,
            dawName,
            stillOpen,
          });
          if (back.result.ok || back.result.refusal.code !== 'record_failed') return PROJECT_CHANGED;
          takenBack = back.takenBack;
          recorded = back.result.refusal.reason;
          // With earlier gaps kept, the sentence over them names the one that was not, and does not say nothing changed.
          if (takenBack && outcome.applied.length) recorded = `1 more gap was not trimmed: ${recordError.replace(/[.\s]+$/, '')}.`;
        }
        if (!takenBack) {
          if (result.changed) outcome.applied.push(...call.keys);
          outcome.undoSteps += result.undoSteps;
        } else if (!outcome.applied.length) {
          return { ok: false, refusal: { code: 'record_failed', reason: recorded } };
        }
        if (recorded) return done({ ...outcome, refused: recorded });
      }
      if (!outcome.applied.length && outcome.stale.length) {
        return { ok: false, refusal: { code: 'stale', reason: STALE_ROW } };
      }
      return done(outcome);
    },
  };
}

/** A stretch or click in a take's own file, in seconds. */
type DawSpan = { start: number; end: number };

/** One DAW call of an apply: the rows it covers, what it sends and what is recorded once the DAW accepted it. */
interface Call {
  keys: string[];
  check?: () => Promise<DawResult | null> | undefined;
  send: () => Promise<DawResult>;
  done?: (result: DawResult) => Promise<readonly string[] | void>;
}

/**
 * A gap is trimmed one piece at a time, latest first, each recorded in the cuts. A trim splits its item and moves the audio after it
 * up, so the earlier gaps keep their item and times. Where each is now, after trims made before this apply, is read once, before the
 * first (#5176); a read that fails leaves the listed places, which the DAW's own check judges. A row with no item is stale before any call.
 */
function trimCalls(todo: readonly CleanupRow[], params: CleanupParams, chapterId: string, deps: CleanupDeps, outcome: ApplyOutcome): Call[] {
  const calls: Call[] = [];
  const listed: DawGap[] = [];
  let places: Promise<DawGapPlaces | undefined> | undefined;
  const placeOf = async (i: number) => {
    places ??= deps.locate?.(chapterId, listed).catch(() => undefined) ?? Promise.resolve(undefined);
    return (await places)?.places[i];
  };
  for (const row of [...todo].sort((x, y) => y.sec - x.sec)) {
    if (!row.itemGuid) {
      outcome.stale.push(row.key);
      continue;
    }
    const range = trimRange(row, params);
    const trim: RangeTrim = { chapterId, itemGuid: row.itemGuid, start: range.start, end: range.end, mode: 'mute' };
    const at = listed.push({ itemId: row.itemGuid, start: range.start, end: range.end }) - 1;
    calls.push({
      keys: [row.key],
      check: async () => follow(trim, await placeOf(at), deps),
      send: () => deps.trim(trim),
      done: (result) => deps.record(trim, result),
    });
  }
  return calls;
}

/**
 * Before a trim: its audio is where the earlier trims of the recording left it, as they moved it and gave it a new item, then the
 * records' own rules are asked. Audio no one item holds any more is stale.
 */
async function follow(trim: RangeTrim, now: DawGap | null | undefined, deps: CleanupDeps): Promise<DawResult | null> {
  if (now === null) return { ok: false, changed: false, message: STALE_ROW, undoSteps: 0, code: 'stale' };
  if (now && (now.itemId !== trim.itemGuid || now.start !== trim.start)) {
    Object.assign(trim, { itemGuid: now.itemId, start: now.start, end: now.end, listed: { itemGuid: trim.itemGuid, start: trim.start } });
  }
  return (await deps.checkTrim?.(trim)) ?? null;
}

/**
 * A reduction or a repair is one DAW call per take (and per 500 stretches). A row the finding gave no take or source window is stale
 * before any call. Null when the page lends no call for this operation.
 */
function takeCalls(
  kind: CleanupKind,
  todo: readonly CleanupRow[],
  params: CleanupParams,
  chapterId: string,
  deps: CleanupDeps,
  outcome: ApplyOutcome,
): Call[] | null {
  const { reduce, repair } = deps;
  const ask = reducing(kind)
    ? reduce && ((takeId: string, spans: DawSpan[]) => reduce({ chapterId, takeId, stretches: spans, reduceDb: params.reduce ?? 0 }))
    : repair && ((takeId: string, spans: DawSpan[]) => repair({ chapterId, takeId, clicks: spans }));
  if (!ask) return null;
  const byTake = new Map<string, CleanupRow[]>();
  for (const row of todo) {
    if (!row.takeGuid || row.sourceStart === undefined || row.sourceEnd === undefined) {
      outcome.stale.push(row.key);
      continue;
    }
    byTake.set(row.takeGuid, [...(byTake.get(row.takeGuid) ?? []), row]);
  }
  const calls: Call[] = [];
  for (const [takeId, group] of byTake) {
    for (let i = 0; i < group.length; i += MAX_PER_CALL) {
      const rows = group.slice(i, i + MAX_PER_CALL);
      const spans = rows.map((r) => ({ start: r.sourceStart as number, end: r.sourceEnd as number }));
      calls.push({ keys: rows.map((r) => r.key), send: () => ask(takeId, spans) });
    }
  }
  return calls;
}
