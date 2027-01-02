import { useCallback, useRef, type MouseEvent, type Ref } from 'react';

/** The OS double-click interval: a second press this soon after a click on something else is the echo of that click. */
export const ECHO_WINDOW_MS = 500;

/** `began`: when the first click of the sequence this one belongs to was made. */
type Click = { at: number; began: number; target: EventTarget | null; path: EventTarget[]; keyed: boolean };
/** Whether a click was on a control that has since left the page (the old button of a button that takes its place; the control that opened the Booth). */
const wentAway = (click: Click | undefined): click is Click => !!click && click.target instanceof Node && !click.target.isConnected;
let current: Click | undefined;
let previous: Click | undefined;

// What the guards below note of each press, in the capture phase, before any handler runs (one listener for all of them):
// - a click: `current` is its own click and `previous` the one before, for `useEchoGuard`;
// - a click or a key: `handling`, its own `timeStamp`. A busy page handles the second click of a double click seconds late, and a guard that counts from when the
//   handler runs would see it long after its window (#3633).
let handling:
  { tab: boolean; shift: boolean; stamp: number; seen: number; type: string; detail: number; held: boolean; finger: boolean; sequence?: Click } | undefined;
// Whether the last key down was a held key repeating: a button turns each repeat into a click of its own, which does not say so itself.
let keyRepeating = false;
// The last Enter or Space pressed, until a pointer's click: the key a dialog mounting now was raised with.
let lastKey: { key: string; at: number; target: EventTarget | null } | undefined;
// The press a scripted click is standing in for, while `clickForPress` makes it.
let carried: typeof handling;
// A Tab whose own move of focus may still come. The browser makes it in the same task as the keydown, however long a busy page takes to get there, and a
// timer cannot run in between: so it is the timer that ends it, not a measured time.
let tabMoving = false;
// The click that began the clicks now being counted as one (`detail` 1), and when the last of them was made: a triple click's third click has the second, on whatever the first opened, for its
// "click before", and the first is the control that left.
let sequence: Click | undefined;
if (typeof window !== 'undefined') {
  const note = (event: Event) => {
    const detail = event instanceof MouseEvent ? event.detail : 0;
    if (event instanceof KeyboardEvent) keyRepeating = event.repeat;
    else if (detail >= 1) keyRepeating = false;
    handling = {
      tab: event instanceof KeyboardEvent && event.key === 'Tab',
      shift: event instanceof KeyboardEvent && event.shiftKey,
      // A scripted click is as old as the press it stands in for, not as itself (#5188).
      stamp: carried?.stamp ?? event.timeStamp,
      seen: performance.now(),
      type: event.type,
      detail,
      held: keyRepeating,
      // A finger's or a pen's tap is a click the system does not count in pairs: each arrives as a first click.
      finger: event instanceof MouseEvent && ['touch', 'pen'].includes((event as PointerEvent).pointerType),
      ...(sequence ? { sequence } : {}),
    };
    if (handling.tab) {
      tabMoving = true;
      setTimeout(() => (tabMoving = false));
    }
    if (event instanceof KeyboardEvent && (event.key === 'Enter' || event.key === ' '))
      lastKey = { key: event.key, at: Date.now() - pressAgeMs(), target: event.target };
    if (detail >= 1) lastKey = undefined;
    if (event.type !== 'click') return;
    previous = current;
    // When the click was made, not when a busy page got to it (`pressAgeMs` for the click being handled).
    // The path is kept from the click itself: what was pressed may have left the page by the next one, and could no longer say where it was.
    const at = Date.now() - pressAgeMs();
    // A click with no count is a key's (Enter or Space on a button), or a screen reader's.
    current = { at, began: at, target: event.target, path: event.composedPath(), keyed: detail === 0 };
    sequence = detail >= 2 && sequence ? { ...sequence, at } : current;
  };
  window.addEventListener('click', note, true);
  window.addEventListener('keydown', note, true);
  // A key that was let go is no longer held: a click from a screen reader or voice control after it is a press of its own. A task later, so the click that
  // letting go of Space makes is still the held key's.
  window.addEventListener('keyup', () => setTimeout(() => (keyRepeating = false)), true);
}
/**
 * True when focus arriving now is a Tab or Shift+Tab press moving it. `fromNowhere`: it comes from no element, where the press that brings it may never reach the page
 * (from the browser's own edge), so the Tab that took focus out, the last thing the page heard, counts however long ago it was.
 */
