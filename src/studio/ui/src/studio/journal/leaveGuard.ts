// The leave guard: one page may stop a navigation and ask first (the Booth does while a take is recording). This file only
// stores the guard and answers `checkLeave`; the Booth registers its guard and the app shell asks before it navigates.
// `ConfirmSpec` is declared here so the journal does not import the overlay service.

/** What the confirmation shows. The overlay service renders it. */
export type ConfirmSpec = {
  title: string;
  body: string;
  confirmLabel: string;
  cancelLabel?: string;
  safeDefault?: boolean;
  /** The Booth's take keys answer this question by stopping the take (the running take's "Stop recording?"): focus opens on the question itself, no button (`Dialog`'s `takeKey`). */
  stopsTake?: boolean;
  /** The keys of the take key and what it does, drawn as a key hint in the question (the shortcut sheet does not open over a question): `stopsTake` questions only. */
  keyHint?: { keys: string[]; also: string[][]; action: string; spoken: string };
  /** The confirm button ignores a press for this long after the question appears: for a question that replaces another under the same pixels, so a double-click on the first cannot answer the second. */
  armAfterMs?: number;
  /** No Enter or Space is taken for this long after the question appears, whichever button has focus: for a question raised by a key the narrator may press twice. A click and Escape are not held back. */
  ignoreEnterAfterMs?: number;
  /** Focus opens on the question itself, no button: for a question that replaced another under the narrator's hand (#4770). */
  focusQuestion?: boolean;
  /** No button takes a click, Enter or Space for this long after the question appears (#4770). */
  holdPressesMs?: number;
  /** What the question this one replaced said, kept unseen under its words so the buttons do not move (#4770). */
  reserve?: { body: string; keyHint?: { keys: string[]; also: string[][]; action: string } };
  /** Where focus goes on close when the element that had it is gone: the control the narrator asked from (the chapter picker). Absent, the page's <main>. */
  returnFocus?: () => HTMLElement | null;
};

/** The move that opens the project picker over the page, for `checkLeave`. */
export const TO_PROJECT_PICKER = 'project-picker';
/** The window closing, for `checkLeave` (#4769). */
export const TO_CLOSE = 'close-window';

/** The answer to "may the narrator leave for `next`?": go ahead, or ask this first. */
type LeaveVerdict =
  | 'allow'
  | {
      ask: ConfirmSpec;
      /**
       * The page's own way of putting the question and letting go of what it holds (the Booth stops the take, and a stop the DAW refuses keeps the
       * narrator in the Booth). It resolves true once the move may go ahead, false when the narrator stayed. A shell that finds it uses it in
       * place of confirming `ask` itself, so every exit ends the same way Escape does.
       */
      decide?: () => Promise<boolean>;
    };

/** `peek`: only asking whether the guard would ask (the page's own render does): it must change nothing, as `checkLeave` may on the way to a move. */
type LeaveGuard = (next: string, options?: { peek?: boolean }) => LeaveVerdict;

export type LeaveGuardStore = {
  /** Replaces the guard; `null` removes it. */
  setLeaveGuard(guard: LeaveGuard | null): void;
  checkLeave(next: string): LeaveVerdict;
  /** The verdict `checkLeave` would give, with nothing marked as asked: for a render to read. */
  peekLeave(next: string): LeaveVerdict;
};

export function createLeaveGuard(): LeaveGuardStore {
  let guard: LeaveGuard | null = null;
  return {
    setLeaveGuard: (next) => {
      guard = next;
    },
    checkLeave: (next) => guard?.(next) ?? 'allow',
    peekLeave: (next) => guard?.(next, { peek: true }) ?? 'allow',
  };
}
