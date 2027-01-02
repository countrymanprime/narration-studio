import { useCallback } from 'react';
import { useDawSession, useDawState } from './useDawSession';

/**
 * The host's whole capability report, read once and kept current by `daw_capabilities_changed`, with the same stale-read guard as
 * `useCapability` (an event that arrives before the first read wins). `retry` reads again after a failed read, `reading` is true while any read
 * is out, and `readAgain` is the app's own read, which asks nothing else to check again.
 */
export function useDawCapabilityReport() {
  const session = useDawSession();
  const report = useDawState((state) => state.caps) ?? undefined;
  const error = useDawState((state) => state.capsError);
  const reading = useDawState((state) => state.capsReading);
  const retry = useCallback(() => session.checkConnection(), [session]);
  const readAgain = useCallback(() => session.refreshCapabilities(), [session]);
  return { report, loadError: report ? '' : error, reading, retry, readAgain };
}