export const tabIsMovingFocus = (fromNowhere: boolean): boolean => handling?.tab === true && (fromNowhere || tabMoving);
/** How long ago, in ms, Tab was the last thing pressed here; Infinity when something else was pressed since. For focus that arrives after the Tab's own task (a frame in its own process). */
export const msSinceTab = (): number => (handling?.tab ? performance.now() - handling.seen : Infinity);
/** Whether the Tab moving focus now is Shift+Tab. Meaningful only while `tabIsMovingFocus` holds. */
export const tabGoesBack = (): boolean => handling?.shift === true;
/** The longest a press can have waited to be handled and still be believed: a page frozen for longer than this is not a page a narrator is working in. */
const LONGEST_WAIT_MS = 120_000;
/** How long ago, in ms, the click or key press now being handled really happened: 0 when none is being handled (a call from a timer or after an await) or its time is not believable. */
export function pressAgeMs(): number {
  if (!handling) return 0;
  const since = performance.now() - handling.seen;
  const queued = handling.seen - handling.stamp;
  if (since > 50 || queued < 0 || queued > LONGEST_WAIT_MS) return 0;
  return queued + since;
}

/** When the press now being handled was made, by `Date.now()`'s clock; now when none is being handled. */
export const pressMadeAt = (): number => Date.now() - pressAgeMs();

/** Clicks `control` for the press now being handled (a key that presses a button), so the button's own guards see when that press was made, not when the click was. */
export function clickForPress(control: HTMLElement): void {
  carried = handling && performance.now() - handling.seen <= 50 ? handling : undefined;
  try {
    control.click();
  } finally {
    carried = undefined;
  }
}

/**
 * How the press now being handled was made, for a control that must tell the second half of a double press from a new one. `click`: a mouse's click
 * (not a tap, which nothing but its time tells from a double tap). `held`: a held key repeating. `sinceSequenceBegan`: for the second or a later click of a double click, how long ago its first click was made; else null.
 * Null when no press is being handled (a pedal, a timer, a call after an await).
 */
export function handledPress(): { click: boolean; held: boolean; sinceSequenceBegan: number | null } | null {
  if (!handling || performance.now() - handling.seen > 50) return null;
  const counted = handling.type === 'click' && handling.detail >= 1;
  // `note` takes the sequence before this click's own is made, so for a second click it is the one the first click began.
  const began = counted && handling.detail >= 2 ? handling.sequence?.began : undefined;
  return { click: counted && !handling.finger, held: !counted && handling.held, sinceSequenceBegan: began === undefined ? null : Date.now() - began };
}

/** Enter or Space when `control` was just pressed with it, else undefined. */
export function keyJustPressed(control: EventTarget | null): string | undefined {
  return lastKey && lastKey.target === control && Date.now() - lastKey.at < DOUBLE_CLICK_MAX_MS ? lastKey.key : undefined;
}

/** The slowest double click the system can be set to count (Windows allows 900 ms): the click count already says it is one, this only stops an old click from counting. */
const DOUBLE_CLICK_MAX_MS = 1000;
/** How soon after a click on a control that has gone a key counts as the same gesture (a key bounce or a key sent with the click), not a press of the narrator's own. */
const SAME_GESTURE_MS = 80;

/**
 * Puts focus on a button or text box because the pressed one has gone, and holds off Enter and Space there for a double press' length: the second Enter of
 * a double press would press a button the narrator never chose (#4523).
 */
export function handFocusAfterPress(target: HTMLElement): void {
  const at = Date.now();
  // In a text box a space is typing, and an Enter after an edit is the narrator's own.
  const text = target instanceof HTMLInputElement ? target.value : undefined;
  const hold = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    if (text !== undefined && (event.key === ' ' || (target as HTMLInputElement).value !== text)) return;
    // A held key's repeats are the press that was already made, however long it is held.
    if (event.repeat) return event.preventDefault();
    if (Date.now() - at < ECHO_WINDOW_MS) return event.preventDefault();
    target.removeEventListener('keydown', hold);
    target.removeEventListener('keyup', hold);
  };
  target.addEventListener('keydown', hold);
  // Space presses a button on the way up.
  target.addEventListener('keyup', hold);
  target.focus();
}

/**
 * Whether this click is the second (or a later) one of a double click, as the system counts it. A key press has none. For a row whose buttons
 * move under the pointer as they are pressed, or a press that must not be made twice: two separate clicks are two presses.
 */
export const isSecondClick = (event: { detail: number }): boolean => event.detail >= 2;

/**
 * The other half for buttons that move under the pointer: the second press of a double click also leaves focus where the first put it, or the
 * next Enter would press the button that was ignored. For `onMouseDown`, on the button or on what holds the row.
 */
export const holdFocusOnSecondClick = (event: { detail: number; preventDefault: () => void }) => {
  if (isSecondClick(event)) event.preventDefault();
};

/** Whether what was pressed is a button: a guard over a whole panel leaves its text alone, where a double click selects a word. */
export const onButton = (event: { target: EventTarget | null }): boolean => event.target instanceof Element && event.target.closest('button') !== null;

/** `holdFocusOnSecondClick` for what holds buttons and text alike. */
export const holdFocusOnSecondButtonClick = (event: { detail: number; target: EventTarget | null; preventDefault: () => void }) => {
  if (onButton(event)) holdFocusOnSecondClick(event);
};

