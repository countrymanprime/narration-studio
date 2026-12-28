import { useCallback, useSyncExternalStore } from 'react';

/**
 * Which requests to the host have not answered yet, whichever component sent them. A component is drawn anew when its page or panel is opened again,
 * so it knows nothing of a press made before: it would offer Edit on an entry about to be locked (#4522), or send a delete or a level match a second
 * time (#4972). Kept per host client (`host`, the api or port the call goes through), outside
 * the page, so it holds across leaving it. The key names the request and what it acts on.
 */
const out = new WeakMap<object, Set<string>>();
const listeners = new Set<() => void>();
let version = 0;

const changed = () => {
  version += 1;
  listeners.forEach((listener) => listener());
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useRequestOut(host: object) {
  useSyncExternalStore(subscribe, () => version);
  /** Runs `call`, with `key` marked as out until it ends, however it ends. */
  const during = useCallback(
    async <T>(key: string, call: () => Promise<T>): Promise<T> => {
      const keys = out.get(host) ?? new Set<string>();
      out.set(host, keys.add(key));
      changed();
      try {
        return await call();
      } finally {
        keys.delete(key);
        changed();
      }
    },
    [host],
  );
  /** Read as it is now, so a press is judged by what is out when it happens. */
  const isOut = useCallback((key: string) => out.get(host)?.has(key) ?? false, [host]);
  return { isOut, during };
}
