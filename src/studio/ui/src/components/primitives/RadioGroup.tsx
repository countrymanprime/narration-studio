import { Radio as BaseRadio } from '@base-ui/react/radio';
import { RadioGroup as BaseRadioGroup } from '@base-ui/react/radio-group';
import { useId, type ReactNode } from 'react';
import { ignoreChordPress } from './chordKeys';
import { HIT_AREA } from './hitArea';
import { TooltipTarget } from './Tooltip';

export type RadioOption<Value extends string> = {
  value: Value;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
  /** Why a disabled option is off: a tooltip over it and its accessible description, with no text drawn in the page (design system, No in-flow instructions).
   *  Pass `''` while there is none if it can arrive while the group is up. */
  reason?: string;
};

/**
 * A labelled choice of one from a short, named list (docs/design/design-system.md#base-ui-wrappers: Base UI styled with the app's tokens, never imported
 * directly by app code). Unlike Select, every option's label and its help text are always visible at once - for a
 * handful of options where seeing them side by side matters ("Not a chapter" versus
 * "Keep for later" beside "Not a chapter"), not for a long list.
 */
export function RadioGroup<Value extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
  options: readonly RadioOption<Value>[];
}) {
  return (
    <BaseRadioGroup aria-label={label} value={value} onValueChange={(next) => onChange(next as Value)} className="space-y-2.5">
      {options.map((option) => (
        <RadioItem key={option.value} {...option} />
      ))}
    </BaseRadioGroup>
  );
}

/**
 * One radio outside a RadioGroup, controlled by `checked`: a one-item group, so it gets a `name` for the form and
 * `onCheckedChange` when pressed. Arrow keys move only between radios that share a RadioGroup, so a set of
 * choices belongs in RadioGroup; use this where each radio sits in its own row.
 */
export function Radio({
  value,
  label,
  description,
  disabled,
  name,
  checked,
  onCheckedChange,
}: RadioOption<string> & { name?: string; checked: boolean; onCheckedChange: () => void }) {
  return (
    <BaseRadioGroup name={name} value={checked ? value : ''} onValueChange={() => onCheckedChange()} aria-label={typeof label === 'string' ? label : undefined}>
      <RadioItem value={value} label={label} description={description} disabled={disabled} />
    </BaseRadioGroup>
  );
}

function RadioItem({ value, label, description, disabled, reason }: RadioOption<string>) {
  const descriptionId = useId();
  const reasonId = useId();
  const why = disabled ? reason : undefined;
  const choice = (
    <label className={`flex items-center gap-2.5 text-sm ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}>
      <BaseRadio.Root
        value={value}
        disabled={disabled}
        // A radio presses on Space's keyup.
        onKeyDown={ignoreChordPress}
        onKeyUp={ignoreChordPress}
        aria-describedby={[why ? reasonId : '', description ? descriptionId : ''].filter(Boolean).join(' ') || undefined}
        // Unselected is a --surface disc inside the --line-strong rim, which holds 3:1 (WCAG 1.4.11, paletteContrast.test.ts): a choice not taken must not
        // look switched off (#4390). The 16 px circle takes a press
        // 24 px each way (`HIT_AREA`), inside the 10 px between two options; the label beside it is part of the same target.
        className={`${HIT_AREA} inline-flex size-4 flex-none items-center justify-center rounded-full border border-[var(--line-strong)] bg-[var(--surface)] data-[checked]:border-[var(--accent)] data-[checked]:bg-[var(--surface-3)]`}
      >
        <BaseRadio.Indicator className="size-2 rounded-full bg-[var(--accent)] data-[unchecked]:hidden" />
      </BaseRadio.Root>
      <span className="font-medium">{label}</span>
    </label>
  );
  return (
    // The description sits outside the <label>, so a screen reader hears just the option's own name ("Front
    // matter"), not the name followed by its help text run together; aria-describedby adds it after the name.
    <div>
      {why ? (
        <span id={reasonId} className="sr-only">
          {why}
        </span>
      ) : null}
      {/* An option with a `reason` slot, empty or not, is wrapped from the start: a reason arriving must not replace the label just clicked,
          which the take keys would read as a click-through. */}
      {reason === undefined ? (
        choice
      ) : (
        <TooltipTarget text={why ?? ''} className="flex">
          {choice}
        </TooltipTarget>
      )}
      {description && (
        <div id={descriptionId} className="ms-[1.65rem] mt-0.5" style={{ color: 'var(--text-muted)' }}>
          {description}
        </div>
      )}
    </div>
  );
}
