import { useCallback, useEffect, useRef } from 'react';
import { logUi } from '../api/uiLog';
import { pressAgeMs } from '../components/primitives/echoGuard';
import type { ClaimEvent, CommandClaim, CommandClaims } from './router';
import { onTab } from './onTab';
import { holdAgain, notePick, pickHeld, resetPickHold } from './pickHold';
import { STOP_GUARD_MS } from './stopGuard';
import {
  closableLayerOpen,
  insidePicker,
  insideQuestionLayer,
  OWNS_KEYS,
  pickerOpen,
  questionLayerOpen,
  softLayerOpen,
  softLayerShown,
  takesTypedText,
  topKeyLayer,
} from './targets';

/**
 * The Booth's take keys (`reading.toggle`: Space, Enter, the numpad's Enter, and a pedal's Space; `booth.mode.switch`: Ctrl+Alt+Space) start or stop a take, whatever has focus or is open
 * (the owner's rule, #4175), with one rule of its own for Enter (#4339). The router asks `takeKeyClaim` for each such gesture in the document's capture phase, before the control that has focus has
 * acted on it, so a trigger does not open and a button does not press on the key that was meant for the take. Shift+Enter or Shift+Space is not the bound gesture: it presses the focused control.
 *
 * What keeps the key, the only exceptions:
 * - A picker that is open (a menu, or a list: `targets.ts`) keeps Enter and the numpad's Enter: they choose the highlighted item and never start or stop a take (#4339). Space still is the take.
 * - A question the narrator has to answer (an alert dialog, a dialog that is not a popover or the slide-over): it is answered with Enter, and with Space on its buttons.
 * - Space, or any key that would insert text (a letter a take key was rebound to), in a field that takes typed text (the speaker and voice search): typing works. A key that types
 *   nothing (F8, PageDown: a footswitch's key) is the take's there too. A field in a popup that is already leaving keeps nothing: it is going.
 * A toast's button is no exception: the take key does not press it, so a take key right after a press on one is a take key like any other.
 * - Enter in a bookmark editor's box while the DAW's own take runs (`data-enter-saves`): it saves there, since the app cannot stop that take (#4796).
 * - Enter on a button of the slide-over (the engine panel) that the narrator clicked or tabbed to presses it (`reachedPanelButton`, #5145). Focus the panel placed itself does not count, and Space is still the take.
 * There is one more, inside "Stop recording?" only: a button the narrator moved to there does what it says (`focusedAnswerButton`). There is no other exception. A Booth that cannot record (a gate, a start under way, a take REAPER started) still takes the key, and the page says why instead of the focused control acting.
 */

const CLOSING = '[data-ending-style]';

/** The keys that press a focused button (the numpad's Enter too). Any other take key (a rebound F8 or letter, a dead key, a MIDI pedal) is never a button press. */
const BUTTON_KEYS = ['Enter', 'NumpadEnter', 'Space'];

/** After a take key chose Keep recording, no take key acts for this long (the same second as a stop's, #3633): a bounce or a double press must not stop the take it just kept. */
export const KEEP_HOLD_MS = STOP_GUARD_MS;
// When a take key last chose Keep recording, shared by the Booth's take-key commands (a bounce can be either key), and how many of them are mounted: the hold ends with the last.
let keptAt = -Infinity;
let mounted = 0;

const PANEL = '[data-slide-over]';

/** The buttons the narrator moved to themselves, by a press on one or by Tab: what tells them from one that only has the focus (a panel that opens, or gets it back). */
const reached = new WeakSet<Element>();

/** Notes those buttons while a take key is mounted. Returns what ends it. */
function watchReach(): () => void {
  let tabbing = false;
  const pressed = (event: Event): void => {
    tabbing = false;
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (button) reached.add(button);
  };
  const focused = (event: Event): void => {
    // A focus trap's guard only passes the Tab on to the other end of the panel.
    if (!(event.target instanceof Element) || event.target.hasAttribute('data-base-ui-focus-guard')) return;
    if (tabbing) reached.add(event.target);
    tabbing = false;
  };
  const stopTab = onTab(() => (tabbing = true));
  document.addEventListener('pointerdown', pressed, true);
  document.addEventListener('focusin', focused, true);
  return () => {
    stopTab();
    document.removeEventListener('pointerdown', pressed, true);
    document.removeEventListener('focusin', focused, true);
  };
}

