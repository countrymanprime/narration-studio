import { useRef, type MouseEvent } from 'react';

/** The OS double-click interval: a second press this soon after a click on something else is the echo of that click. */
export const ECHO_WINDOW_MS = 500;

type Click = { at: number; target: EventTarget | null };
let current: Click | undefined;
let previous: Click | undefined;

// Every click, in the capture phase, before any handler runs: so while a handler runs, `current` is its own click and `previous` the one before.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'click',
    (event) => {
      previous = current;
      current = { at: Date.now(), target: event.target };
    },
    true,
  );
}

// The press being handled (a click or a key), by its own `timeStamp`: a busy page handles the second click of a double click seconds late, and a guard that counts from
// when the handler runs would see it long after its window (#3633).
let handling: { stamp: number; seen: number } | undefined;
if (typeof window !== 'undefined') {
  const note = (event: Event) => {
    handling = { stamp: event.timeStamp, seen: performance.now() };
  };
  window.addEventListener('click', note, true);
  window.addEventListener('keydown', note, true);
}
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
    if (!(previous.target instanceof Node) || previous.target.isConnected) return false;
    // The ignored click is not the new "click before": a third press, and every repeat of a held key, meets the same echo and is ignored too.
    current = previous;
    event.preventDefault();
    return true;
  };
}

/** Forgets the clicks seen so far: a test's last click is not the echo of the next test's first. */
export function forgetEchoClicks() {
  current = undefined;
  previous = undefined;
}
