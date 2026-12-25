/**
 * Whether the host has anything out for the page, so work nobody is waiting for can hold back (#4350). `withCoalescedReads`, which every call
 * of the app goes through, records each one here.
 */

/** How long nothing may have been out before the host counts as idle: a page's reads follow one another with less than this between them. */
export const HOST_QUIET_MS = 100;
/** A call out longer than this no longer holds the background back: a dialog left open or a read that never answers would stop it for ever. */
export const HOST_LONG_CALL_MS = 20_000;
const POLL_MS = 25;

const out = new Set<{ at: number }>();

/** Records a call until it answers; anything that is not a promise is over already. */
export function trackHostCall(outcome: unknown): void {
  if (typeof outcome !== 'object' || outcome === null || !('then' in outcome) || typeof outcome.then !== 'function') return;
  const call = { at: Date.now() };
  out.add(call);
  const done = (): void => void out.delete(call);
  outcome.then(done, done);
}

const busy = (): boolean => [...out].some((call) => Date.now() - call.at < HOST_LONG_CALL_MS);

/** Resolves once nothing has been out for `HOST_QUIET_MS`. */
export async function whenHostIdle(): Promise<void> {
  for (let quiet = 0; quiet < HOST_QUIET_MS; quiet = busy() ? 0 : quiet + POLL_MS) {
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
