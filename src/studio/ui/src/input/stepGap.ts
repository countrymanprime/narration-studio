/** For this long after a Back or Forward press closed something or met a question, the next press does nothing, so a fast double press closes a panel and never also leaves the page (#4771). */
export const STEP_GAP_MS = 500;
let closedAt = -Infinity;

/** True when this Back or Forward press came too soon after one that found something over the page (`performance.now`). With nothing over it, every press is a step. */
export function tooSoon(): boolean {
  return performance.now() - closedAt < STEP_GAP_MS;
}

/** A press found something over the page. */
export function layerStepped(): void {
  closedAt = performance.now();
}

/** The next press counts whenever it comes: for the app going away, and for a test whose second press stands for a later one. */
export function forgetSteps(): void {
  closedAt = -Infinity;
}
