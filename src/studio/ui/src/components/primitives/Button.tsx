import { PENDING_ANCHOR, PendingLabel } from './PendingSpinner';
import type { ComponentProps } from 'react';
import { HIT_AREA } from './hitArea';
import { TooltipTarget } from './Tooltip';
import { useEchoGuard, useTakesFocus } from './echoGuard';
import { ignoreKeyRepeat } from './keyRepeat';

// `secondary` is the mocks' outlined button, filled `--surface` so it reads the same on the page background and in a card.
// `ghost` is the same button with no fill, for the rare one on a tinted surface. `link` is the underlined text action that sits
// inside a sentence: it takes the sentence's font, size and colour and draws none of the button chrome. `inverse` is for a button on an
// ink-coloured surface (the Script selection toolbar): no border or fill, the surface's own text colour and a white wash on hover.
// `danger-solid` is the filled red of an action that destroys data, the confirm of a `ConfirmDialog` that deletes; `danger` is its outlined form for
// a destructive action that sits among others on a page.
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid' | 'inverse' | 'link';
// `lg` is 40 px (`--button-height-lg`), the Inspector's decision buttons. `md` is the mocks' 32 px button (`--button-height`); `sm` is 28 px (`--button-height-sm`), for the companion and dense rows.
type ButtonSize = 'lg' | 'md' | 'sm';

const VARIANT_CLASSES: Record<Exclude<ButtonVariant, 'link'>, string> = {
  primary: 'border-transparent bg-[var(--accent)] text-[var(--accent-contrast)] not-aria-disabled:hover:bg-[var(--accent-strong)]',
  secondary: 'border-[var(--btn-line)] bg-[var(--surface)] text-[var(--text)] not-aria-disabled:hover:bg-[var(--surface-2)]',
  ghost: 'border-[var(--line-strong)] bg-transparent text-[var(--text)] not-aria-disabled:hover:bg-[var(--surface-2)]',
  danger: 'border-[var(--danger)] bg-transparent text-[var(--danger-text)] not-aria-disabled:hover:bg-[var(--review-soft)]',
  'danger-solid': 'border-[var(--danger)] bg-[var(--danger)] text-[var(--danger-contrast)] not-aria-disabled:hover:brightness-110',
  inverse: 'border-transparent bg-transparent text-inherit not-aria-disabled:hover:bg-white/15',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  lg: 'min-h-[var(--button-height-lg)]',
  md: 'min-h-[var(--button-height)]',
  sm: 'min-h-[var(--button-height-sm)]',
};

// The measured spec: the height includes the 1 px border, 12 px each side, the label Barlow Condensed
// at `--font-size-sm`, 600, uppercase, tracked `--tracking-button`, on one line (`leading-none`, centred by the flex box). A label
// that wraps grows the button rather than spilling out of it. Disabled, native `disabled` and `aria-disabled` alike (an `aria-disabled` button
// stays focusable so it can say why, and must not look live), is one look for every outlined or filled variant: `--surface-2` fill and
// `--text-muted` label (4.5:1), its edge kept (controlLines.test.ts), so a disabled destructive button still shows its red rim, with a
// not-allowed cursor and no hover change. A dimmed copy of each variant measured 2.4:1 for a primary's label, faded a destructive and a
// secondary button into two washed-out families, and in dark left a ghost looking live (alignment audit R3EN2-14, R3MS-5, R4SE2-10, R3SB2-17); the mock's `.btn[disabled]` is `opacity: .5`. `inverse`, on an ink surface, keeps the 55% dim.
// A pending button is `aria-disabled` too but keeps its own busy look (60%, `aria-busy`).
const CHROME =
  "inline-flex select-none items-center justify-center gap-1.5 rounded-[var(--radius-button)] border px-3 py-1 font-['Barlow_Condensed',sans-serif] text-[length:var(--font-size-sm)] leading-none font-semibold tracking-[var(--tracking-button)] uppercase motion-ok:transition disabled:pointer-events-none aria-busy:opacity-60 not-aria-busy:aria-disabled:cursor-not-allowed";
const DISABLED_LOOK =
  'disabled:bg-[var(--surface-2)] disabled:text-[var(--text-muted)] not-aria-busy:aria-disabled:bg-[var(--surface-2)] not-aria-busy:aria-disabled:text-[var(--text-muted)]';
