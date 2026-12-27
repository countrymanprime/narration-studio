import { useEffect } from 'react';
import { askFocus } from './focusIsLost';

/** What a press is meant to click: not a slider, a text field, a list's option or anything meant to be dragged. */
const CLICKED =
  'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="checkbox"], [role="radio"], input[type="checkbox"], input[type="radio"]';
/** Of those, what keeps the keyboard anyway: a drop-down's trigger, a button that acts while it is held (`data-acts-on-press`), a thing being dragged. */
const KEEPS = '[role="slider"], [role="combobox"], [data-acts-on-press], [draggable="true"]';

/**
 * A mouse press that starts on a control and is dragged off it does nothing, yet leaves the keyboard on the control, where the next key presses it
 * (#4867, #4891). The keyboard goes back to where it was before the press, or to the page where nothing had it. Once for the whole app.
 */
export function useGiveBackUnclickedPress(): void {
  useEffect(() => {
    const down = (event: PointerEvent) => {
      const control = event.target instanceof Element ? event.target.closest<HTMLElement>(CLICKED) : null;
      if (!control || event.button !== 0 || control.matches(KEEPS)) return;
      const before = document.activeElement;
      const open = control.getAttribute('aria-expanded') === 'true';
      // Whether the narrator has done something else meanwhile, which leaves the keyboard where it is.
      let moved = false;
      const elsewhere = () => (moved = true);
      const click = () => (moved = true);
      const end = () => {
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        // After the click, which follows the release in the same task.
        window.setTimeout(() => {
          control.removeEventListener('click', click);
          document.removeEventListener('keydown', elsewhere, true);
          // A menu that opened as the button was pressed has done its job.
          const opened = !open && control.getAttribute('aria-expanded') === 'true';
          if (moved || opened || document.activeElement !== control) return;
          if (before instanceof HTMLElement && before.isConnected && before !== document.body) {
            const ask = askFocus();
            ask.give(() => before);
            ask.cancel();
          }
          // What had it is gone, or takes it no longer: the page has it, not the button.
          if (document.activeElement === control) control.blur();
        });
      };
      control.addEventListener('click', click);
      document.addEventListener('keydown', elsewhere, true);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
}