/**
 * Whether the click or key press now being handled is the second half of a click-through (#4268): the click before it was on a control that has since left the page
 * (Script's "Record in Booth", a pickup's "Open in Booth", the nav's Booth item: each opens the Booth, so the control is gone), and
 * - for a click, this one is the second click of a double click (the system counts it: `detail` 2 or more) made less than `DOUBLE_CLICK_MAX_MS` after that click;
 * - for a key, it came within `SAME_GESTURE_MS` of that click (an Enter on a button is a click).
 * Nothing stands: a key a moment later, a single click, or a press on a control that is still there goes through. For a click "the click before" is the one before its own; for a key it
 * is the last click. False when no press is being handled (a call from a timer or after an await).
 *
 * `over` is a layer that opened over the control (a dialog raised by it): a click before that was outside the layer is as gone as one that left the page, so the
 * second click of a double click does not answer a question nobody has read (#4027). Clicks only: a layer's keys are its own (`holdEnter`).
 */
export function pressIsClickThrough(over?: Node): boolean {
  if (!handling || performance.now() - handling.seen > 50) return false;
  const isClick = handling.type === 'click';
  // A click that continues a count (`detail` 2 or more) continues the sequence the control that left began, whichever control the clicks before it landed on; a key follows the last click.
  const before = isClick ? (handling.detail >= 2 ? (handling.sequence ?? previous) : previous) : current;
  // With a layer, what counts is where the click before was made: outside it (covered or gone). One made inside it is the narrator's, even if its row has since gone.
  if (!before || (over ? !isClick || before.path.includes(over) : !wentAway(before))) return false;
  const since = Date.now() - pressAgeMs() - (isClick && handling.detail >= 2 ? (previous?.at ?? before.at) : before.at);
  return isClick ? handling.detail >= 2 && since < DOUBLE_CLICK_MAX_MS : since < SAME_GESTURE_MS;
}

/**
 * `pressIsClickThrough(over)` for the mouse going down, which comes before the click is noted: the second (or a later) press of a double click that began
 * outside `over`. For what acts on the press itself, before any click: selecting a word, a menu that opens on it (#4276).
 */
export const mouseDownIsClickThrough = (event: { detail: number; timeStamp: number }, over: Node): boolean => {
  // The mousedown's own age: nothing has noted this press yet, and a busy page may handle it long after it was made (#3633).
  const age = Math.max(0, performance.now() - event.timeStamp);
  return isSecondClick(event) && !!sequence && !sequence.path.includes(over) && Date.now() - age - sequence.at < DOUBLE_CLICK_MAX_MS;
};

/**
 * For a button that takes the place of the one just pressed (Download becomes Cancel, Export becomes Done). A double click lands its second
 * press on the new button and would undo or close what the first press started, so a press on such a button is ignored when the click
 * before it was on a control that has since left the page less than `ECHO_WINDOW_MS` ago (the old button, now gone), and this button appeared after that click. A press with no such click before it, however soon
 * after the button appeared, and a repeated press on the same button, go through. Returns true when the press is such an echo (and stops it);
 * `enabled` false never ignores.
 */
export function useEchoGuard(enabled: boolean | undefined): (event: MouseEvent) => boolean {
  // A button that was already on the page when the click before it happened did not take that button's place (another row's Download).
  const mountedAt = useRef(Date.now());
  return (event) => {
    if (!enabled || !previous || Date.now() - previous.at >= ECHO_WINDOW_MS || mountedAt.current < previous.at) return false;
    // Only a click on a control that has since left the page is an echo: the old button was replaced by this one.
    if (!wentAway(previous)) return false;
    // The ignored click is not the new "click before": a third press, and every repeat of a held key, meets the same echo and is ignored too.
    current = previous;
    event.preventDefault();
    return true;
  };
}

/**
 * The keyboard of a button that takes another's place (#3318): the one pressed with a key has left the page and taken focus with it, so the button that
 * appears where it was gets it, and the next Enter reaches Cancel or Resume without tabbing back from the page's start. "Where it was": inside the
 * nearest of the pressed button's holders still on the page, and only while nothing else has focus. A pointer's press moves nothing. Returns the ref to
 * give the button, which keeps the caller's own.
 */
export function useTakesFocus(enabled: boolean | undefined, ref: Ref<HTMLButtonElement> | undefined): Ref<HTMLButtonElement> {
  return useCallback(
    (node: HTMLButtonElement | null) => {
      if (node && enabled && current?.keyed && wentAway(current) && (document.activeElement ?? document.body) === document.body) {
        const holder = current.path.find((step): step is Element => step instanceof Element && step.isConnected);
        if (holder && holder !== document.body && holder !== document.documentElement && holder.contains(node)) handFocusAfterPress(node);
      }
      if (typeof ref === 'function') return ref(node);
      if (ref) ref.current = node;
    },
    [enabled, ref],
  );
}

/** Forgets the clicks seen so far: a test's last click is not the echo of the next test's first. */
export function forgetEchoClicks() {
  current = undefined;
  previous = undefined;
  sequence = undefined;
  lastKey = undefined;
  handling = undefined;
  keyRepeating = false;
}
