import { useCallback, useEffect, useRef } from 'react';
import { logUi } from '../api/uiLog';
import type { ClaimEvent, CommandClaim, CommandClaims } from './router';
import { closableLayerOpen, questionLayerOpen, takesTypedText } from './targets';

/**
 * The Booth's take keys (`reading.toggle`: Space, Enter, the numpad's Enter, and a pedal's Space; `booth.mode.switch`: Ctrl+Alt+Space) always start or stop a take, whatever has focus or is open
 * (the owner's rule, #4175). The router asks `takeKeyClaim` for each such gesture in the document's capture phase, before the control that has focus has acted on it, so a trigger does not open,
 * a list does not pick a row and a button does not press on the key that was meant for the take. Shift+Enter or Shift+Space is not the bound gesture: it presses the focused control.
 *
 * What keeps the key, the only exceptions:
 * - A question the narrator has to answer (an alert dialog, a dialog that is not a popover or the slide-over): it is answered with Enter, and with Space on its buttons.
 * - Space, or any key that would insert text (a letter a take key was rebound to), in a field that takes typed text (the speaker and voice search): typing works. Enter, the numpad's Enter and a key that types
 *   nothing (F8, PageDown: a footswitch's key) are the take's there too. A field in a popup that is already leaving keeps nothing: it is going.
 * A toast's button is no exception: the take key does not press it, so a take key right after a press on one is a take key like any other.
 * There is no other exception. A Booth that cannot record (a gate, a start under way, a take REAPER started) still takes the key, and the page says why instead of the focused control acting.
 */

const CLOSING = '[data-ending-style]';

/** The answer for one take gesture: `take`, or `null` where a question or a text field keeps the key. */
export function takeKeyClaim(event: ClaimEvent): CommandClaim {
  if (questionLayerOpen()) return null;
  // Enter and the numpad's Enter are the take even in a box that takes a newline (owner rule, #4175); the Booth has no multi-line box, so no note is lost. A key that inserts nothing (F8) is the take's too.
  const typed = event.types === true && event.code !== 'Enter' && event.code !== 'NumpadEnter';
  const leaving = event.target instanceof Element && event.target.closest(CLOSING) !== null;
  if (typed && takesTypedText(event.target) && !leaving) return null;
  return 'take';
}

const sendEscape = (): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
};

/**
 * Closes the popup the take key found open (a menu, a popover, the engine panel) the way Escape does. The take acts at once; the popup is going. An Escape closes one layer: a note that a
 * focused icon opened (a tooltip is a popover too) or a menu opened from a row of the engine panel takes the first one, so a layer that is still open a frame later gets another, a few times at most.
 */
function closeTopLayer(closing: () => void | (() => void)): () => void {
  if (!closableLayerOpen()) return () => {};
  const undo = closing();
  sendEscape();
  let rounds = 3;
  let frame = 0;
  const again = (): void => {
    frame = 0;
    if (--rounds < 0 || questionLayerOpen() || !closableLayerOpen()) {
      // A layer that is still open when the retries end, or a question that opened meanwhile, did not close: it keeps its own hand-back.
      if (typeof undo === 'function' && closableLayerOpen()) undo();
      return;
    }
    sendEscape();
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(again)));
  };
  frame = requestAnimationFrame(() => (frame = requestAnimationFrame(again)));
  return () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };
}

/** A take key that answered "Stop recording?" (it stopped the take) is followed by no other take key for this long: a pedal that bounces or a double press would otherwise start a new take at once (#3349's hold, for the key that is now the answer). */
const ANSWER_BOUNCE_MS = 400;
let answeredAt = -Infinity;

/** What a take key runs, and what the router asks before it (`useCommand(id, run, true, claims)`): `act` starts or stops the take, after the open popup has closed; `closing` runs first when one is open (the Booth hands the page its focus: `claimFocusForPage(true)`). */
export function useTakeKey(act: () => unknown, closing: () => void | (() => void) = () => {}): { run: () => void; claims: CommandClaims } {
  const cancelRetry = useRef<() => void>(() => {});
  // The follow-up Escapes of a close that is still under way do not outlive the Booth.
  useEffect(
    () => () => {
      cancelRetry.current();
      // The hold-off belongs to the Booth that answered: a Booth opened next starts with none.
      answeredAt = -Infinity;
    },
    [],
  );
  const run = useCallback(() => {
    // A question keeps the take keys, also for a gesture the router lets through a popup without the claim (Ctrl+Alt+Space is not held back by an open layer) and for a pedal that is not the keyboard.
    if (questionLayerOpen()) return;
    if (Date.now() - answeredAt < ANSWER_BOUNCE_MS) return;
    if (document.querySelector('[data-take-key="act"]')) answeredAt = Date.now();
    cancelRetry.current();
    cancelRetry.current = closeTopLayer(closing);
    // The take acts at once, and a failure of it is noted in the run log, not left as an unhandled rejection (the press already answers the narrator in its own way).
    const failed = (error: unknown) => logUi('ui.take.fail', `A take key's action failed: ${error instanceof Error ? error.name : 'unknown'}.`);
    try {
      void Promise.resolve(act()).catch(failed);
    } catch (error) {
      failed(error);
    }
  }, [act, closing]);
  const claims = useCallback<CommandClaims>((event) => takeKeyClaim(event), []);
  return { run, claims };
}
