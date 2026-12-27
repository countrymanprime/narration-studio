import { useEffect } from 'react';
import { askFocus } from './focusIsLost';

/**
 * A mouse press that starts on one of these controls and is dragged off it does nothing, yet leaves the keyboard on the control, where Space would
 * press it (#4867). The keyboard goes back to where it was before the press. `selector` names the controls.
 */
export function useGiveBackUnclickedPress(selector: string): void {
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const control = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      if (!control || event.button !== 0) return;
      const before = document.activeElement;
      let clicked = false;
      const click = () => (clicked = true);
      const end = () => {
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        // After the click, which follows the release in the same task.
        window.setTimeout(() => {
          control.removeEventListener('click', click);
          if (clicked || document.activeElement !== control) return;
          if (before instanceof HTMLElement && before.isConnected && before !== document.body) {
            const ask = askFocus();
            ask.give(() => before);
            ask.cancel();
          } else control.blur();
        });
      };
      control.addEventListener('click', click);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, [selector]);
}
