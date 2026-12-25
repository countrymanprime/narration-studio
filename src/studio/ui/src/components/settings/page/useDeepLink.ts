import { useEffect, useRef } from 'react';

/**
 * Scrolls to, focuses and lights up the row another page asked for, once it is on screen. `ready` says the row can exist (its category is shown
 * and its Advanced section open); `done` is called when it has been handled so the request is not repeated. The light fades after a moment;
 * with reduced motion it simply stays until the next navigation.
 */
export function useDeepLink(target: string | null, ready: boolean, done: () => void, setLit: (rowId: string | null) => void): void {
  // The fade outlives the effect that started it (below), so it is stopped only when the page is left.
  const stopFade = useRef<() => void>(undefined);
  useEffect(() => () => stopFade.current?.(), []);
  useEffect(() => {
    if (!target || !ready) return undefined;
    const element = document.querySelector<HTMLElement>(`[data-row="${CSS.escape(target)}"]`);
    if (!element) return undefined;
    // A row taller than the window (the Shortcuts list) is shown from its top: centred, its middle would be what the narrator lands on.
    const place = () => element.scrollIntoView?.({ block: element.getBoundingClientRect().height > window.innerHeight ? 'start' : 'center' });
    place();
    // The row's own control first, this project's when it has its own value (the one in use); a row with a custom body has none by that id,
    // so the first thing in its control column.
    const control =
      element.querySelector<HTMLElement>(`[id="set-${target}-p"]`) ??
      element.querySelector<HTMLElement>(`[id="set-${target}"]`) ??
      element.querySelector<HTMLElement>('input, select, button, [role="radio"], [tabindex]');
    control?.focus({ preventScroll: true });
    setLit(target);
    done();
    // Rows above it that are still being read (the Story Bible types, the marks) grow the pane after the scroll and push the row off its
    // place: keep it centred while the light shows. Not cleared on the next render: handling the request clears `target`, which re-runs this effect.
    const pane = element.closest('#settings-pane');
    const follow = typeof ResizeObserver === 'undefined' || !pane ? undefined : new ResizeObserver(place);
    if (pane) follow?.observe(pane);
    // A second row asked for while the first is still lit: the first fade would end the new light early, and would be left running.
    stopFade.current?.();
    const fade = window.setTimeout(() => {
      follow?.disconnect();
      setLit(null);
    }, 2200);
    stopFade.current = () => {
      window.clearTimeout(fade);
      follow?.disconnect();
    };
    return undefined;
  }, [target, ready, done, setLit]);
}
