import { useEffect } from 'react';
import { isGuardedTarget, isInertLeavingMenuTarget, keyLayerOpen, modalLayerOpen, softLayerOpen, takesTypedText } from './targets';

/** The keys that start or stop a take (`reading.toggle`): Space, Enter and the numpad's Enter. */
const TAKE_KEYS = new Set(['Space', 'Enter', 'NumpadEnter']);

/** A button in a toast (Retry, Undo, Dismiss). */
const inToastButton = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[data-toast-region] button') !== null;

/**
 * A pedal's Space toggles the take, with these exceptions. Two places would otherwise keep Space from it:
 * - A focused button takes Space for itself (the router leaves it that key; closing a popover returns focus to the button that opened it):
 *   with a button focused, no popup open and that button not Record or Stop, Space is the take's, and the button is not pressed by it.
 * - A menu or popover left open (a right click, Text settings, Levels, a chapter list) keeps the keyboard from the page behind it, and its
 *   own controls take Space (a menu item, a select, a slider). The pedal wins there too: Space closes the popup, as Escape would, and
 *   toggles the take.
 * It keeps Space away from: a field that takes typed text, a dialog or alert dialog (a question to answer), and a radio (a Main button choice).
 * A button in a toast (Retry, Undo, Dismiss) keeps no take key at all: Space, Enter and the numpad's Enter start or stop the take there and press nothing
 * (owner rule, walkthrough of b32bfd567 on #4253: F6 to "Take saved", then Space to record the next take, pressed Undo and removed the take). A toast's
 * button is pressed with the pointer, and Undo with the Undo key (`Ctrl+Z`), which its toast shows. Over a dialog the toast's buttons keep their keys:
 * a take does not start behind a question.
 */
export function usePedalSpace(toggle: (closedAPopup: boolean) => unknown, takeRunning: () => boolean = () => false): void {
  useEffect(() => {
    let swallowUp = false;
    const plain = (event: KeyboardEvent) => event.code === 'Space' && !event.ctrlKey && !event.altKey && !event.metaKey;
    const mine = (event: KeyboardEvent) => {
      // A control of a popup that is already leaving keeps no Space: its field is going, and the pedal's Space is the take's (#3976). The router ignores a closing popup
      // too and runs the take for a target that is not a control, so the pedal takes only the Space the router would leave to the control, or the take would toggle twice.
      const leaving = event.target instanceof Element && event.target.closest('[data-ending-style]') !== null;
      if (!plain(event) || (takesTypedText(event.target) && !leaving) || modalLayerOpen()) return false;
      if (leaving) return isGuardedTarget(event.target);
      if (event.target instanceof Element && event.target.closest('[role="radio"], input[type="radio"]')) return false;
      if (softLayerOpen()) return true;
      const target = event.target;
      return target instanceof HTMLButtonElement && !/^(Record|Stop)$/.test(target.textContent?.trim() ?? '') && !keyLayerOpen();
    };
    const takeKey = (event: KeyboardEvent) => TAKE_KEYS.has(event.code) && !event.ctrlKey && !event.altKey && !event.metaKey;
    const down = (event: KeyboardEvent) => {
      // A footswitch Enter on an item of a menu that is leaving, or on that menu's own popup when no arrow moved focus onto a row (its items are off and press nothing, #4183), stops the take that runs: the router holds Enter for a control in a closing
      // popup, and Base UI swallows it on the disabled item, so nothing else would. With no take running it stays swallowed: it must not start one (a double Enter on a pick).
      // No modal check, unlike Space's leaving path (`mine`): this only ever stops a take, the safe side of a recording that is never left running, so a dialog that the pick opened does not hold it back.
      // Not with Shift held: Shift+Enter on the page is no take key either (the branch mirrors the page).
      if (takeKey(event) && event.code !== 'Space' && !event.shiftKey && isInertLeavingMenuTarget(event.target) && takeRunning()) {
        event.preventDefault();
        // How this meets the claim (#4181): this branch only runs while a take runs (`takeRunning`) and returns, so the Space path below does not see the key and nothing toggles twice. It is a stop,
        // and the Booth claims the page's focus only for a key that starts a take or a cold read (`keyStartsTake`), so `toggle(false)` stops the take and marks no popup. The closed-a-popup mark belongs
        // to the Space path below, which sends Escape to a popup that is still open.
        if (!event.repeat) void toggle(false);
        return;
      }
      // A take key on a toast's button is the take's, as on any other control of the Booth: the button is not pressed (see above). Not over a dialog, and not with
      // Shift held (Shift+Enter is no take key on the page either).
      if (takeKey(event) && !event.shiftKey && inToastButton(event.target) && !modalLayerOpen()) {
        event.preventDefault();
        event.stopPropagation();
        swallowUp = event.code === 'Space';
        if (!event.repeat) void toggle(false);
        return;
      }
      if (!mine(event)) return;
      event.preventDefault();
      swallowUp = true;
      if (event.repeat) return;
      // Capture phase, so a popup's own item or control never sees the press. Escape closes what Escape closes.
      const closedAPopup = softLayerOpen();
      if (closedAPopup) {
        const from = document.activeElement ?? document.body;
        from.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      }
      void toggle(closedAPopup);
    };
    const up = (event: KeyboardEvent) => {
      if (!swallowUp || event.code !== 'Space') return;
      swallowUp = false;
      event.preventDefault();
    };
    document.addEventListener('keydown', down, true);
    document.addEventListener('keyup', up, true);
    return () => {
      document.removeEventListener('keydown', down, true);
      document.removeEventListener('keyup', up, true);
    };
  }, [toggle, takeRunning]);
}
