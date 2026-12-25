import { useEffect, useRef } from 'react';

/**
 * A row whose action takes the pressed button away (Download becomes Cancel, then Check the files or Remove): focus goes to the button that
 * replaced it, not to the page body (#4468). Put `ref` on what holds the row's buttons and pass each press through `act`. `state` is what the row
 * draws from; while `working`, the press is remembered for the next change.
 */
export function useRowActionFocus<T extends HTMLElement = HTMLSpanElement>(state: string, working: boolean) {
  const ref = useRef<T>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    const lost = !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected;
    if (lost) ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    if (!working) pressed.current = false;
  }, [state, working]);
  const act = (action: () => void) => () => {
    pressed.current = true;
    action();
  };
  return { ref, act };
}
