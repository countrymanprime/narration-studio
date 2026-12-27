import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faXmark } from '@fortawesome/free-solid-svg-icons';
import { useLayoutEffect, useRef, type ComponentPropsWithRef, type KeyboardEvent } from 'react';
import { noteTyped } from '../../input/targets';
import { Icon } from './Icon';
import { IconButton } from './IconButton';
import { TextField } from './TextField';
import { TooltipTarget } from './Tooltip';

// A text field for filtering a list or the manuscript, with a clear button inside it once there is something to clear. The
// clear button returns focus to the field, so typing can continue. Named by `label` (aria-label); controlled.
export function SearchField({
  label,
  value,
  onChange,
  placeholder,
  clearLabel = 'Clear search',
  autoFocus = false,
  onKeyDown,
  combobox,
  leadingIcon = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  clearLabel?: string;
  autoFocus?: boolean;
  // Enter, in the manuscript search, fires the debounced query immediately (R1) instead of waiting.
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  // The field is the text box of a combobox whose list it drives (the Booth's speaker picker): its role and the attributes that name the list and the active row.
  combobox?: Pick<ComponentPropsWithRef<'input'>, 'role' | 'aria-controls' | 'aria-activedescendant' | 'aria-expanded' | 'aria-describedby'>;
  /** Draws a magnifier inside the box at its left, for a field that has no other sign it searches (alignment audit XSE1-19, R4SE2-2). */
  leadingIcon?: boolean;
}) {
  const fieldRef = useRef<HTMLInputElement>(null);
  // Emptied by the narrator (the clear button, Escape, or deleting through a question), the box still holds their typing as far as Ctrl+Z goes: it keeps the key, so one more
  // press does not take back a change in the app (#4766).
  const emptying = useRef(false);
  useLayoutEffect(() => {
    if (value === '' && emptying.current && fieldRef.current) {
      emptying.current = false;
      noteTyped(fieldRef.current);
    }
  }, [value]);
  return (
    <div className="relative w-full">
      <TextField
        ref={fieldRef}
        label={label}
        value={value}
        onChange={(next) => {
          // Deleted by hand too: a question may put the text back and empty the box only after its answer.
          emptying.current = next === '';
          onChange(next);
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) emptying.current = true;
          onKeyDown?.(event as KeyboardEvent<HTMLInputElement>);
        }}
        {...combobox}
        data-search-field
        // A placeholder too long for a narrow box ends in an ellipsis, not in half a letter.
        style={{ textOverflow: 'ellipsis', ...(value ? { paddingRight: '2.25rem' } : {}), ...(leadingIcon ? { paddingLeft: '2.25rem' } : {}) }}
      />
      {leadingIcon && (
        <span data-search-icon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--text-muted)]">
          <Icon name="find" />
        </span>
      )}
      {value && (
        // A quiet 28 px button inside the box, not a bordered 36 px square drawn 4 px inside the field's own border (alignment audit R4SE2-2, XPF-21).
        <TooltipTarget text={clearLabel} style={{ position: 'absolute', right: '.25rem', top: '50%', transform: 'translateY(-50%)' }}>
          <IconButton
            variant="ghost"
            size="xs"
            label={clearLabel}
            onClick={() => {
              emptying.current = true;
              onChange('');
              fieldRef.current?.focus();
            }}
          >
            <FontAwesomeIcon icon={faXmark} />
          </IconButton>
        </TooltipTarget>
      )}
    </div>
  );
}
