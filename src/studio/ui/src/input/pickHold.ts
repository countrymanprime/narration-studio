// The hold an Enter's pick or answer arms in the Booth (`takeKeys.ts`). On its own with no import, so the test setup can reset it without loading the modules a test stubs first.

/** After an Enter chose in a picker or a dialog and closed it, the next Enter of a double press does nothing for this long (#4262, #4339): it must not start a take in what the pick opened, or stop one. */
export const PICK_HOLD_MS = 500;

/** A swallowed press holds again, so a triple press is one, but never past this long after the pick: a narrator hammering Enter to stop a take is heard. */
export const PICK_HOLD_MAX_MS = 1_000;

// When an Enter last closed a picker or a dialog, and the last press of its burst: each the time the key was PRESSED, on the monotonic clock (`performance.now`; a wall
// clock set back would hold Enter until it caught up). The caller gives it (`takeKeys.ts`, from the event): counted from when a press is handled, a double press on a
// stalled page fell outside the hold and started a take (#4524).
// Module-wide: a chapter pick remounts the Booth's session, and the hold is for the press after that.
let pickedAt = -Infinity;
let pressedAt = -Infinity;

export const notePick = (at: number): void => {
  pickedAt = pressedAt = at;
};
export const holdAgain = (at: number): void => {
  pressedAt = at;
};
export const resetPickHold = (): void => {
  pickedAt = pressedAt = -Infinity;
};
export const pickHeld = (at: number): boolean => at - pressedAt < PICK_HOLD_MS && at - pickedAt < PICK_HOLD_MAX_MS;