const DISABLED_DIM = 'disabled:opacity-55 not-aria-busy:aria-disabled:opacity-55';
const LINK = `${HIT_AREA} inline cursor-pointer underline disabled:pointer-events-none disabled:opacity-55 aria-busy:cursor-default aria-busy:opacity-60 not-aria-busy:aria-disabled:cursor-not-allowed not-aria-busy:aria-disabled:opacity-55`;

function buttonClasses(variant: ButtonVariant = 'primary', size: ButtonSize = 'md') {
  return variant === 'link' ? LINK : `${CHROME} ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${variant === 'inverse' ? DISABLED_DIM : DISABLED_LOOK}`;
}

// `ComponentProps` carries `ref` (React 19 passes it as a prop), for the caller that has to put focus back on a button it disabled.
type Props = ComponentProps<'button'> & {
  variant?: ButtonVariant;
  // Ignored by `link`, which is as tall as the text it sits in.
  size?: ButtonSize;
  // The action this button started is running. The button says so (`aria-busy`, dimmed, a spinner over its label at the same size) and
  // ignores a press, but stays focusable, so a keyboard user does not lose their place the way they do when a button becomes `disabled`.
  pending?: boolean;
  // The button cannot act now, and this says why. It is `aria-disabled` rather than `disabled`, so it keeps its place in the tab order and
  // its reason is a tooltip a keyboard reaches; a press does nothing. A button that is sometimes off passes `''` while it is on, so the tooltip wrapper stays and focus is not lost when the reason comes and goes. A button that is off with no reason is a button that "does nothing" (#3276).
  disabledReason?: string;
  /** Where the reason's tooltip opens (`TooltipTarget`'s `side`). */
  disabledReasonSide?: 'top' | 'bottom';
  // This button takes the place of the one just pressed: it ignores a press that comes right after a click on a control that has since left the page (`useEchoGuard`), the second click of a double click. A caller that swaps one button for another at the same spot gives each a distinct `key`.
  replacesPressed?: boolean;
};

// The look lives here and nowhere else: a caller's `className` is for layout (margin, width, flex, visibility), never for padding,
// type or height. `src/buttonOverrides.test.ts` holds that line.
export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  type = 'button',
  pending = false,
  disabledReason,
  disabledReasonSide,
  disabled,
  replacesPressed,
  onClick,
  onKeyDown,
  children,
  ref,
  ...rest
}: Props) {
  const echo = useEchoGuard(replacesPressed);
  const taking = useTakesFocus(replacesPressed, ref);
  const gated = pending || Boolean(disabledReason);
  const button = (
    <button
      ref={taking}
      type={type}
      aria-busy={pending || undefined}
      aria-disabled={gated || undefined}
      // The reason a button is off is its description for assistive technology, as the tooltip is for the pointer.
      aria-description={disabledReason || undefined}
      // A press does nothing while pending, and it does not submit a form either (`preventDefault` stops the native submit).
      onClick={gated ? (event) => event.preventDefault() : (event) => !echo(event) && onClick?.(event)}
      // Inside its tooltip's wrapper the button grows to the wrapper, so a button the layout stretches (a grid cell, a column) still fills its cell.
      className={`${buttonClasses(variant, size)} ${disabledReason === undefined ? '' : 'grow'} ${pending ? PENDING_ANCHOR : ''} ${className}`}
      // A held Enter or Space is one press (#4619): each repeat would run the action again as soon as it is free. A button that steps while held is an `IconButton` with `repeats`.
      onKeyDown={(event) => {
        ignoreKeyRepeat(event);
        onKeyDown?.(event);
      }}
      {...rest}
      // Never natively disabled while pending: that lets the pointer through, and takes focus with it (#3925). `aria-disabled` and the click above hold it.
      disabled={disabled && !pending}
    >
      {pending ? <PendingLabel>{children}</PendingLabel> : children}
    </button>
  );
  return disabledReason === undefined ? (
    button
  ) : (
    <TooltipTarget text={disabledReason} side={disabledReasonSide}>
      {button}
    </TooltipTarget>
  );
}
