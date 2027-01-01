import { useCallback, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { overlay, pressError } from '../../../../overlay/overlayService';
import type { Journal } from '../../../../studio/journal/createJournal';
import { clock } from '../../../../clock';
import { registerFlagAction } from '../../flags/flagActions';
import { registerWordMenuSection } from '../../menu/wordMenuRegistry';
import { usePort } from '../../../../ports/usePort';
import { registerTakeControl } from '../takeControls';
import { SplitButton } from './SplitButton';
import { SplitConfirmBody } from './SplitConfirm';
import { splitCommand, type SplitTarget } from './splitCommand';
import { NO_SPLIT_COMMAND, planSplit, type SplitPlan, type TakeSplitter } from './splitPlan';
import { useDawCapabilities } from '../../../../hooks/useDawCapabilities';
import { isolatedIfRtl } from '../../../../visibleText';

export interface UseSplitDuplicate {
  /** The plan for the DAW now, or null until it has answered. */
  plan: SplitPlan | null;
  /** Asks first, then cuts. Cancel changes nothing; a refusal shows its sentence and the take stays whole. */
  split: (target: SplitTarget) => Promise<void>;
}

export interface SplitOptions {
  journal: Pick<Journal, 'act' | 'undo'>;
  /** The DAW's cut. Absent until the DAW port has the commands: the split is then refused with `NO_SPLIT_COMMAND`. */
  splitter?: TakeSplitter;
  /** The take to cut for a line (a paragraph or passage id), or null when it does not read the line twice. */
  resolve: (id: string) => SplitTarget | null;
}

const NO_ANSWER = 'Could not ask the DAW what it can do.';

/** Why "Stack as 2 takes" splits nothing: the line is not one take the DAW can cut, as on a recording the check found the repeat in. */
export const NO_TAKE_TO_SPLIT = 'This line is not one take the DAW can split. Delete the second read, or leave both in place.';

/**
 * Splits a take that reads the line twice into two takes. Registers the "Stack as 2 takes" action the Read twice card calls and a "Split into
 * takes" control in the footer of the line's takes; with the DAW unable, the control is disabled with the capability's own sentence and the
 * action shows it in a toast.
 */
export function useSplitDuplicate({ journal, splitter, resolve }: SplitOptions): UseSplitDuplicate {
  const daw = usePort('daw');
  const { caps, failed } = useDawCapabilities();
  const plan = useMemo<SplitPlan | null>(() => (failed ? { kind: 'refused', reason: NO_ANSWER } : caps ? planSplit(caps) : null), [caps, failed]);
  // Where the DAW can take its own step back, the app offers that Undo.
  const canUndo = caps?.capabilities.undo_last?.available === true;

  const split = useCallback(
    async (target: SplitTarget) => {
      if (!plan) return;
      if (plan.kind === 'refused') return overlay.toast(plan.reason, { tone: 'error' });
      if (!splitter) return overlay.toast(NO_SPLIT_COMMAND, { tone: 'error' });
      const yes = await overlay.confirm({
        title: 'Split this take?',
        body: <SplitConfirmBody plan={plan} target={target} canUndo={canUndo} />,
        confirmLabel: 'Split take',
      });
      if (!yes) return;
      const result = await journal.act(splitCommand(splitter, plan, target, canUndo && plan.kind === 'daw' ? daw.undoLast : undefined));
      if (!result.ok) return overlay.toast(result.refusal.reason, pressError(result.refusal.code));
      const done = `Split ${isolatedIfRtl(target.label)} at ${clock(target.at, { full: true })}. The line has two takes now.`;
      if (plan.kind === 'recorder' || (plan.kind === 'daw' && canUndo))
        overlay.toastUndo(done, () => journal.undo(result.value.id), { entry: result.value.id });
      else overlay.toast(`${done} ${result.value.value.message}`);
    },
    [journal, plan, splitter, canUndo, daw],
  );

  const latest = useRef({ split, resolve, plan });
  latest.current = { split, resolve, plan };
  useEffect(() => {
    const act = (id: string): void => {
      const target = latest.current.resolve(id);
      if (target) void latest.current.split(target);
      else overlay.toast(NO_TAKE_TO_SPLIT, { tone: 'error' });
    };
    const offAction = registerFlagAction('stackAsTakes', act);
    const offControl = registerTakeControl({
      id: 'split',
      order: 30,
      render: ({ passage }): ReactNode => {
        if (!latest.current.resolve(passage.id)) return null;
        const refused = plan?.kind === 'refused' ? plan.reason : plan ? undefined : 'Checking what the DAW can do.';
        return <SplitButton reason={refused} onSplit={() => act(passage.id)} />;
      },
    });
    // The word menu's "Split into takes", on a line whose one take reads it twice.
    const offMenu = registerWordMenuSection({
      order: 310,
      items: ({ summary }) => {
        const pid = summary.items[0]?.pid;
        if (pid === undefined || !latest.current.resolve(pid)) return [];
        const refused = plan?.kind === 'refused' ? plan.reason : plan ? undefined : 'Checking what the DAW can do.';
        return [{ key: 'split-takes', label: 'Split into takes', ...(refused ? { unavailable: refused } : {}), onSelect: () => act(pid) }];
      },
    });
    return () => {
      offAction();
      offControl();
      offMenu();
    };
  }, [plan]);

  return { plan, split };
}
