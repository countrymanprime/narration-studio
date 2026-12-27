import { useEffect } from 'react';
import { lastInputWasKeyboard } from '../components/primitives/inputModality';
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
      // It has the keyboard already, so there is nothing to give back.
      if (before === control) return;
      const open = control.getAttribute('aria-expanded') === 'true';
      let clicked = false;
      // Heard at the window, ahead of anything that stops a click on its way (a second press of a double click, ignored).
      const click = (heard: Event) => (clicked ||= heard.target instanceof Node && control.contains(heard.target));
      const end = () => {
        document.removeEventListener('pointerup', end, true);
        document.removeEventListener('pointercancel', end, true);
        // After the click, which follows the release in the same task.
        window.setTimeout(() => {
          window.removeEventListener('click', click, true);
          // A menu that opened as the button was pressed has done its job.
          const opened = !open && control.getAttribute('aria-expanded') === 'true';
          // A key pressed during the hold leaves the keyboard where it is: the narrator has gone on.
          if (clicked || opened || lastInputWasKeyboard() || document.activeElement !== control) return;
          if (before instanceof HTMLElement && before.isConnected && before !== document.body) {
            const ask = askFocus();
            ask.give(() => before);
            ask.cancel();
          }
          // What had it is gone, or takes it no longer: the page has it, not the button.
          if (document.activeElement === control) control.blur();
        });
      };
      window.addEventListener('click', click, true);
      document.addEventListener('pointerup', end, true);
      document.addEventListener('pointercancel', end, true);
    };
    document.addEventListener('pointerdown', down, true);
    return () => document.removeEventListener('pointerdown', down, true);
  }, []);
}
