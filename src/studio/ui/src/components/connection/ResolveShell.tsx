import type { ReactNode } from 'react';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Dialog';

export type ResolveAction = {
  label: string;
  onPress: () => void;
  pending?: boolean;
  disabled?: boolean;
  /** Why the action is off, on its tooltip (#3365); the button stays focusable. */
  disabledReason?: string;
};

/**
 * The frame both resolve dialogs share: the header X is the way out (no Cancel), one primary action that fixes the problem and one
 * secondary (Check again). A press outside closes it too, since nothing here is lost by closing.
 */
export function ResolveShell({
  title,
  description,
  primary,
  secondary,
  extra,
  onClose,
  returnFocus,
  children,
}: {
  title: string;
  description: string;
  primary: ResolveAction;
  secondary: ResolveAction;
  /** A third action between Check again and the primary one: Start while the primary is Link project file…. */
  extra?: ResolveAction;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
}) {
  const button = (action: ResolveAction, variant: 'primary' | 'secondary') => (
    <Button
      variant={variant}
      // Where a caller puts focus when the primary action changes under it.
      {...(variant === 'primary' ? { 'data-resolve-primary': '' } : {})}
      // Below: above, a footer button's reason covers the dialog's last line (#3732).
      disabledReasonSide="bottom"
      pending={action.pending}
      {...(action.disabledReason !== undefined ? { disabledReason: action.disabled ? action.disabledReason : '' } : {})}
      {...(action.disabled && !action.disabledReason ? { 'aria-disabled': true } : {})}
      onClick={action.disabled ? undefined : action.onPress}
    >
      {action.label}
    </Button>
  );
  return (
    <Dialog
      title={title}
      description={description}
      onClose={onClose}
      dismissOnOutsidePress
      returnFocus={returnFocus}
      actionsAlign="end"
      actions={
        <>
          {button(secondary, 'secondary')}
          {extra ? button(extra, 'secondary') : null}
          {button(primary, 'primary')}
        </>
      }
    >
      <div className="mt-3 flex flex-col gap-3 text-sm">{children}</div>
    </Dialog>
  );
}
