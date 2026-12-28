import { useCallback, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { focusIsLost } from '../../../hooks/focusIsLost';

/**
 * Keeps the chapter bar one element while the header round it is drawn anew, for a chapter's read landing and for another chapter (#4712): an open chapter
 * list stays open, on its line. `bar` is drawn once, into an element of its own; each header draws `slot`, which takes that element in.
 */
export function useKeptBar(bar: ReactNode): { kept: ReactNode; slot: ReactNode } {
  const [host] = useState(() => Object.assign(document.createElement('div'), { className: 'contents' }));
  const held = useRef<HTMLElement | null>(null);
  const place = useCallback(
    (slot: HTMLDivElement | null) => {
      if (!slot) return;
      slot.appendChild(host);
      // Moving an element takes the keyboard off what it holds: the control that had it gets it back.
      if (focusIsLost()) held.current?.focus({ preventScroll: true });
      held.current = null;
      return () => {
        const on = document.activeElement;
        held.current = on instanceof HTMLElement && host.contains(on) ? on : null;
      };
    },
    [host],
  );
  return { kept: bar && createPortal(bar, host), slot: bar && <div ref={place} className="contents" /> };
}
