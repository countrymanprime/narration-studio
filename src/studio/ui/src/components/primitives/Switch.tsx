import { HIT_AREA } from './hitArea';
import { Switch as BaseSwitch } from '@base-ui/react/switch';
import { useId, type ReactNode } from 'react';

// An on/off setting: a track with a thumb, then its label, and pressing the label toggles it. It is a `role="switch"`
// (Base UI), which announces "on" and "off", the right semantics for a setting that takes effect at once, where a checkbox
// says "checked". The Settings `bool` kind is a row of it (ScopedSetting). Controlled.
// `disabledReason` is a switch that cannot be changed and says why (component selection, CS-K3): it stays in the Tab order,
// announces itself unavailable with the reason as its description, ignores a press, and draws the reason beside its label, so
// a keyboard, a pointer and a screen reader all get the same sentence. Plain `disabled` is for a switch whose reason the
// surrounding row already gives.
export function Switch({
  checked,
  onChange,
  disabled,
  disabledReason,
  className = '',
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** Why the switch cannot be changed now: one short sentence. It keeps the switch focusable and is drawn beside the label. */
  disabledReason?: string;
  /** Added to the label, for a switch that fills a row. */
  className?: string;
  children: ReactNode;
}) {
  const reasonId = useId();
  const off = Boolean(disabledReason);
  const label = (
    <label className={`inline-flex items-center gap-2 text-sm ${disabled || off ? '' : 'cursor-pointer'} ${className}`.trim()}>
      <BaseSwitch.Root
        checked={checked}
        disabled={disabled}
        readOnly={off}
        aria-disabled={off || undefined}
        aria-describedby={off ? reasonId : undefined}
        onCheckedChange={(next) => !off && onChange(next)}
        // Off, the rim is --line-strong, which holds 3:1 (WCAG 1.4.11, paletteContrast.test.ts), so off does not look unavailable (#4390).
        // The track is drawn 36 x 20; HIT_AREA takes presses in a 24 px band around it (WCAG 2.2 target size, alignment audit R3SE1-7, R3SE2-13).
        className={`${HIT_AREA} inline-flex h-5 w-9 flex-none items-center rounded-full border border-[var(--line-strong)] bg-[var(--surface-3)] p-0.5 data-[checked]:border-[var(--accent)] data-[checked]:bg-[var(--accent)] data-[disabled]:opacity-40 data-[readonly]:opacity-40 motion-ok:transition-colors`}
      >
        <BaseSwitch.Thumb className="size-3.5 rounded-full bg-[var(--surface)] shadow-[var(--shadow)] data-[checked]:translate-x-4 motion-ok:transition-transform" />
      </BaseSwitch.Root>
      {/* min-w-0: a long label shrinks and clips inside its column instead of running behind the next one. */}
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  );
  // The reason stands beside the label, not inside it: inside, it would be read as part of the switch's name and again as its description.
  if (!off) return label;
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {label}
      <span id={reasonId} className="text-xs text-[var(--text-muted)]">
        {disabledReason}
      </span>
    </span>
  );
}
