import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { ECHO_WINDOW_MS, handFocusAfterPress, pressIsClickThrough } from '../components/primitives/echoGuard';

/**
 * The one rule for a remove button on each row of a list (#4466): the rows move up, so the second click of a double click lands on the next
 * row's button and must remove nothing, while a separate click always removes (the system's click count tells the two apart, not a clock).
 * A second key press within `ECHO_WINDOW_MS` of a removal removes nothing either (a held key is `IconButton`'s). When the pressed button
 * goes, focus moves to the same button on the row that took its place, else the row above, else the list's Add.
 *
 * Put `ref` on an element that holds the rows and the Add button, `data-row-remove` on each row's remove button (its confirm too),
 * `data-row-add` on Add (or a wrapper of it), and pass the press through `remove`. Leave `ref` off where the page places focus itself after a removal.
 * A removal pressed with the mouse can end somewhere else (`byMouse`): where Space plays, a button must not be left holding the keyboard (#4961).
 * Nothing is drawn differently while a press is ignored. A list inside a row of another list names its own `group`, marked
 * `data-row-remove={group}`, so focus never crosses from one to the other.
 */
export function useRowRemoval<T extends HTMLElement = HTMLDivElement>(
  list?: RefObject<T | null>,
  group = 'true',
  /** How the target takes focus: a page whose letters save a decision passes `focusHoldingKeys`. */
  take: (target: HTMLElement) => void = (target) => target.focus(),
  /** Where focus goes when the last row went and the list has no Add: asked with the list. */
  fallback?: (list: HTMLElement) => HTMLElement | null,
  /** Where focus goes after a mouse press instead, given the button that took the pressed one's place (the row above's for the last row): `null` leaves it on the page. */
  byMouse?: (next: HTMLElement | undefined) => HTMLElement | null,
) {
  // JSX writes a bare `data-row-remove` as "true".
  const buttons = `[data-row-remove="${group}"]`;
  const own = useRef<T>(null);
  const ref = list ?? own;
  const removedAt = useRef(0);
  const pressed = useRef<{ button: Element; index: number; mouse: boolean } | null>(null);

  // Looked at after every draw: a removal the host does is drawn when it answers.
  useLayoutEffect(() => {
    const press = pressed.current;
    const list = ref.current;
    if (!press || press.button.isConnected) return;
    // The narrator has gone elsewhere since (a dialog holding the list is not elsewhere).
    const active = document.activeElement;
    if (!list || (active && !active.contains(list))) {
      pressed.current = null;
      return;
    }
    const rows = list.querySelectorAll<HTMLElement>(buttons);
    if (press.mouse && byMouse) {
      pressed.current = null;
      byMouse(rows[press.index] ?? rows[press.index - 1])?.focus();
      return;
    }
    // Add may be marked on a wrapper, where the control itself takes no attribute of ours.
    const add = list.querySelector<HTMLElement>('[data-row-add]');
    const inList =
      rows[press.index] ??
      rows[press.index - 1] ??
      (add?.matches('button, input, textarea') ? add : add?.querySelector<HTMLElement>('button, input, textarea'));
    const target = inList ?? fallback?.(list);
    // A row's button that is off while the removal is saved cannot take focus yet: keep the press for the draw that switches it on.
    if (target?.matches(':disabled')) return;
    pressed.current = null;
    // A control outside the rows is one the narrator was not pressing: it does not take the second press of the same key.
    if (target && !inList) handFocusAfterPress(target);
    else if (target) take(target);
  });

  const remove = useCallback(
    (event: { detail: number; currentTarget: Element }, act: () => void) => {
      // A second click while the removal is still not drawn would send it again.
      if (pressIsClickThrough() || (event.detail > 1 && pressed.current?.button === event.currentTarget)) return;
      if (event.detail === 0 && Date.now() - removedAt.current < ECHO_WINDOW_MS) return;
      const rows = [...(ref.current?.querySelectorAll(buttons) ?? [])];
      pressed.current = { button: event.currentTarget, index: rows.indexOf(event.currentTarget), mouse: event.detail > 0 };
      removedAt.current = Date.now();
      act();
    },
    [ref, buttons],
  );

  /** Drops a press still waiting for its row to go, for a row with a second way out: a removal that failed must not move focus later. */
  const forget = useCallback(() => {
    pressed.current = null;
  }, []);

  return { ref, remove, forget };
}
