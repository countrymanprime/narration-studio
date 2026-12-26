import { ECHO_WINDOW_MS } from './echoGuard';

/**
 * When a dialog last closed. A double click on a dialog's button closes it on the first click and lands the second on whatever was under it; a
 * slide-over behind the dialog reads that as a press on its backdrop and closes too. The slide-over asks `justClosedDialog` before it
 * lets an outside press close it.
 */
const GRACE_MS = 400;
const DOUBLE_CLICK_GRACE_MS = 1000;
let closedAt = 0;
let targetAt = 0;
let closedTarget: (() => HTMLElement | null) | null = null;

export function markDialogClosed(): void {
  closedAt = Date.now();
}

// Dialogs on screen now. A press on a dialog's dim area is a press outside the slide-over under it as well, and the slide-over reads it before the dialog
// has gone: it ignores an outside press while any dialog is open, so one press dismisses only the top layer (#3416).
let dialogsOpen = 0;
/** Counts a dialog as open until the returned function is called (on unmount). */
export function countDialogOpen(): () => void {
  dialogsOpen += 1;
  return () => {
    dialogsOpen -= 1;
  };
}
export function aDialogIsOpen(): boolean {
  return dialogsOpen > 0;
}

/**
 * Where the dialog or slide-over that has just closed hands focus back to (its opener, else the place its opener named), read later, when the thing
 * opened in its stead closes. A panel opened by a control inside it ("Open the audio engine panel" in a check result or a readiness card) has that
 * control, which goes with the overlay, for its opener, and would hand focus to the page's first control; this is the place the narrator was working.
 * It does not count as a dialog closing for `justClosedDialog`: a slide-over closing does not make the second press of a double click an echo.
 */
export function rememberClosedTarget(target: () => HTMLElement | null): void {
  targetAt = Date.now();
  closedTarget = target;
}

/** The last overlay's hand-back target, while it is a moment old; null when none closed just now. */
export function recentDialogTarget(): (() => HTMLElement | null) | null {
  return Date.now() - targetAt < GRACE_MS ? closedTarget : null;
}

export function justClosedDialog(): boolean {
  return Date.now() - closedAt < GRACE_MS;
}

// One press of Escape closes one layer, the top one (#3549 B3). A held Escape repeats: its first keydown closes the top layer (the Remove voice data
// confirm), and the repeats that follow reach the layer under it (the Voice data slide-over), which closes too. No layer closes on a repeat, so every
// Escape listener sees a repeat as nothing: the window's capture phase runs before any of them. A new press (`repeat` false) always goes through.
/** An Enter that saved from a dialog's box answers it as its Save button would: pressed again as the dialog closes, it is not taken (#3495). */
export function answeredFromBox(): void {
  answered = { key: 'Enter', at: Date.now() };
}
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Escape' && event.repeat) event.stopImmediatePropagation();
    },
    true,
  );
}

const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

