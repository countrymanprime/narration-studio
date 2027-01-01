import type { DawResult } from '../../../../api/contracts/daw';
import type { DawClient } from '../../../../ports/daw';
import { dawUndoRefusal, type Command, type Result } from '../../../../studio/journal/createJournal';
import { isolatedIfRtl } from '../../../../visibleText';
import { NO_SPLIT_COMMAND, type SplitPlan, type TakeSplitter } from './splitPlan';

/** The take to cut and where, in seconds of the chapter. */
export interface SplitTarget {
  chapterId: string;
  takeId: string;
  /** What the narrator calls the take ("T-12"). */
  label: string;
  /** Where the cut goes: in the pause before the second read. */
  at: number;
}

type Cutting = Exclude<SplitPlan, { kind: 'refused' }>;

const refusal = (r: DawResult): Result<never> => ({ ok: false, refusal: { code: r.code ?? 'daw_refused', reason: r.refused ?? r.message } });

/**
 * Cuts the take in two: in the DAW, or by the recorder itself. With backups the audio around the cut is backed up first, and if the backup is
 * refused the take is not cut. One command is one history entry. Undo is the recorder's own join; a DAW's cut is one undo step in the DAW, which
 * is where it is taken back: by the app's own `undo_last` where the DAW has it (`undoLast`), else in the DAW (the confirmation says which).
 */
export function splitCommand(splitter: TakeSplitter, plan: Cutting, target: SplitTarget, undoLast?: DawClient['undoLast']): Command<DawResult> {
  return {
    label: `Split ${isolatedIfRtl(target.label)} at the second read`,
    touches: [`takes/${target.takeId}`],
    daw: plan.kind !== 'recorder',
    waiting: plan.kind !== 'recorder' ? 'Splitting the take' : undefined,
    same: JSON.stringify(['split', target.chapterId, target.takeId, target.at]),
    async run() {
      if (plan.kind === 'backup-then-daw') {
        const backed = await splitter.backupAround(target.chapterId, target.at, 'Split a duplicate read');
        if (!backed.ok) return refusal(backed);
      }
      const cut = await (plan.kind === 'recorder' ? splitter.cutOwnTake(target.takeId, target.at) : splitter.splitTake(target.takeId, target.at));
      return cut.ok ? { ok: true, value: cut } : refusal(cut);
    },
    ...(plan.kind === 'recorder'
      ? {
          async undo() {
            const joined = await splitter.joinOwnTakes(target.takeId);
            return joined.ok ? { ok: true as const, value: joined } : refusal(joined);
          },
        }
      : undoLast
        ? {
            dawAction: () => ({ kind: 'split_take' as const, steps: 1 }),
            async undo() {
              const res = await undoLast('split_take', 1).catch((e: unknown) => ({
                ok: false,
                message: e instanceof Error ? e.message : String(e),
                code: 'unconfirmed',
              }));
              return res.ok ? { ok: true as const, value: res as DawResult } : dawUndoRefusal(res);
            },
          }
        : { notUndoableReason: `Undo the split in ${plan.dawName}.` }),
  };
}

const unavailable = (): Promise<DawResult> =>
  Promise.resolve({ ok: false, changed: false, message: NO_SPLIT_COMMAND, refused: NO_SPLIT_COMMAND, undoSteps: 0 });

/**
 * The cut the page passes: `splitTake` goes to the DAW port for `chapterId`, which refuses a take that is gone or a cut outside it. The port has no
 * backup around a time, and the recorder keeps no cut take of its own to cut or join, so those answer `NO_SPLIT_COMMAND` and change nothing. The
 * recorder's `splitTake` is the host's own refusal sentence.
 */
export function dawSplitter(daw: Pick<DawClient, 'splitTake'>, chapterId: string): TakeSplitter {
  return {
    splitTake: (takeId, at) => daw.splitTake(chapterId, takeId, at),
    backupAround: unavailable,
    cutOwnTake: (takeId, at) => daw.splitTake(chapterId, takeId, at),
    joinOwnTakes: unavailable,
  };
}
