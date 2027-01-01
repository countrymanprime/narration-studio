import { Button } from '../../primitives/Button';
import { TooltipTarget } from '../../primitives/Tooltip';
import { isStacked } from '../model/stacking';
import { STACK_TEXT } from './stackText';
import type { StackLine } from './types';

export interface StackControlsProps {
  line: StackLine;
  /** Why the un-stack is off for the line (the DAW cannot, or a take is kept), or undefined. */
  reason: string | undefined;
  onUnstack: () => void;
}

/** The un-stack of a stacked line, under its takes. Off with its reason as the hint, so a control the DAW cannot do still says why. */
export function StackControls({ line, reason, onUnstack }: StackControlsProps) {
  if (!isStacked(line)) return null;
  const button = (
    <Button variant="secondary" size="sm" disabled={reason !== undefined} data-unstack="" onClick={onUnstack}>
      {STACK_TEXT.unstack}
    </Button>
  );
  return (
    <div className="flex flex-wrap items-center gap-2" data-stack-controls={line.id}>
      {reason === undefined ? button : <TooltipTarget text={reason}>{button}</TooltipTarget>}
    </div>
  );
}
