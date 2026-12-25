import { useCallback, useSyncExternalStore } from 'react';

/**
 * Which entries have a Lock or Unlock not yet read back from the host, whichever panel sent it (#4522). A panel is drawn per entry, so the one
 * the narrator comes back to knows nothing of the press, and would offer Edit on an entry about to be locked: the lock's answer then closed
 * the form over what was being typed. Kept per host client, outside the page, so it holds across leaving the page.
 */
const inFlight = new WeakMap<object, Set<string>>();
const listeners = new Set<() => void>();

const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether this entry's lock is on its way, and the way to run one. */
export function useLockInFlight(api: object, id: string | undefined) {
  const pending = useSyncExternalStore(subscribe, () => id !== undefined && (inFlight.get(api)?.has(id) ?? false));
  const during = useCallback(
    async <T>(entryId: string, call: () => Promise<T>): Promise<T> => {
      const ids = inFlight.get(api) ?? new Set<string>();
      inFlight.set(api, ids.add(entryId));
      changed();
      try {
        return await call();
      } finally {
        ids.delete(entryId);
        changed();
      }
    },
    [api],
  );
  return { pending, during };
}
