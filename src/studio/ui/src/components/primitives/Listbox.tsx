import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCheck } from '@fortawesome/free-solid-svg-icons';
import { Fragment, useEffect, useRef, type ComponentPropsWithoutRef, type ReactNode } from 'react';
import { isSecondClick, useEchoGuard } from './echoGuard';

export type ListboxOption = {
  id: string;
  label: ReactNode;
  // A second, muted line under the label (a category and a count).
  description?: ReactNode;
  // A glyph or dot before the label.
  leading?: ReactNode;
  // At the right of the row: a muted count or a key cap.
  trailing?: ReactNode;
  // A heading is drawn before the first option of each run of one group. Absent on every option: no headings.
  group?: string;
  // Off: the row is announced as unavailable and stays in the list. Its `description` should say why.
  disabled?: boolean;
  // A control at the right of the row, outside the option (an option may not hold a button): for the mouse only, hidden from assistive
  // technology and out of the Tab order, so the same thing must be reachable by a key from the text box that drives the list. The caller gives
  // it `tabIndex={-1}`. A press on it does not pick the option and does not take focus from the text box.
  action?: ReactNode;
  // A sentence for screen readers only, read after the option's name (`aria-describedby`): what a key does on this row.
  hint?: string;
};

/** The DOM id of one option, for the combobox's `aria-activedescendant`. */
export const listboxOptionId = (listId: string, optionId: string) => `${listId}-option-${optionId}`;

// A list of choices drawn on the popover surface: the frame, radius and
// shadow of Popover, undivided rows, the active row on `--surface-2` and the chosen one marked with an `--accent` check
// (read-aloud-control-bar/03). It is the popup of a combobox: focus stays in the text box that drives it, which moves the active
// row with the arrow keys and names it with `aria-activedescendant`, so the options are not in the Tab order; a press picks one.
// `footer` is drawn inside the frame but outside the listbox role, whose children may only be options.
export function Listbox({
  id,
  label,
  options,
  activeIndex,
  selectedId,
  onPick,
  onActive,
  empty,
  footer,
  flush = false,
  replacesPressed,
}: {
  id: string;
  label: string;
  options: readonly ListboxOption[];
  activeIndex?: number;
  selectedId?: string;
  onPick: (id: string) => void;
  // The pointer moved over a row: the owner of `activeIndex` makes it the active one, so Enter picks the row under the mouse and not another drawn the same.
  onActive?: (index: number) => void;
  // Shown instead of the list when there are no options.
  empty?: ReactNode;
  footer?: ReactNode;
  // Drops the frame, radius and shadow, for a list that sits inside a surface that already has them (the jump menu's dialog).
  flush?: boolean;
  // A press on a row puts other rows where it was (the jump menu's groups): as `Button`'s `replacesPressed`, the second click of a double click
  // that lands on a row drawn by the first picks nothing (#4908). A single click is never ignored.
  replacesPressed?: boolean;
}) {
  // The text box moves the active row with the arrow keys; in a list taller than its scroll box the row is brought into view, so
  // Enter never picks a row the narrator cannot see. Not on open: the list starts where its surface put it.
  const activeId = activeIndex === undefined ? undefined : options[activeIndex]?.id;
  const shown = useRef(activeId);
  useEffect(() => {
    if (shown.current === activeId) return;
    shown.current = activeId;
    if (activeId !== undefined) document.getElementById(listboxOptionId(id, activeId))?.scrollIntoView?.({ block: 'nearest' });
  }, [id, activeId]);
  return (
    <div
      className={`flex flex-col overflow-hidden bg-[var(--surface)] ${flush ? '' : 'rounded-[var(--radius-card)] border border-[var(--line-strong)] shadow-[var(--shadow-lg)]'}`}
    >
      {options.length > 0 ? (
        <div id={id} role="listbox" aria-label={label} className="flex flex-col">
          {options.map((option, index) => {
            const active = index === activeIndex;
            const selected = option.id === selectedId;
            const heading = option.group !== undefined && option.group !== options[index - 1]?.group;
            const button = (
              <OptionButton
                replacesPressed={replacesPressed}
                id={listboxOptionId(id, option.id)}
                role="option"
                tabIndex={-1}
                aria-selected={selectedId === undefined ? active : selected}
                aria-disabled={option.disabled || undefined}
                aria-describedby={option.hint ? `${listboxOptionId(id, option.id)}-hint` : undefined}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left aria-disabled:cursor-not-allowed aria-disabled:opacity-55 ${option.action ? 'min-w-0 flex-1' : `not-aria-disabled:hover:bg-[var(--surface-2)] ${active ? 'bg-[var(--surface-2)]' : ''}`}`}
                // A press picks without taking focus from the text box that drives the list.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => onPick(option.id)}
                // Movement, not entering: a list that opens or scrolls under a still mouse does not change the choice.
                onPointerMove={() => {
                  if (!onActive || index === activeIndex) return;
                  // The row is under the pointer already: nothing to scroll to.
                  shown.current = option.id;
                  onActive(index);
                }}
              >
                {selectedId !== undefined && (
                  <span className="w-3.5 flex-none text-[var(--accent)]" aria-hidden="true">
                    {selected && <FontAwesomeIcon icon={faCheck} />}
                  </span>
                )}
                {option.leading}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{option.label}</span>
                  {option.description && <span className="block text-xs text-[var(--text-muted)]">{option.description}</span>}
                </span>
                {option.trailing && <span className="flex-none text-xs text-[var(--text-muted)]">{option.trailing}</span>}
                {option.hint && (
                  <span id={`${listboxOptionId(id, option.id)}-hint`} className="sr-only">
                    {option.hint}
                  </span>
                )}
              </OptionButton>
            );
            return (
              <Fragment key={option.id}>
                {heading && (
                  <div role="presentation" className="px-3 pt-2 pb-1 text-xs font-semibold tracking-wide text-[var(--text-muted)] uppercase">
                    {option.group}
                  </div>
                )}
                {option.action ? (
                  <div role="presentation" className={`flex w-full items-center hover:bg-[var(--surface-2)] ${active ? 'bg-[var(--surface-2)]' : ''}`}>
                    {button}
                    {/* The row's mouse-only control: not announced, not tabbable, and a press on it neither picks nor moves focus. */}
                    <span
                      aria-hidden="true"
                      className="flex-none pr-2"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => event.stopPropagation()}
                    >
                      {option.action}
                    </span>
                  </div>
                ) : (
                  button
                )}
              </Fragment>
            );
          })}
        </div>
      ) : (
        empty && <div className="p-3 text-sm text-[var(--text-muted)]">{empty}</div>
      )}
      {footer && <div className="border-t border-[var(--border)]">{footer}</div>}
    </div>
  );
}

/**
 * A row's button. A component of its own so that each row knows when it appeared, which is what the echo guard asks. Only the second click of a double
 * click is asked about: a single click on a row drawn a moment ago is the narrator's own, whatever left the page just before it (the jump menu's rows
 * arrive as they are typed for, long after nothing the pointer did).
 */
function OptionButton({ replacesPressed, onClick, ...props }: Omit<ComponentPropsWithoutRef<'button'>, 'type'> & { replacesPressed?: boolean }) {
  const echo = useEchoGuard(replacesPressed);
  return <button {...props} type="button" onClick={(event) => !(isSecondClick(event) && echo(event)) && onClick?.(event)} />;
}
