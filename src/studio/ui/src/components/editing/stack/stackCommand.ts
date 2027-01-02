import type { DawResult } from '../../../api/contracts/daw';
import type { EditStackMode, EditStacksApi } from '../../../api/contracts/editStacks';
import type { DawClient, StackGroup } from '../../../ports/daw';
import { dawUndoRefusal, PROJECT_CHANGED, type Command, type Result } from '../../../studio/journal/createJournal';
import type { StackPlan } from '../model/stacking';
import type { StackActing } from './stackPlan';
import { plural } from '../../../plural';

type PlanGroup = StackPlan['groups'][number];

export interface StackDeps {
  daw: Pick<DawClient, 'unstackTakes'> & Partial<Pick<DawClient, 'undoLast'>>;
  /** Whether the DAW can take one of its own undo points back (`undo_last`). */
  canUndo?: boolean;
  log: Pick<EditStacksApi, 'editingStackRecord' | 'editingStackRemove'>;
  /** Called after the records change, so the page reads the chapter's stacks again. */
  onChange: () => void;
}

export interface StackAsk {
  chapterId: string;
  plan: StackPlan;
}

const why = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const refusal = (code: string, reason: string): Result<never> => ({ ok: false, refusal: { code, reason } });
const failed = (e: unknown): DawResult => ({ ok: false, changed: false, message: why(e), undoSteps: 0, refused: why(e) });
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** The group as the DAW port takes it. Only the passage ids reach the host, which rebuilds the items, moves and shift itself. */
const groupOf = (g: PlanGroup): StackGroup => ({ passageId: g.passage.id, itemGuid: '', base: g.base.id, moves: g.moves });
const modeOf = (how: StackActing): EditStackMode => (how.kind === 'recorder' ? 'app' : how.kind === 'steps' ? 'steps' : 'native');

export interface StackDone {
  message: string;
  takes: number;
}

/**
 * The inverse of an un-stack the DAW made as one undo point, where it can take it back (`deps.canUndo`): the DAW first, then the app's
 * records (`records`). A retry after a refused record asks the DAW nothing more. Undefined where the app cannot undo it.
 */
function dawUndo(deps: StackDeps, how: StackActing, records: () => Promise<void>) {
  const undoLast = deps.canUndo ? deps.daw.undoLast : undefined;
  if (how.kind !== 'daw' || !undoLast) return undefined;
  const kind = 'unstack_takes' as const;
  let dawUndone = false;
  return {
    dawAction: () => ({ kind, steps: 1 }),
    dawSettled: () => dawUndone,
    async undo(done: StackDone, stillOpen: () => boolean | Promise<boolean> = () => true): Promise<Result<StackDone>> {
      if (!dawUndone) {
        const res = await undoLast(kind, 1).catch((e: unknown) => ({ ...failed(e), code: 'unconfirmed' as const }));
        if (!res.ok) return dawUndoRefusal(res);
        dawUndone = true;
      }
      if (!(await stillOpen())) return PROJECT_CHANGED;
      try {
        await records();
      } catch (e) {
        // The DAW's half is done: say so first, and that the same Undo finishes the rest.
        return refusal(
          'host_refused',
          `${how.dawName} took the change back, but the app could not note it: ${why(e).replace(/[.\s]+$/, '')}. Press Undo again to finish.`,
        );
      } finally {
        deps.onChange();
      }
      return { ok: true, value: done };
    },
  };
}

/**
 * Puts stacked takes back where they were recorded, as one history entry. The DAW is asked first with the positions the record gave; only when
 * it accepts are the records forgotten. A refusal removes nothing.
 */
export function unstackCommand(deps: StackDeps, how: StackActing, ask: StackAsk): Command<StackDone> {
  const { chapterId, plan } = ask;
  // Taken back, the takes are stacked again, so their records are written again. In an un-stack's plan a move goes from the first read's
  // spot (`from`) to where the take was recorded (`to`), so the offset the record keeps is `to`'s. The host refuses a take recorded twice,
  // so a retry writes only the passages the last one did not.
  const written = new Set<string>();
  const undo = dawUndo(deps, how, async () => {
    for (const g of plan.groups) {
      if (written.has(g.passage.id)) continue;
      await deps.log.editingStackRecord(chapterId, {
        passageId: g.passage.id,
        base: g.base.id,
        takes: g.passage.takes.map((t) => t.id),
        moves: g.moves.map((m) => ({ takeId: m.takeId, offset: round1(m.to - g.base.start) })),
        mode: modeOf(how),
        undoSteps: 1,
      });
      written.add(g.passage.id);
    }
  });
  return {
    label: `Moved ${plural(plan.takes, 'take', 'takes')} back to where ${plan.takes === 1 ? 'it was' : 'they were'} recorded`,
    touches: [`editing/${chapterId}/stacks`],
    daw: how.kind !== 'recorder',
    waiting: how.kind !== 'recorder' ? 'Unstacking the takes' : undefined,
    same: JSON.stringify(['unstack', chapterId, plan.groups.map(groupOf), plan.shift]),
    async run(stillOpen = () => true) {
      const res: DawResult =
        how.kind === 'recorder'
          ? { ok: true, changed: true, message: `Moved ${plural(plan.takes, 'take', 'takes')} back in the app.`, undoSteps: 0 }
          : await deps.daw.unstackTakes({ chapterId, groups: plan.groups.map(groupOf), shift: plan.shift }).catch(failed);
      if (!(await stillOpen())) return PROJECT_CHANGED;
      if (!res.ok) return refusal(res.code ?? 'daw_refused', res.refused ?? res.message);
      try {
        for (const g of plan.groups) {
          await deps.log.editingStackRemove(
            chapterId,
            g.passage.id,
            g.moves.map((m) => m.takeId),
          );
        }
      } catch (e) {
        return refusal('record_failed', `${why(e)} ${how.dawName} moved the takes back: the record of the stack is still kept.`);
      } finally {
        deps.onChange();
      }
      return { ok: true, value: { message: res.message, takes: plan.takes } };
    },
    ...(undo ?? { notUndoableReason: how.kind === 'recorder' ? 'The app cannot stack them again.' : `Undo it in ${how.dawName}.` }),
  };
}
