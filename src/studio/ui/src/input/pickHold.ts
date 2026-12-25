// The hold an Enter's pick or answer arms in the Booth (`takeKeys.ts`). On its own with no import, so the test setup can reset it without loading the modules a test stubs first.

/** After an Enter chose in a picker or a dialog and closed it, the next Enter of a double press does nothing for this long (#4262, #4339): it must not start a take in what the pick opened, or stop one. */
export const PICK_HOLD_MS = 500;

/** A swallowed press holds again, so a triple press is one, but never past this long after the pick: a narrator hammering Enter to stop a take is heard. */
export const PICK_HOLD_MAX_MS = 1_000;

// When an Enter last closed a picker or a dialog, and the last press of its burst, on the monotonic clock (`performance.now`; a wall clock set back would hold Enter until it
// caught up), twice over: when each key was PRESSED (the caller gives it, from the event) and when the page HANDLED it. Counted from handling alone, a double press on a
// stalled page fell outside the hold and started or stopped a take (#4524).
// Module-wide: a chapter pick remounts the Booth's session, and the hold is for the press after that.
type Times = { picked: number; last: number };
let pressed: Times = { picked: -Infinity, last: -Infinity };
let handled: Times = { picked: -Infinity, last: -Infinity };
// When what the last pick chose was drawn: the second animation frame after it. Infinity until then (a press handled before the draw was made before it).
let drawnAt = -Infinity;
let picks = 0;

const awaitDraw = (): void => {
  const pick = ++picks;
  drawnAt = Infinity;
  const drawn = (): void => {
    if (pick === picks && drawnAt === Infinity) drawnAt = performance.now();
  };
  requestAnimationFrame(() => requestAnimationFrame(drawn));
  // A window hidden right after the pick draws no frame: nothing stays held for good.
  setTimeout(drawn, PICK_HOLD_MAX_MS);
};

export const notePick = (pressedAt: number): void => {
  const now = performance.now();
  pressed = { picked: pressedAt, last: pressedAt };
  handled = { picked: now, last: now };
  awaitDraw();
};
export const holdAgain = (pressedAt: number): void => {
  pressed = { ...pressed, last: pressedAt };
  handled = { ...handled, last: performance.now() };
};
export const resetPickHold = (): void => {
  pressed = handled = { picked: -Infinity, last: -Infinity };
  picks += 1;
  drawnAt = -Infinity;
};
const within = (times: Times, at: number): boolean => at - times.last < PICK_HOLD_MS && at - times.picked < PICK_HOLD_MAX_MS;
/**
 * Whether the Enter pressed at `pressedAt` is the second of a double one. With a take running (Enter would stop it) only the time between the presses counts: a real second
 * press stops the take, however late the page handles them. With none (Enter would start one) a press the page handles just after the pick is held too (#4524), and so
 * is a press made before what was picked had been drawn, however long the draw took (#4536): the narrator had not seen the choice yet. Both are the designer's rules.
 * "Drawn" is the frames after the pick: a chapter whose text is read afterwards is drawn without it (#4543).
 */
export const pickHeld = (pressedAt: number, takeRunning: boolean): boolean =>
  within(pressed, pressedAt) || (!takeRunning && (pressedAt < drawnAt || within(handled, performance.now())));
