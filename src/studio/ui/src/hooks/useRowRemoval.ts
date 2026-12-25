import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { ECHO_WINDOW_MS, pressIsClickThrough } from '../components/primitives/echoGuard';

/**
 * The one rule for a remove button on each row of a list (#4466): the rows move up, so the second click of a double click lands on the next
 * row's button and must remove nothing, while a separate click always removes (the system's click count tells the two apart, not a clock).
 * A second key press within `ECHO_WINDOW_MS` of a removal removes nothing either (a held key is `IconButton`'s). When the pressed button
 * goes, focus moves to the same button on the row that took its place, else the row above, else the list's Add.
 *
 * Put `ref` on an element that holds the rows and the Add button, `data-row-remove` on each row's remove button (its confirm too),
 * `data-row-add` on Add, and pass the press through `remove`. Leave `ref` off where the page places focus itself after a removal.
 * Nothing is drawn differently while a press is ignored.
 */
export function useRowRemoval<T extends HTMLElement = HTMLDivElement>(list?: RefObject<T | null>) {
  const own = useRef<T>(null);
  const ref = list ?? own;
  const removedAt = useRef(0);
  const pressed = useRef<{ button: Element; index: number } | null>(null);

  // Looked at after every draw: a removal the host does is drawn when it answers.
  useLayoutEffect(() => {
    const press = pressed.current;
    const list = ref.current;
    if (!press || press.button.isConnected) return;
    pressed.current = null;
    // The narrator has gone elsewhere since (a dialog holding the list is not elsewhere).
    const active = document.activeElement;
    if (!list || (active && !active.contains(list))) return;
    const rows = list.querySelectorAll<HTMLElement>('[data-row-remove]');
    (rows[press.index] ?? rows[press.index - 1] ?? list.querySelector<HTMLElement>('[data-row-add]'))?.focus();
  });

  const remove = useCallback(
    (event: { detail: number; currentTarget: Element }, act: () => void) => {
      if (pressIsClickThrough() || (event.detail === 0 && Date.now() - removedAt.current < ECHO_WINDOW_MS)) return;
      const rows = [...(ref.current?.querySelectorAll('[data-row-remove]') ?? [])];
      pressed.current = { button: event.currentTarget, index: rows.indexOf(event.currentTarget) };
      removedAt.current = Date.now();
      act();
    },
    [ref],
  );

  return { ref, remove };
}
