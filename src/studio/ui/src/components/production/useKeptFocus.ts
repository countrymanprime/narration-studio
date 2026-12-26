import { useEffect, useRef, type FocusEvent } from 'react';

/**
 * Keeps focus inside a card while its data changes under it: when the part that had focus leaves (a list's button goes as its chapters do), focus moves to
 * the card's `data-focus-fallback` control, else its first button, else the card's own wrapper, never to the page body. Spread the result on that wrapper.
 */
export function useKeptFocus() {
  const ref = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  useEffect(() => {
    if (held.current && (document.activeElement === document.body || document.activeElement === null))
      (ref.current?.querySelector<HTMLElement>('[data-focus-fallback]') ?? ref.current?.querySelector<HTMLElement>('button') ?? ref.current)?.focus({
        preventScroll: true,
      });
  });
  return {
    ref,
    tabIndex: -1,
    onFocus: () => {
      held.current = true;
    },
    onBlur: (event: FocusEvent) => {
      if (event.relatedTarget) held.current = false;
    },
  };
}
