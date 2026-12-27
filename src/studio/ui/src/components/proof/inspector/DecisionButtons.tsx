import type { FindingReviewStatus } from '../../../types';
import { Button } from '../../primitives/Button';
import { KeyChord } from '../../primitives/KeyCap';
import type { CommandId } from '../../../input/commands.catalog';
import { gestureKeys } from '../../../input/hints';
import { useUserKeymap } from '../../../input/useUserKeymap';
import type { FixKind } from '../resolution';

const DECISIONS: ReadonlyArray<{ label: string; command: CommandId; status: FindingReviewStatus; fix?: FixKind }> = [
  { label: 'Needs pickup', command: 'proof.decide.pickup', status: 'accepted', fix: 'pickup' },
  { label: 'Fix in edit', command: 'proof.decide.edit', status: 'accepted', fix: 'edit' },
  { label: 'Fine as read', command: 'proof.decide.waive', status: 'dismissed' },
  { label: 'Defer', command: 'proof.decide.defer', status: 'deferred' },
];

/**
 * The rebuilt Inspector's decision group: Needs pickup, Fix in edit, Fine as read and Defer, each with the cap of the first key its command has now (none when it has no key). The stored status is
 * the finding's own review status: both of the first two are `accepted`, and the one pressed is saved beside it as the fix (#4445), so
 * any of the four can be pressed on any note (the mock's group is a two-column grid of equal buttons). `fix` (from `fixKindOf`) says which
 * of the two is shown pressed.
 * Fine as read (the mock's Waive, research note A6) is `dismissed`: the narrator heard it and it is right. The keys themselves are registered by the page.
 */
export function DecisionButtons({
  status,
  fix,
  disabled = false,
  offReason,
  pendingStatus,
  pendingFix,
  onDecide,
}: {
  status: FindingReviewStatus;
  fix: FixKind;
  /** The evidence changed or another action is running: every button is inert. */
  disabled?: boolean;
  /** Why none of them can act now, said on each; they stay in the tab order. */
  offReason?: string;
  /** The status being saved, if any. */
  pendingStatus?: FindingReviewStatus;
  pendingFix?: FixKind;
  onDecide: (status: FindingReviewStatus, fix?: FixKind) => void;
}) {
  const keymap = useUserKeymap();
  return (
    <div role="group" aria-label="Resolution" className="grid grid-cols-2 gap-2">
      {DECISIONS.map((decision) => {
        const pressed = status === decision.status && (decision.fix === undefined || decision.fix === fix);
        const gesture = keymap[decision.command]?.[0];
        return (
          <Button
            key={decision.label}
            // An Undo draws the note again: the message's hand-back finds the button that stands where this one did by its id.
            id={`proof-decide-${decision.fix ?? decision.status}`}
            variant="secondary"
            size="lg"
            // A rebound chord can be wider than the room beside the name: the caps then go under it, and wrap among themselves (#4845).
            className={`flex-wrap justify-between ${pressed ? 'outline-2 outline-offset-1 outline-[var(--accent)]' : ''}`}
            aria-pressed={pressed}
            disabled={disabled}
            disabledReason={offReason}
            pending={pendingStatus === decision.status && (decision.fix === undefined || decision.fix === pendingFix)}
            onClick={() => onDecide(decision.status, decision.fix)}
          >
            {decision.label}
            {gesture && (
              <span className="flex max-w-full min-w-0 [&>span]:flex-wrap">
                <KeyChord keys={gestureKeys(gesture)} />
              </span>
            )}
          </Button>
        );
      })}
    </div>
  );
}
