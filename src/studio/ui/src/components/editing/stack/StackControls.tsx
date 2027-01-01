import { Button } from '../../primitives/Button';
import { TooltipTarget } from '../../primitives/Tooltip';
import { canStack, isStacked, movableTakes } from '../model/stacking';
import { RetryBar } from './RetryBar';
import { STACK_TEXT } from './stackText';
import type { StackLine } from './types';

export interface StackControlsProps {
  line: StackLine;
  /** Why stacking is off for the line (the DAW cannot, or a take is kept), or undefined. */
  reason: string | undefined;
  onStack: () => void;
  onUnstack: () => void;
  /** Whether the page offers stacking: the line's retry choice and its stack action. */
  offerStack: boolean;
  /** The retry choice of the line changed. */
  onMode: () => void;
}

/** A button that is off with its reason as the hint, so a control the DAW cannot do still says why. */
function Action({ label, reason, onClick, attr }: { label: string; reason: string | undefined; onClick: () => void; attr: string }) {
  const button = (
    <Button variant="secondary" size="sm" disabled={reason !== undefined} {...{ [attr]: '' }} onClick={onClick}>
      {label}
    </Button>
  );
  return reason === undefined ? button : <TooltipTarget text={reason}>{button}</TooltipTarget>;
}

/**
 * What a line's takes offer about retries: where stacking is offered, how the line keeps them (the retry bar at the passage level, which
 * carries the stack action under stack); and the un-stack of a stacked line.
 */
export function StackControls({ line, reason, onStack, onUnstack, offerStack, onMode }: StackControlsProps) {
  const count = movableTakes(line).length;
  if (!offerStack && !isStacked(line)) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" data-stack-controls={line.id}>
      {offerStack ? (
        <RetryBar
          level="passage"
          chapterId={line.chapterId}
          passageId={line.id}
          scope="passage"
          count={canStack(line) ? count : 0}
          reason={reason}
          onStack={onStack}
          onChange={onMode}
        />
      ) : null}
      {isStacked(line) ? <Action label={STACK_TEXT.unstack} reason={reason} onClick={onUnstack} attr="data-unstack" /> : null}
    </div>
  );
}
