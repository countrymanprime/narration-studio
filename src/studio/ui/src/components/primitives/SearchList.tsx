import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Listbox, listboxOptionId, type ListboxOption } from './Listbox';
import { KeyHint } from './KeyHint';
import { SearchField } from './SearchField';
import { clamp } from '../../clamp';

/** The list takes the room the popup has left under the search box (the root is as tall as the popup's inside), up to 40vh or 18rem, and is never under one row (2.25rem): a window too small for that scrolls the popup. */
const LIST_CAP = 'max-h-[min(40vh,18rem)] min-h-[2.75rem] flex-1 overflow-auto';

/**
 * A search box that drives a list of choices, the body of a picker popover (the Booth's speaker picker and voice list): focus
 * stays in the box, the arrow keys move the highlighted row, Enter picks it and a press on a row picks that one. The caller
 * filters `options` by `query`; a new query highlights the first row again. `onKey` sees each key first, with the highlighted
 * option, and returns true for a key it handled itself (the speaker picker's Control Enter, which plays a sample).
 */
export function SearchList({
  id,
  label,
  searchLabel,
  query,
  onQueryChange,
  options,
  onPick,
  selectedId,
  empty,
  onKey,
  pickKeys,
  listClassName = LIST_CAP,
}: {
  /** The listbox's DOM id, unique on the page. */
  id: string;
  /** The listbox's name. */
  label: string;
  /** The search box's name and placeholder. */
  searchLabel: string;
  query: string;
  onQueryChange: (query: string) => void;
  options: readonly ListboxOption[];
  onPick: (id: string) => void;
  selectedId?: string;
  /** Shown instead of the list when no option matches. */
  empty?: string;
  onKey?: (event: KeyboardEvent<HTMLInputElement>, active: ListboxOption | undefined) => boolean;
  /** The keys that pick the highlighted row, drawn in the header row beside the box with what they do: where Enter is taken (the Booth's take key) they are Shift and Enter, and the line says Enter starts a take there. */
  pickKeys?: string[];
  /** Classes of the box around the list alone: by default it scrolls inside the room the popup has, so the search box stays in view however long the list is. */
  listClassName?: string;
}) {
  const [active, setActive] = useState(0);
  // One pick per open: a pick closes the picker, but it is on screen a moment longer, and a second Enter in that moment would pick the row the
  // cleared search leaves highlighted. A new key press that moves the highlight, or a new query, allows a pick again.
  const picked = useRef(false);
  const pick = (optionId: string) => {
    if (picked.current) return;
    picked.current = true;
    onPick(optionId);
  };
  // The popup is measured against the window after it opens, and in a window so short that the list shows less than a heading and a row it ends up with the first
  // row cut: whenever the list's box changes size, the highlighted row is brought into view again, so a whole row is always on screen.
  const listBox = useRef<HTMLDivElement>(null);
  const highlighted = useRef<string | undefined>(undefined);
  useEffect(() => {
    const box = listBox.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const keepInView = () => {
      const row = highlighted.current ? document.getElementById(listboxOptionId(id, highlighted.current)) : null;
      row?.scrollIntoView?.({ block: 'nearest' });
    };
    const observer = new ResizeObserver(keepInView);
    observer.observe(box);
    keepInView();
    return () => observer.disconnect();
  }, [id]);
  // A caller that clears the search itself (a pick does) leaves the first row highlighted, not the row the filtered list had.
  useEffect(() => setActive(0), [query]);
  const activeIndex = clamp(active, 0, options.length - 1);
  const activeOption = options[activeIndex];
  highlighted.current = activeOption?.id;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (onKey?.(event, activeOption)) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      picked.current = false;
      setActive(clamp(activeIndex + (event.key === 'ArrowDown' ? 1 : -1), 0, options.length - 1));
    } else if (event.key === 'Enter' && activeOption && !activeOption.disabled) {
      event.preventDefault();
      // The pick closes the picker and focus goes back to its trigger: a page command that presses the focused control (Shift+Enter in the Booth) must not also see this key, or it presses the trigger and opens the picker again.
      event.stopPropagation();
      // A held Enter repeats into the box the picker hands the focus back to: only a fresh press picks.
      if (!event.repeat) pick(activeOption.id);
    }
  };

  return (
    <div className="flex max-h-[calc(var(--available-height,100vh)-2rem-2px)] flex-col gap-2 text-base">
      {/* The header row: the box and, where Enter is not the pick, the key that is. One line, outside the scroll box, so it is on screen at any height; it truncates, the keys first. */}
      <div className="flex items-center gap-2">
        <div className="min-w-[7rem] flex-[2_1_8rem]">
          <SearchField
            label={searchLabel}
            placeholder={searchLabel}
            value={query}
            onChange={(value) => {
              onQueryChange(value);
              picked.current = false;
              setActive(0);
            }}
            autoFocus
            onKeyDown={onKeyDown}
            combobox={{
              role: 'combobox',
              // With no match the list is not drawn (its empty sentence is), so the box names no list and says it is collapsed.
              'aria-controls': options.length > 0 ? id : undefined,
              'aria-expanded': options.length > 0,
              'aria-activedescendant': activeOption ? listboxOptionId(id, activeOption.id) : undefined,
              // The key that picks, when it is not Enter, is said where the narrator is: on the box (the hint is drawn beside it).
              'aria-describedby': pickKeys ? `${id}-pick-hint` : undefined,
            }}
          />
        </div>
        {pickKeys ? (
          <div className="min-w-0 shrink overflow-hidden whitespace-nowrap">
            <KeyHint
              id={`${id}-pick-hint`}
              keys={pickKeys}
              action={pickKeys.includes('Shift') ? 'Picks the highlighted one; Enter starts a take (Space types here)' : 'Picks the highlighted one'}
              className="flex-nowrap!"
            />
          </div>
        ) : null}
      </div>
      <div ref={listBox} className={listClassName} data-search-list-list tabIndex={-1}>
        <Listbox id={id} label={label} options={options} activeIndex={activeIndex} selectedId={selectedId} flush onPick={pick} empty={empty} />
      </div>
    </div>
  );
}
