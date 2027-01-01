import { Button } from '../../primitives/Button';
import { DialogActions } from '../../primitives/Dialog';
import { SectionLabel } from '../../primitives/SectionLabel';
import { clock, clockRangeShown } from '../../../clock';
import type { StackPlan } from '../model/stacking';
import { shiftText, undoSentence, type StackActing } from './stackPlan';
import { STACK_TEXT } from './stackText';
import type { StackLine } from './types';
import { plural } from '../../../plural';

export type StackDirection = 'stack' | 'unstack';

export interface StackDialogProps {
  direction: StackDirection;
  plan: StackPlan;
  /** The lines the plan names, by passage id, for their words. */
  lines: ReadonlyMap<string, StackLine>;
  how: StackActing;
  /** Whether the app can take the DAW's step back. */
  canUndo?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** The dialog's title: what it does. */
export const stackTitle = (direction: StackDirection): string => (direction === 'stack' ? STACK_TEXT.action : STACK_TEXT.unstack);

const range = (at: number, len: number): string => clockRangeShown(at, at + len, { full: true });

/**
 * What stacking (or putting back) will do, before anything moves (the mock's `StackDialog`): the passages and their time ranges before and
 * after, how many takes, how far the audio that follows moves, and how the DAW undoes it. A DAW that works in steps lists its edits and the
 * backup made first; the recorder says the app makes the change itself. Cancel has the focus, and nothing moves until the last button.
 */
export function StackDialog({ direction, plan, lines, how, canUndo, onCancel, onConfirm }: StackDialogProps) {
  const stack = direction === 'stack';
  // The take as the takes list names it; its id only where the list gave no name.
  const nameOf = (passageId: string, takeId: string): string => lines.get(passageId)?.takes.find((t) => t.id === takeId)?.label ?? takeId;
  return (
    <div className="flex flex-col gap-3" data-stack-dialog>
      <p className="m-0" data-stack-summary>
        {plural(plan.takes, 'take', 'takes')} in {plural(plan.groups.length, 'passage', 'passages')}
        {stack ? ' move onto the first read’s spot' : ' go back to where they were recorded'}. {shiftText(plan.shift)}
      </p>
      <div className="flex flex-col gap-2.5">
        {plan.groups.map((g) => (
          <div key={g.passage.id} className="flex flex-col gap-0.5" data-stack-group={g.passage.id}>
            <div className="truncate" title={lines.get(g.passage.id)?.script}>
              <b className="font-mono">{clock(g.before.start, { full: true })}</b> {lines.get(g.passage.id)?.script}
            </div>
            <div className="font-mono text-sm text-[var(--text-muted)]" data-stack-span>
              {range(g.before.start, g.before.end - g.before.start)} → {range(g.after.start, g.after.end - g.after.start)}
            </div>
            {g.moves.map((m) => (
              <div key={m.takeId} className="font-mono text-sm text-[var(--text-muted)]" data-stack-move={m.takeId}>
                {nameOf(g.passage.id, m.takeId)} · {range(m.from, m.len)} → {range(m.to, m.len)}
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className="m-0 rounded-lg bg-[var(--info-soft)] px-3 py-2.5 text-sm" data-stack-undo>
        {undoSentence(how, canUndo, direction)}
      </p>
      {how.kind === 'steps' ? (
        <>
          <SectionLabel>{how.dawName} steps</SectionLabel>
          <ol className="m-0 pl-5" data-stack-steps>
            {how.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {stack && plan.region ? (
            <div className="font-mono text-sm text-[var(--text-muted)]" data-stack-backup>
              Backup first: {clockRangeShown(plan.region.start, plan.region.end, { full: true })}
            </div>
          ) : null}
        </>
      ) : null}
      {how.kind === 'recorder' ? <p className="m-0 text-sm text-[var(--text-muted)]">No DAW is asked: the built-in recorder keeps the takes itself.</p> : null}
      <DialogActions>
        <Button type="button" variant="secondary" autoFocus onClick={onCancel}>
          Cancel
        </Button>
        <Button type="button" variant="primary" disabled={!plan.groups.length} onClick={onConfirm}>
          {stack ? STACK_TEXT.stackGo : STACK_TEXT.unstackGo}
        </Button>
      </DialogActions>
    </div>
  );
}
