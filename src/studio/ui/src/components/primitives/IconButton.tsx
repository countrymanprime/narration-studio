import { PendingSpinner } from './PendingSpinner';
import { ignoreKeyRepeat } from './keyRepeat';
import type { ComponentPropsWithRef } from 'react';
import { nameFor, tooltipWithKey, CATALOG, type CatalogRow, type IconName } from '../../icons.catalog';
import { useCommandKey } from '../../input/commandKey';
import { Icon } from './Icon';
import { TooltipTarget } from './Tooltip';
import { useEchoGuard, useTakesFocus } from './echoGuard';

// `ghost` has no border or fill until hovered: a quiet control inside another control's box (the clear button inside a SearchField).
type IconButtonVariant = 'default' | 'primary' | 'danger' | 'ghost';

const VARIANT_CLASSES: Record<IconButtonVariant, string> = {
  default:
    'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--text-muted)] not-aria-disabled:hover:border-[var(--accent)] not-aria-disabled:hover:text-[var(--accent)] aria-expanded:border-[var(--accent)] aria-expanded:bg-[var(--accent-soft)] aria-pressed:border-[var(--accent)] aria-pressed:bg-[var(--accent-soft)] data-tinted:border-[var(--accent)] data-tinted:bg-[var(--accent-soft)]',
  primary: 'border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-contrast)] not-aria-disabled:hover:bg-[var(--accent-strong)]',
  danger: 'border-[var(--danger)] bg-[var(--surface)] text-[var(--danger-text)] not-aria-disabled:hover:bg-[var(--review-soft)]',
  ghost: 'border-transparent bg-transparent text-[var(--text-muted)] not-aria-disabled:hover:bg-[var(--surface-2)] not-aria-disabled:hover:text-[var(--text)]',
};

// `md` is 36 px, `--button-height`; `sm` is 32 px, `--button-height-sm`, beside a small Button in a dense row; `xs` is 28 px, inside a 36 px field;
// `lane` is 44 px wide and as tall as its row, with a larger icon: the end of a lane it pages (the Editing waveform's arrows), so it is the lane's
// height and a 44 px target, not a dense-row square beside a lane twice its height.
type IconButtonSize = 'md' | 'sm' | 'xs' | 'lane';

const SIZE_CLASSES: Record<IconButtonSize, string> = {
  md: 'size-[var(--button-height)]',
  sm: 'size-[var(--button-height-sm)]',
  xs: 'size-7',
  lane: 'w-11 min-h-[var(--button-height-sm)] self-stretch text-lg',
};

type Base = Omit<ComponentPropsWithRef<'button'>, 'aria-label' | 'title'> & {
  variant?: IconButtonVariant;
  size?: IconButtonSize;
  // The action this button started is running: the icon becomes a spinner, the button is marked busy and ignores a press, and it
  // stays focusable so a keyboard user keeps their place.
  pending?: boolean;
  // This button takes the place of the one just pressed: it ignores a press that comes right after a click on another element (`useEchoGuard`), the second click of a double click. A caller that swaps one button for another at the same spot gives each a distinct `key`, so the old button is gone.
  replacesPressed?: boolean;
  // Disables the button while keeping it focusable and hoverable, unlike the native `disabled` attribute (D6, WCAG 1.4.13): a native
  // `disabled` button takes no focus, so its explanation needs a wrapper workaround (see `TooltipTarget`'s `disabledChild` case). Pass
  // the reason here instead and pair it with a plain `<TooltipTarget text={disabledReason}>`; the tooltip is reachable because the
  // button itself, not a wrapper, carries it.
  disabledReason?: string;
  /** The pressed look for a button that is not a toggle to assistive technology: its name already says which way a press goes. */
  tinted?: boolean;
  /** Called when the button is pressed while `disabledReason` holds it off: a screen that answers the press with the reason (a toast, as its key does) says it here. */
  onGatedPress?: () => void;
  /** What the tooltip says when the button is usable, in place of its label: for a button whose label is a short name and whose hint says what pressing it will do. */
  hint?: string;
  /** The hint for keyboard focus, in place of `hint` (`TooltipTarget keyboardText`): the same words with the key that presses the button. */
  keyboardHint?: string;
  /** A held Enter or Space presses the button again with every key repeat (stepping, zooming, scrolling). Absent, a held key presses once, so a play control does not toggle with every repeat (`keyRepeat.ts`). */
  repeats?: boolean;
};