/** Whether `target` is a button of a panel that is not leaving, which the narrator clicked or tabbed to. */
function reachedPanelButton(target: EventTarget | null): target is Element {
  const button = target instanceof Element ? target.closest('button') : null;
  return button !== null && reached.has(button) && button.closest(PANEL) !== null && button.closest(CLOSING) === null;
}

/** Whether the layer an Enter was left to is still there to take the next one. */
const stillLeftTo = (target: Element): boolean =>
  insidePicker(target) || insideQuestionLayer(target) || (target.closest(PANEL) !== null && target.closest(CLOSING) === null);

/** Arms the hold if the picker, the dialog or the panel this Enter was left to is gone once the press has been handled; one that stays open (nothing to choose, a refused form) arms nothing. */
function armPickHold(target: Element, at: number): void {
  // Armed at once, for a second press with no gap, and let go if this one stayed.
  notePick(at);
  setTimeout(() => {
    if (target.isConnected && stillLeftTo(target)) resetPickHold();
  }, 0);
}

/**
 * The one exception inside "Stop recording?" (owner's decision, #4175): Enter, the numpad's Enter or Space with focus on a button of that question the narrator moved to does what that button
 * says, so a focused Keep recording keeps recording and a focused Stop and leave stops and leaves. Focus opens on the question itself (no button), so the body and any place that is not a button
 * are the take's: it stops the take and the question closes. Any other take key (a rebound key, a bound chord, a dead key, a MIDI or HID pedal; a footswitch that sends Space or Enter is that key) always stops the take, with a button focused too. Returns the button to press, or null.
 */
function focusedAnswerButton(code: string): HTMLButtonElement | null {
  // A run that came with no claimed gesture (code '') is not a key press: it stops the take.
  if (!BUTTON_KEYS.includes(code)) return null;
  const focused = document.activeElement;
  const button = focused instanceof Element ? focused.closest('button') : null;
  if (!button || !button.closest('[data-take-key="act"]')) return null;
  return button;
}

/** When the press being handled was made (`performance.now`'s clock), however long the page took to reach it: now for a press with no DOM event (a pedal). */
const pressedNow = (): number => performance.now() - pressAgeMs();

/** The answer for one take gesture: `take`, or `null` where a question or a text field keeps the key. */
export function takeKeyClaim(event: ClaimEvent, takeRunning = false): CommandClaim {
  const enter = event.code === 'Enter' || event.code === 'NumpadEnter';
  const plainEnter = enter && !event.modified;
  const at = pressedNow();
  // The rest of a double press whose first Enter chose something (#4262): it reaches nothing, neither the take nor a dialog the choice just opened, and each press of a burst holds again.
  // "Stop recording?" is not held: the take key is its answer at once, a double Enter on a jump menu row included (owner's decision, #4175).
  if (plainEnter && pickHeld(at, takeRunning) && !pickerOpen() && !document.querySelector('[data-take-key="act"]:not([data-ending-style])')) {
    if (!event.repeat) holdAgain(at);
    return 'swallow';
  }
  // A question keeps the key, and it is modal in effect: a take key that would press a control outside it (Next chapter behind "REAPER is not connected") is taken and does nothing, so
  // the key never reaches what the question covers. Inside the question the key is the question's own.
  if (questionLayerOpen()) {
    if (event.target instanceof Element && !insideQuestionLayer(event.target)) return 'swallow';
    if (plainEnter && !event.repeat && event.target instanceof Element) armPickHold(event.target, at);
    return null;
  }
  // An open picker keeps Enter: it chooses, and with focus outside the picker the key does nothing, so it never presses the control behind (#4339).
  if (plainEnter && pickerOpen()) {
    if (!insidePicker(event.target)) return 'swallow';
    if (!event.repeat) armPickHold(event.target as Element, at);
    return null;
  }
  // The narrator's own button in the panel is pressed by Enter (#5145). A held Enter does not press it again and again, and the second Enter of a double press on Close starts no take.
  if (plainEnter && reachedPanelButton(event.target)) {
    if (event.repeat) return 'swallow';
    armPickHold(event.target, at);
    return null;
  }
  // With no picker open, Enter is the take even in a box that takes a newline (owner rule, #4175). The Booth's one such box, a bookmark's Note, saves what
  // was typed as its popup closes, and Shift+Enter makes the new line; the editor says both (#4708). A key that inserts nothing (F8) is the take's too.
  // A box marked `data-enter-saves` keeps Enter: a text editor open over a take the DAW itself started, which the app cannot stop (#4796).
  if (plainEnter && event.target instanceof Element && event.target.matches('input, textarea') && event.target.closest('[data-enter-saves]')) return null;
  const typed = event.types === true && !enter;
  const leaving = event.target instanceof Element && event.target.closest(CLOSING) !== null;
  if (typed && takesTypedText(event.target) && !leaving) return null;
  // A scrolling message's text (`data-owns-keys`, focused while it scrolls) keeps Space, the key that scrolls it (#4063): the keyboard must reach all of a long message, and Space there is not a button press.
  // Enter is still the take there; Space on a toast's buttons is the take too.
  if (event.code === 'Space' && event.target instanceof Element && event.target.closest(OWNS_KEYS) !== null) return null;
  return 'take';
}

