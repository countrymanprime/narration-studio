import { useCallback, useEffect } from 'react';
import type { ClaimEvent, CommandClaim, CommandClaims } from './router';
import { closableLayerOpen, questionLayerOpen, takesTypedText } from './targets';

/**
 * The Booth's take keys (`reading.toggle`: Space, Enter, the numpad's Enter, and a pedal's Space; `booth.mode.switch`: Ctrl+Alt+Space) always start or stop a take, whatever has focus or is open
 * (the owner's rule, #4175). The router asks `takeKeyClaim` for each such gesture in the document's capture phase, before the control that has focus has acted on it, so a trigger does not open,
 * a list does not pick a row and a button does not press on the key that was meant for the take. Shift+Enter or Shift+Space is not the bound gesture: it presses the focused control.
 *
 * What keeps the key, the only exceptions:
 * - A question the narrator has to answer (an alert dialog, a dialog that is not a popover or the slide-over): it is answered with Enter, and with Space on its buttons.
 * - Space, or any gesture that would type, in a field that takes typed text (the Voices search): typing works. Enter and the numpad's Enter are never typed, so they are the take's there too. A field in
 *   a popup that is already leaving keeps nothing: it is going.
 * What is only swallowed: a take key within a moment of a press on a toast's button, which is the same tap landing where focus went and starts nothing (#4094); a take that runs is always stopped.
 * There is no other exception. A Booth that cannot record (a gate, a start under way, a take REAPER started) still takes the key, and the page says why instead of the focused control acting.
 */

/** How long after a press on a toast's button the next take key is taken as the same tap (#4094). */
const AFTER_TOAST_PRESS_MS = 600;

const CLOSING = '[data-ending-style]';

// When a press last landed on a toast's button (a click: the pointer, Shift+Enter or Shift+Space), as `Event.timeStamp`. A take key does not press a toast's button any more, so a click is how one gets pressed.
let lastToastPress = -Infinity;
let watchers = 0;
let stopWatching: (() => void) | null = null;

/** Notes each press on a toast's button, at the document's capture phase, for as long as a take key is mounted. Returns what ends the watch (the last one to end it removes the listener and forgets the press). */
export function watchToastPresses(): () => void {
  if (typeof document === 'undefined') return () => {};
  if (watchers++ === 0) {
    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-toast-region] button')) lastToastPress = event.timeStamp;
    };
    document.addEventListener('click', onClick, true);
    stopWatching = () => document.removeEventListener('click', onClick, true);
  }
  let ended = false;
  return () => {
    if (ended) return;
    ended = true;
    if (--watchers > 0) return;
    stopWatching?.();
    stopWatching = null;
    lastToastPress = -Infinity;
  };
}

/** The answer for one take gesture. `running`: a take, a start the host has, or a cold read: it is always stopped, from anywhere. */
export function takeKeyClaim(event: ClaimEvent, running: () => boolean): CommandClaim {
  if (questionLayerOpen()) return null;
  // Enter and the numpad's Enter are the take even in a box that takes a newline (owner rule, #4175); the Booth has no multi-line box, so no note is lost. Anything else would type.
  const typed = event.code !== 'Enter' && event.code !== 'NumpadEnter';
  const leaving = event.target instanceof Element && event.target.closest(CLOSING) !== null;
  if (typed && takesTypedText(event.target) && !leaving) return null;
  // The same tap as a press on a toast's button just now: the key goes to no control and starts nothing. A stop that never happens leaves the microphone recording, so a running take is never held back.
  // Only a keyboard press has a time to compare: a MIDI or HID pedal has none, and is never taken for the tap that pressed a toast's button.
  if (!running() && event.timeStamp !== undefined && event.timeStamp - lastToastPress < AFTER_TOAST_PRESS_MS) return 'swallow';
  return 'take';
}

const sendEscape = (): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
};

/**
 * Closes the popup the take key found open (a menu, a popover, the engine panel) the way Escape does. The take acts at once; the popup is going. An Escape closes one layer: a note that a
 * focused icon opened (a tooltip is a popover too) or a menu opened from a row of the engine panel takes the first one, so a layer that is still open a frame later gets another, a few times at most.
 */
function closeTopLayer(closing: () => void): void {
  if (!closableLayerOpen()) return;
  closing();
  sendEscape();
  let rounds = 3;
  const again = (): void => {
    if (--rounds < 0 || questionLayerOpen() || !closableLayerOpen()) return;
    sendEscape();
    requestAnimationFrame(() => requestAnimationFrame(again));
  };
  requestAnimationFrame(() => requestAnimationFrame(again));
}

/** What a take key runs, and what the router asks before it (`useCommand(id, run, true, claims)`): `act` starts or stops the take, after the open popup has closed; `closing` runs first when one is open (the Booth hands the page its focus: `claimFocusForPage(true)`). */
export function useTakeKey(act: () => unknown, running: () => boolean, closing: () => void = () => {}): { run: () => void; claims: CommandClaims } {
  useEffect(() => watchToastPresses(), []);
  const run = useCallback(() => {
    // A question keeps the take keys, also for a gesture the router lets through a popup without the claim (Ctrl+Alt+Space is not held back by an open layer) and for a pedal that is not the keyboard.
    if (questionLayerOpen()) return;
    closeTopLayer(closing);
    void act();
  }, [act, closing]);
  const claims = useCallback<CommandClaims>((event) => takeKeyClaim(event, running), [running]);
  return { run, claims };
}