// Either a `label` (the accessible name, for a control the catalogue has no row for) or an `action` (a catalogue key, docs/design/design-system.md#layout-rules:
// the name, the hint and the icon come from `icons.catalog.ts`). Both together is allowed and `label` wins the name and the hint.
type Props = Base &
  (
    | {
        // The accessible name. An icon has no text, so one of `label` and `action` is required: it is what a screen reader says and what a hint repeats.
        label: string;
        action?: IconName;
      }
    | { label?: string; action: IconName }
  );

// A square button that holds one icon. Its look was a class string pasted at every call site; this is the one place
// it lives. A hint is composed around it, `<TooltipTarget text="..."><IconButton .../></TooltipTarget>`, because
// the hint often says more than the label and the wrapper sometimes needs its own layout class. A disabled one is dimmed and
// takes no hover, like `Button`. It also renders as the button of a Base UI part (`render={<IconButton .../>}`), so it
// forwards every attribute and the ref.
export function IconButton({
  label,
  action,
  variant = 'default',
  size = 'md',
  className = '',
  type = 'button',
  pending = false,
  replacesPressed,
  disabled,
  disabledReason,
  onGatedPress,
  tinted = false,
  hint,
  keyboardHint,
  onClick,
  onKeyDown,
  repeats = false,
  children,
  ref,
  ...rest
}: Props) {
  const echo = useEchoGuard(replacesPressed);
  const taking = useTakesFocus(replacesPressed, ref);
  // The key of the action's own command, as it is now; a button with its own `label` names none.
  const key = useCommandKey(label === undefined && action !== undefined ? (CATALOG[action] as CatalogRow).command : undefined);
  const gated = pending || Boolean(disabledReason);
  const name = label ?? (action === undefined ? undefined : nameFor(action));
  const button = (
    <button
      ref={taking}
      type={type}
      aria-label={name}
      aria-keyshortcuts={key.aria}
      aria-busy={pending || undefined}
      aria-disabled={gated || undefined}
      // The reason a button is off is its description for assistive technology, as the hint is for the pointer.
      aria-description={disabledReason || undefined}
      // A button meant to repeat takes every quick click too: a stepping arrow may be drawn again by its own step (`dialogClosed.ts`).
      data-repeats={repeats || undefined}
      data-tinted={tinted || undefined}
      // A press does nothing while pending or gated, and it does not submit a form either (`preventDefault` stops the native submit).
      onClick={
        gated
          ? (event) => {
              event.preventDefault();
              if (disabledReason && !pending) onGatedPress?.();
            }
          : (event) => !echo(event) && onClick?.(event)
      }
      // `display` has no specificity here, so a caller can hide it (`hidden max-md:inline-flex`) without a class fight.
      className={`${SIZE_CLASSES[size]} items-center justify-center rounded-[var(--radius-button)] border disabled:pointer-events-none disabled:opacity-55 aria-busy:opacity-60 not-aria-busy:aria-disabled:cursor-not-allowed not-aria-busy:aria-disabled:opacity-55 [:where(&)]:inline-flex [:where(&)]:flex-none ${VARIANT_CLASSES[variant]} ${className}`}
      onKeyDown={(event) => {
        if (!repeats) ignoreKeyRepeat(event);
        onKeyDown?.(event);
      }}
      {...rest}
      // Never natively disabled while pending: that lets the pointer through (#3925).
      disabled={disabled && !pending}
    >
      {pending ? (
        <PendingSpinner />
      ) : (
        (children ??
        (action === undefined ? null : (
          // A tinted action (record) keeps its colour only on the outlined look; on a filled variant the variant's own text colour wins.
          <span className={variant === 'default' && (CATALOG[action] as CatalogRow).tint === 'rec' ? 'contents text-[var(--rec-text)]' : 'contents'}>
            <Icon name={action} />
          </span>
        )))
      )}
    </button>
  );
  // An action brings its own hint (the tooltip, then its shortcut); a gated button's hint is its reason, so the narrator who hovers or tabs to
  // it learns why it is off. A button with only a `label` keeps the caller's composition.
  return action === undefined ? (
    button
  ) : (
    <TooltipTarget
      text={disabledReason || (hint ?? label ?? tooltipWithKey(nameFor(action), key.label))}
      keyboardText={disabledReason ? undefined : keyboardHint}
    >
      {button}
    </TooltipTarget>
  );
}