/** The name of a claimed gesture for `focusedAnswerButton`: a modified gesture keeps that in its name, which no button key has. */
const gestureName = (event: ClaimEvent): string => (event.modified ? `Modified+${event.code}` : event.code);

const sendEscape = (): void => {
  (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
};

/**
 * Closes the popup the take key found open (a menu, a popover, the engine panel) the way Escape does. The take acts at once; the popup is going. An Escape closes one layer: a note that a
 * focused icon opened (a tooltip is a popover too) or a menu opened from a row of the engine panel takes the first one, so a layer that is still open a frame later gets another, a few times at most.
 */
function closeTopLayer(closing: () => void | (() => void), layerOpen: () => boolean = closableLayerOpen): () => void {
  if (!layerOpen()) return () => {};
  const undo = closing();
  sendEscape();
  let rounds = 3;
  let frame = 0;
  const again = (): void => {
    frame = 0;
    if (--rounds < 0 || questionLayerOpen() || !layerOpen()) {
      // A layer that is still open when the retries end, or a question that opened meanwhile, did not close: it keeps its own hand-back.
      if (typeof undo === 'function' && layerOpen()) undo();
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

/** How long `closeSoftLayers` waits for a closed popup to leave the page, and then for it to hand the focus back. */
const LAYERS_GONE_MS = 1000;
const HAND_BACK_MS = 50;

/**
 * Closes every open menu, popover and list as its own Escape would (a bookmark's editor saves), for a question nobody on the page asked for: the window's
 * close (#4769). Resolves once they are off the page and the focus is back where they were opened from, so the question opens with nothing over it.
 */
export async function closeSoftLayers(): Promise<void> {
  if (!softLayerShown()) return;
  closeTopLayer(() => {}, softLayerOpen);
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  for (let waited = 0; softLayerShown() && waited < LAYERS_GONE_MS; waited += HAND_BACK_MS) await pause(HAND_BACK_MS);
  await pause(HAND_BACK_MS);
}

/**
 * What Back and Forward do with a panel, dialog, menu or popover over the page (#4771): the top one closes as its own Escape would, and the page stays. A question
 * (an alert dialog) stays up, unless it holds a text box (the mastering approval's Macro): that one is a form, whose Escape asks for itself (#4826). So does a dialog that Escape does not close while it works. False when nothing is over the page, so the move goes on.
 */
export function closeLayerForBack(): boolean {
  const top = topKeyLayer();
  if (!top) return false;
  const question = top.closest('[role="alertdialog"]');
  if (!question || Array.from(question.querySelectorAll('input, textarea')).some(takesTypedText))
    closeTopLayer(
      () => {},
      () => topKeyLayer() === top,
    );
  return true;
}

/** What a take key runs, and what the router asks before it (`useCommand(id, run, true, claims)`): `act` starts or stops the take, after the open popup has closed; `closing` runs first when one is open (the Booth hands the page its focus: `claimFocusForPage(true)`). */
export function useTakeKey(
  act: (code: string) => unknown,
  closing: () => void | (() => void) = () => {},
  /** What the command does instead while "Stop recording?" is open: the mode switch has nothing to do mid-take, but the narrator's gesture in that question is a take key, so it stops the take. */
  inQuestion?: (code: string) => unknown,
  /** Called when the press is ignored because it came inside the second after Keep recording or Close answered the question: the page says so, so the press is not met with silence. */
  onHeld?: () => void,
  /** An Enter was ignored as the second press of a double one, after a pick (`pickHold.ts`): the page says so where that matters. */
  onPickHeld?: () => void,
  /** Whether a take or a cold read runs now, so that Enter would stop it: decides how the double-press hold counts (`pickHeld`). */
  takeRunning?: () => boolean,
): { run: () => void; claims: CommandClaims } {
  const cancelRetry = useRef<() => void>(() => {});
  // The follow-up Escapes of a close that is still under way do not outlive the Booth.
  // The gesture this command last claimed, read (and cleared) by the `run` the router makes for it at once: one per command, so another take-key command's claim is never read here.
  const claimed = useRef('');
  useEffect(() => {
    mounted += 1;
    const unwatch = watchReach();
    return () => {
      unwatch();
      cancelRetry.current();
      // The hold after Keep recording belongs to the Booth that kept the take: it ends with the last take-key command.
      mounted -= 1;
      if (mounted === 0) keptAt = -Infinity;
    };
  }, []);
  const run = useCallback(() => {
    // A question keeps the take keys, also for a gesture the router lets through a popup without the claim (Ctrl+Alt+Space is not held back by an open layer) and for a pedal that is not the keyboard.
    if (questionLayerOpen()) return;
    const code = claimed.current;
    claimed.current = '';
    if (Date.now() - keptAt < KEEP_HOLD_MS) {
      onHeld?.();
      return;
    }
    const answer = focusedAnswerButton(code);
    if (answer) {
      // The press inside the question's first moments answers nothing (the hold), as it did before.
      if (!answer.closest('[data-enter-held]')) {
        // Every answer that leaves the take running starts the hold: Keep recording and the question's Close (X) alike (the answers that stop it end the take, so there is nothing left to bounce).
        if (answer.hasAttribute('data-stay-button') || answer.hasAttribute('data-dialog-close')) keptAt = Date.now();
        answer.click();
      }
      return;
    }
    // "Stop recording?" still up with no take running (it ended, and is about to be asked again): the key has nothing to stop and starts nothing (#4770).
    if (takeRunning && !takeRunning() && document.querySelector('[data-take-key="act"]')) return;
    cancelRetry.current();
    cancelRetry.current = closeTopLayer(closing);
    // The take acts at once, and a failure of it is noted in the run log, not left as an unhandled rejection (the press already answers the narrator in its own way).
    const failed = (error: unknown) => logUi('ui.take.fail', `A take key's action failed: ${error instanceof Error ? error.name : 'unknown'}.`);
    try {
      void Promise.resolve((inQuestion && document.querySelector('[data-take-key="act"]') ? inQuestion : act)(code)).catch(failed);
    } catch (error) {
      failed(error);
    }
  }, [act, closing, inQuestion, onHeld, takeRunning]);
  const claims = useCallback<CommandClaims>(
    (event) => {
      const running = takeRunning?.() ?? false;
      const claim = takeKeyClaim(event, running);
      claimed.current = claim && !event.repeat ? gestureName(event) : '';
      const enter = (event.code === 'Enter' || event.code === 'NumpadEnter') && !event.modified && !event.repeat;
      if (claim === 'swallow' && enter && pickHeld(pressedNow(), running) && !pickerOpen() && !questionLayerOpen()) onPickHeld?.();
      return claim;
    },
    [onPickHeld, takeRunning],
  );
  return { run, claims };
}
