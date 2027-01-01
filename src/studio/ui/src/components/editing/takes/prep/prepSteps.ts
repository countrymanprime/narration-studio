import { plural } from '../../../../plural';
import { levelMatchCommand } from '../../levelMatchCommand';
import { nothingChangedSentence } from '../../levelMatchWords';
import type { DawResult } from '../../../../api/contracts/daw';
import type { LevelMatchApplyResult, LevelMatchMetric, LevelMatchPreviewResult } from '../../../../api/contracts/cleanup';
import type { Command, Result } from '../../../../studio/journal/createJournal';
import { applyCleanupCommand, type ApplyOutcome, type CleanupDeps } from '../../cleanup/cleanupApply';
import type { CleanupRow } from '../../cleanup/cleanupRows';
import { TRIM_PARAMS } from './trimStretches';
import { LEVEL_TOLERANCE_DB, TARGET_RMS_DB } from '../../model/estimates';
import type { LinePassage } from '../types';

export type PrepStepId = 'trim-silence' | 'trim-breaths' | 'normalise';
export type TrimStepId = Exclude<PrepStepId, 'normalise'>;

/** The item-gain path normalise takes: the same two calls the old Match levels row makes, at the target the suggestion measures against. */
export interface LevelMatcher {
  levelMatchPreview(chapterId: string, metric: LevelMatchMetric, targetValueDb: number, toleranceDb: number): Promise<LevelMatchPreviewResult>;
  levelMatchApply(chapterId: string, metric: LevelMatchMetric, targetValueDb: number, toleranceDb: number): Promise<LevelMatchApplyResult>;
}

export const LEVEL_METRIC: LevelMatchMetric = 'rms_dbfs';
export const LEVEL_TARGET_DB = TARGET_RMS_DB;
export const LEVEL_TOLERANCE = LEVEL_TOLERANCE_DB;
interface StepText {
  /** The control and the question: "Trim white space". */
  label: string;
  /** The history entry and the toast. */
  entry: string;
  /** The capability the DAW must have. */
  capability: 'cut_range' | 'item_gain';
}

export const STEP_TEXT: Record<PrepStepId, StepText> = {
  'trim-silence': { label: 'Trim white space', entry: 'Trimmed white space', capability: 'cut_range' },
  'trim-breaths': { label: 'Trim breaths', entry: 'Trimmed breaths', capability: 'cut_range' },
  normalise: { label: 'Normalise', entry: 'Normalised the takes', capability: 'item_gain' },
};

export const isTrim = (step: PrepStepId): step is TrimStepId => step !== 'normalise';

const refuse = (reason: string, code = 'daw_refused'): Result<never> => ({ ok: false, refusal: { code, reason } });

/** How a prep step is taken back, where the DAW can (`undo_last`): the DAW's own undo, then the page's figures are read again. */
export interface PrepTakeBack {
  undoLast: (kind: 'cut_range' | 'level_match', steps: number) => Promise<DawResult>;
  onUndone: () => void;
}

/** What a trim left: what Clean up's gap apply did, and the sentence when it stopped part way. */
export type TrimOutcome = ApplyOutcome & { stopped?: string };

const STALE_TRIM =
  'The audio has changed since the chapter was checked, so nothing was trimmed. Run Editing check on it again from Production, then try once more.';

/**
 * A trim: Clean up's own gap apply (`applyCleanupCommand`) on this line's stretches, so each piece goes to the muted Cuts track, is recorded in the
 * chapter's cuts (a stretch cut there is not offered again) and is taken back by the same Undo. Only the words of the entry are this step's.
 */
export function trimCommand(
  passage: LinePassage,
  step: TrimStepId,
  rows: readonly CleanupRow[],
  deps: CleanupDeps,
  dawName: string,
  onUndone: () => void,
): Command<TrimOutcome> {
  const apply = applyCleanupCommand('gaps', rows, TRIM_PARAMS[step], passage.chapterId, deps, dawName);
  let part = '';
  return {
    ...apply,
    get label() {
      return part ? `${STEP_TEXT[step].entry}: ${part}` : STEP_TEXT[step].entry;
    },
    touches: [...apply.touches, `takes/${passage.id}`],
    async run(stillOpen) {
      const done = await apply.run(stillOpen);
      if (!done.ok) return done.refusal.code === 'stale' ? refuse(STALE_TRIM, 'stale') : done;
      const { applied, stale, refused } = done.value;
      if (!applied.length) return refuse(refused ?? 'Nothing to trim: those stretches are already cut.');
      const why = refused ?? (stale.length ? `${stale.length} no longer matched the audio and ${stale.length === 1 ? 'was' : 'were'} left alone.` : '');
      if (!why) return done;
      part = `${applied.length} of ${plural(rows.length, 'stretch', 'stretches')}`;
      return { ok: true, value: { ...done.value, stopped: `Trimmed ${part}. ${why}` } };
    },
    ...(apply.undo
      ? {
          async undo(value: TrimOutcome, stillOpen) {
            const back = await apply.undo!.call(apply, value, stillOpen);
            if (back.ok) onUndone();
            return back;
          },
        }
      : {}),
  };
}

/** Normalise through the item-gain path. `levelMatchApply` measures again itself, so the preview's numbers are never what is applied. */
export function normaliseCommand(matcher: LevelMatcher, passage: LinePassage, dawName: string, takeBack?: PrepTakeBack): Command<LevelMatchApplyResult> {
  return levelMatchCommand({
    apply: () => matcher.levelMatchApply(passage.chapterId, LEVEL_METRIC, LEVEL_TARGET_DB, LEVEL_TOLERANCE),
    label: () => STEP_TEXT.normalise.entry,
    touches: [`takes/${passage.id}`],
    unchanged: (result) => {
      const stale = result.stale[0]?.reason;
      return refuse(stale ? `Nothing changed: ${stale}` : (nothingChangedSentence(result) ?? 'Nothing changed: every take is already within the level.'));
    },
    failed: (error) => (error instanceof Error ? error.message : String(error)),
    dawName,
    takeBack,
  });
}
