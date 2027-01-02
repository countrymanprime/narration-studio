import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { openingId, type FileRow } from './rows';

/**
 * Which file of the table is selected, and how the keyboard moves it (the mock's Master page: the table opens on the first file
 * that fails, the arrow keys move between files, Enter selects). The caller owns the selection (it is the shared chapter);
 * until it has one this reports the opening file and asks for it once, so the chapter bar says so too. A selection that names
 * no row (a chapter with no file) is kept: nothing is selected then.
 *
 * `Table grid` has no roving tabindex of its own, so `bind` puts one row of the table it holds in the tab order: the selected one.
 */
export function useMasterSelection({
  rows,
  selected,
  onSelect,
  onOpening,
}: {
  rows: readonly FileRow[];
  selected: string | undefined;
  onSelect: (id: string) => void;
  /** The page's own opening pick, which is not the narrator's: a caller that keeps what the narrator chose passes this to take it without keeping it. */
  onOpening?: (id: string) => void;
}) {
  const opening = openingId(rows);
  const current = selected ?? opening;
  const container = useRef<HTMLElement | null>(null);
  const drawn = useRef(current);

  useEffect(() => {
    if (selected === undefined && opening !== undefined) (onOpening ?? onSelect)(opening);
  }, [selected, opening, onSelect, onOpening]);

  // With the rows, not after them: a Retry that brings them in gives the keyboard to the row that is in the tab order.
  useLayoutEffect(() => {
    const all = [...(container.current?.querySelectorAll<HTMLElement>('tr[data-row]') ?? [])];
    const stop = all.find((tr) => tr.getAttribute('aria-selected') === 'true') ?? all[0];
    for (const tr of all) tr.tabIndex = tr === stop ? 0 : -1;
    // A step from the keyboard moves the selection under a focused row: the keyboard goes with it.
    const moved = drawn.current !== current;
    drawn.current = current;
    if (moved && stop && all.includes(document.activeElement as HTMLElement)) stop.focus();
  });

  const bind = useCallback((node: HTMLElement | null) => {
    container.current = node;
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    // Alt with an arrow is the page's (Alt+Up and Alt+Down step the chapter, #4703).
    if (event.altKey) return;
    const drawnRows = [...(container.current?.querySelectorAll<HTMLElement>('tr[data-row]') ?? [])];
    // A step counts from the row that has the keyboard: with a selection that names no row, that is the first one, not "none" (#4984).
    const focused = drawnRows.indexOf((event.target as Element).closest<HTMLElement>('tr[data-row]')!);
    const index = focused >= 0 ? focused : rows.findIndex((row) => row.id === current);
    const last = rows.length - 1;
    const next =
      event.key === 'ArrowDown'
        ? Math.min(last, index + 1)
        : event.key === 'ArrowUp'
          ? Math.max(0, index - 1)
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : undefined;
    if (next === undefined || last < 0) return;
    event.preventDefault();
    const id = rows[next]!.id;
    onSelect(id);
    drawnRows[next]?.focus();
  };

  return { current, bind, onKeyDown };
}
