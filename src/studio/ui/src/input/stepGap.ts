/** A second Back or Forward press this soon does nothing, so a fast double press closes a panel and never also leaves the page (#4771). */
export const STEP_GAP_MS = 500;
let steppedAt = -Infinity;

/** One press, one step: true when this Back or Forward press came too soon after the last one that counted (`performance.now`). */
export function tooSoon(): boolean {
  const at = performance.now();
  if (at - steppedAt < STEP_GAP_MS) return true;
  steppedAt = at;
  return false;
}

/** The next press counts whenever it comes: for the app going away, and for a test whose second press stands for a later one. */
export function forgetSteps(): void {
  steppedAt = -Infinity;
}
