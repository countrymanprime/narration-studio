import type { LevelMatchApplyResult } from '../../api/contracts/cleanup';
import { DAW_RESULT_MAX_UNDO_STEPS } from '../../api/contracts/daw';
import type { DawClient } from '../../ports/daw';
import { undoInDaw, type Command, type Result } from '../../studio/journal/createJournal';

/** The DAW's own undo for a level match, and what the caller does once it is taken back. */
export interface LevelMatchTakeBack {
  undoLast: DawClient['undoLast'];
  onUndone?: () => void;
}

/**
 * A level match as a journal entry, for every place that asks for one (Normalise, Match levels…): each is the same undo point in the DAW, so
 * each has to be an entry, or the Undo of one takes back the other.
 */
export function levelMatchCommand({
  apply,
  label,
  touches,
  unchanged,
  failed,
  dawName,
  takeBack,
}: {
  apply: () => Promise<LevelMatchApplyResult>;
  label: (changed: number) => string;
  touches: string[];
  /** The refusal for a run that changed nothing. */
  unchanged: (result: LevelMatchApplyResult) => Result<never>;
  failed: (error: unknown) => string;
  dawName: string;
  takeBack?: LevelMatchTakeBack;
}): Command<LevelMatchApplyResult> {
  let changed = 0;
  return {
    get label() {
      return label(changed);
    },
    touches,
    daw: true,
    async run() {
      let result: LevelMatchApplyResult;
      try {
        result = await apply();
      } catch (error) {
        return { ok: false, refusal: { code: 'daw_refused', reason: failed(error) } };
      }
      changed = result.changed.length;
      return changed === 0 ? unchanged(result) : { ok: true, value: result };
    },
    ...(takeBack
      ? undoInDaw<LevelMatchApplyResult, 'level_match'>({
          kind: 'level_match',
          // One undo block for every item the level match changed.
          steps: () => 1,
          limit: DAW_RESULT_MAX_UNDO_STEPS,
          undoLast: takeBack.undoLast,
          after: takeBack.onUndone,
        })
      : { notUndoableReason: `Undo the level change in ${dawName}.` }),
  };
}