// The click that closes a dialog ends there (#4523): the second press of a double click on Cancel, Close or a confirm lands on whatever was
// behind the dialog, and presses nothing. The same for any control the first click took away: a menu item, "Clear filters", a button another one
// replaced, or one that now says the opposite ("Mark recorded" is "Mark open again") (#4611, #4612, #4618). The system counts it (`detail` 2 or
// more), so a separate click a moment later works at once, and a control that stays as it was (a stepper, a menu kept open) takes every click. Rows
// removed one by one inside a dialog or a slide-over are the exception: there the control goes and each click counts.
if (typeof window !== 'undefined') {
  const CONTROL_SELECTOR = 'button, a[href], [role="button"], [role^="menuitem"], [role="option"]';
  const nameOf = (control: Element) => control.getAttribute('aria-label') ?? control.textContent;
  let begunInDialog = false;
  let begun: { control: Element; name: string | null; dialog: Element | null; at: number } | undefined;
  // Renamed, or gone from the page (or on its way out: a menu fading; or `inert`: a drawer sliding shut, #4650), other than from the dialog the second click is still in.
  const changed = ({ control, name, dialog }: NonNullable<typeof begun>, target: Element | null) =>
    nameOf(control) !== name ||
    ((!control.isConnected || control.closest('[data-ending-style], [inert]') !== null) && !(dialog && dialog === target?.closest(DIALOG_SELECTOR)));
  // When the press was made, not when a busy page got to it (#3633).
  const madeAt = (event: Event) => Date.now() - Math.max(0, performance.now() - event.timeStamp);
  const swallow = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const inDialog = !!target?.closest(DIALOG_SELECTOR);
    if (event.detail <= 1) {
      // The dim area around a dialog is the dialog's too: a press there may be the one that closes it.
      // `detail` 0 is a press by key: no double click of the mouse begins with it.
      begunInDialog = event.detail === 1 && (inDialog || !!target?.closest('[data-dialog-viewport], [data-dialog-backdrop]'));
      // A stepping arrow (`IconButton`'s `repeats`) keeps every click: its own rule for the second one, where it has one, is enough.
      const pressed = event.detail === 1 ? target?.closest(CONTROL_SELECTOR) : null;
      const control = pressed?.hasAttribute('data-repeats') ? null : pressed;
      begun = control ? { control, name: nameOf(control), dialog: control.closest(DIALOG_SELECTOR), at: madeAt(event) } : undefined;
      return;
    }
    // The system has counted it as a double click: the limit only rules out an old close. Longer than `GRACE_MS`, which a slow double click
    // (500 ms by default, up to 900 on Windows) would outlast.
    const closedIt = begunInDialog && !inDialog && Date.now() - closedAt < DOUBLE_CLICK_GRACE_MS;
    const tookItAway = !!begun && madeAt(event) - begun.at < DOUBLE_CLICK_GRACE_MS && changed(begun, target);
    if (!closedIt && !tookItAway) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  window.addEventListener('mousedown', swallow, true);
  window.addEventListener('click', swallow, true);
}

// A held Enter or Space that answered a dialog is over when the dialog closes, but the key goes on repeating into whatever focus went back to: the Stop
// button of a take that "Keep recording" just kept (#3555 item 1). The press that began inside a dialog is remembered until its key comes up, and a repeat of
// it that lands outside every dialog is stopped before it can press that control. A repeat inside a dialog is that dialog's own business (`Dialog` holds
// the repeats of a press that began in its hold), and a new press (`repeat` false) is always a press.
const ANSWER_KEYS = new Set(['Enter', ' ']);
const heldAnswers = new Set<string>();
// The second press of a double Enter or Space on a dialog's button lands on the button focus was handed back to, and would ask the question again
// (#4468): the key that answered is not taken outside a dialog for a double press' length after the dialog closed. Another key is, at once.
let answered: { key: string; at: number } | undefined;
const echoed = new Set<string>();
/** Forgets the keys seen so far: a test's last answer is not the echo of the next test's first press (as `forgetEchoClicks`). */
export function forgetAnsweredKeys(): void {
  answered = undefined;
  echoed.clear();
}
if (typeof window !== 'undefined') {
  window.addEventListener(
    'keydown',
    (event) => {
      if (!ANSWER_KEYS.has(event.key)) return;
      const inDialog = event.target instanceof Element && event.target.closest(DIALOG_SELECTOR) !== null;
      if (!event.repeat) {
        const echo = !inDialog && answered?.key === event.key && closedAt >= answered.at && Date.now() - closedAt < ECHO_WINDOW_MS;
        // Only a press on a button answers: a space typed in a dialog's box, or one that ticks a box, is not an answer.
        const onButton = inDialog && (event.target as Element).closest('button') !== null;
        answered = onButton ? { key: event.key, at: Date.now() } : undefined;
        if (echo) {
          echoed.add(event.key);
          // Held, its repeats are stopped as a held answer's are.
          heldAnswers.add(event.key);
          event.preventDefault();
          event.stopImmediatePropagation();
          return;
        }
        if (inDialog) heldAnswers.add(event.key);
        else heldAnswers.delete(event.key);
      } else if (heldAnswers.has(event.key) && !inDialog) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      heldAnswers.delete(event.key);
      // Space presses a button on the way up.
      if (echoed.delete(event.key)) event.preventDefault();
    },
    true,
  );
  window.addEventListener('blur', () => {
    heldAnswers.clear();
    echoed.clear();
  });
  // A pointer answered it instead: the key pressed earlier has nothing to echo.
  window.addEventListener('pointerdown', () => (answered = undefined), true);
}
