import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import type { FindingReviewStatus } from '../../../types';
import { Button } from '../../primitives/Button';
import { KeyChord } from '../../primitives/KeyCap';
import { TooltipTarget } from '../../primitives/Tooltip';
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
 * One decision button: its name, then the caps of its key. The button keeps one line (#4845): a chord too wide to stand beside the name is not
 * drawn at all, not a part of it, and the button's hint says the keys instead, as the chapter arrows' hints do.
 */
function DecisionButton({
  label,
  keys,
  className,
  disabledReason,
  ...button
}: { label: string; keys: string[] | undefined } & Omit<ComponentProps<typeof Button>, 'children' | 'variant' | 'size'>) {
  const name = useRef<HTMLSpanElement>(null);
  const caps = useRef<HTMLSpanElement>(null);
  const [wrapped, setWrapped] = useState(false);
  const chord = keys?.join('+');
  useLayoutEffect(() => {
    // Wrapped is under the name. Both are read again when the button's width or the text size changes.
    const measure = () =>
      setWrapped(!!name.current && !!caps.current && caps.current.offsetTop >= name.current.offsetTop + Math.max(1, name.current.offsetHeight));
    measure();
    if (typeof ResizeObserver === 'undefined' || !name.current?.parentElement) return;
    const observer = new ResizeObserver(measure);
    observer.observe(name.current.parentElement);
    if (caps.current) observer.observe(caps.current);
    return () => observer.disconnect();
  }, [chord]);
  return (
    // The hint of a button that is off says why, and is the button's own.
    <TooltipTarget text={wrapped && !disabledReason ? `${label} (${chord})` : ''} className="flex min-w-0">
      <Button {...button} aria-keyshortcuts={chord} disabledReason={disabledReason} variant="secondary" size="lg" className={`min-w-0 grow ${className}`}>
        <span className="flex min-w-0 grow flex-wrap items-center justify-center gap-x-1.5">
          <span ref={name}>{label}</span>
          {keys && (
            // Under the name it takes no height, so none of it shows; it keeps its width, so it comes back when there is room.
            <span ref={caps} className={wrapped ? 'h-0 overflow-hidden' : 'flex'}>
              <KeyChord keys={keys} />
            </span>
          )}
        </span>
      </Button>
    </TooltipTarget>
  );
}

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
          <DecisionButton
            key={decision.label}
            label={decision.label}
            keys={gesture && gestureKeys(gesture)}
            // An Undo draws the note again: the message's hand-back finds the button that stands where this one did by its id.
            id={`proof-decide-${decision.fix ?? decision.status}`}
            className={pressed ? 'outline-2 outline-offset-1 outline-[var(--accent)]' : ''}
            aria-pressed={pressed}
            disabled={disabled}
            disabledReason={offReason}
            pending={pendingStatus === decision.status && (decision.fix === undefined || decision.fix === pendingFix)}
            onClick={() => onDecide(decision.status, decision.fix)}
          />
        );
      })}
    </div>
  );
}
