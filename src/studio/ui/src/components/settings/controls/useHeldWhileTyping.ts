import { useCallback, useRef, type FocusEvent } from 'react';

/**
 * An answer the app read by itself (#5046) that would swap the controls under a name being typed waits until the keyboard leaves the row: put `box` and
 * `onBlur` on the row, and hand each answer to `show`.
 */
export function useHeldWhileTyping<T>(set: (next: T) => void) {
  const box = useRef<HTMLDivElement>(null);
  const waiting = useRef<{ next: T }>(undefined);
  const show = useCallback(
    (next: T) => {
      const focused = document.activeElement;
      const typing = focused instanceof HTMLInputElement && focused.type === 'text' && box.current?.contains(focused);
      waiting.current = typing ? { next } : undefined;
      if (!typing) set(next);
    },
    [set],
  );
  const onBlur = (event: FocusEvent) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (!waiting.current) return;
    // After the keyboard has arrived where it is going: swapping the row while it leaves would call it back. A newer answer that comes
    // meanwhile has been shown already, and leaves nothing here.
    setTimeout(() => {
      const held = waiting.current;
      waiting.current = undefined;
      if (held) set(held.next);
    });
  };
  return { box, show, onBlur };
}
