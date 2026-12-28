import type { CommandId } from '../../../input/commands.catalog';
import { useCommandKey } from '../../../input/commandKey';
import { tooltipWithKey } from '../../../icons.catalog';
import type { ReactNode } from 'react';
import type { IconName } from '../../../icons.catalog';
import { Icon } from '../../primitives/Icon';
import { IconButton } from '../../primitives/IconButton';
import { TooltipTarget } from '../../primitives/Tooltip';

/**
 * The button a selection action draws. With a `reason` it is disabled but stays focusable, and the reason is its hint and its description (the
 * mock's rule: a control the DAW cannot do stays, with its own reason), so a slice never hides an action the narrator might look for.
 */
export function SelectionActionButton({
  icon,
  label,
  hint,
  reason,
  danger = false,
  command,
  onClick,
  children,
}: {
  icon?: IconName;
  label: string;
  /** What the hint says when the action is available; `command`'s key is added to it. */
  hint?: string;
  reason?: string;
  /** The red, destructive look (the toolbar paints it solid). */
  danger?: boolean;
  /** The command that runs it: its key, as it is now, ends the hint and is the button's `aria-keyshortcuts`. */
  command?: CommandId;
  onClick: (element: HTMLElement) => void;
  /** Replaces the icon, e.g. the scissors with the word "Delete" beside it. */
  children?: ReactNode;
}) {
  const key = useCommandKey(command);
  const named = tooltipWithKey(hint ?? label, key.label);
  const text = reason ? `${named} — ${reason}` : named;
  return (
    <TooltipTarget text={text}>
      <IconButton
        label={label}
        variant={danger ? 'danger' : undefined}
        data-danger={danger ? '' : undefined}
        aria-keyshortcuts={key.aria}
        aria-description={reason ? text : undefined}
        disabledReason={reason}
        onClick={(event) => onClick(event.currentTarget)}
      >
        {children ?? (icon ? <Icon name={icon} /> : null)}
      </IconButton>
    </TooltipTarget>
  );
}
