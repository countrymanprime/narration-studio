import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

/**
 * Which requests to the host have not answered yet, whichever component sent them. A component is drawn anew when its page or panel is opened again,
 * so it knows nothing of a press made before: it would offer Edit on an entry about to be locked (#4522), or send a delete or a level match a second
 * time (#4972). Kept per host client (`host`, the api or port the call goes through), outside
 * the page, so it holds across leaving it. The key names the request and what it acts on.
 */
const out = new WeakMap<object, Set<string>>();
const listeners = new Set<() => void>();
/** The keys whose last request ended well; a key asked again is not one until it ends. */
const good = new WeakMap<object, Set<string>>();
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
      const well = good.get(host) ?? new Set<string>();
      good.set(host, well);
      well.delete(key);
      changed();
      try {
        const answer = await call();
        well.add(key);
        return answer;
      } finally {
        keys.delete(key);
        changed();
      }
    },
    [host],
  );
  /** Read as it is now, so a press is judged by what is out when it happens. */
  const isOut = useCallback((key: string) => out.get(host)?.has(key) ?? false, [host]);
  const endedWell = useCallback((key: string) => good.get(host)?.has(key) ?? false, [host]);
  /** How many requests whose key starts with `prefix` are out, for a page that reads again when one ends. */
  const countOut = useCallback((prefix: string) => [...(out.get(host) ?? [])].filter((key) => key.startsWith(prefix)).length, [host]);
  return { isOut, endedWell, countOut, during };
}

/**
 * For a question held by requests sent before it was drawn (`held`, the keys out that hold it now; empty otherwise): closes it when they have
 * all ended well, since what it asks has been done. After a refusal it stays, to be tried again, unless `always`: a question whose figures were
 * read before the first run has to be asked afresh however that ended.
 */
export function useCloseWhenEnded(requests: ReturnType<typeof useRequestOut>, held: readonly string[], close: () => void, always = false) {
  const waited = useRef<readonly string[]>([]);
  useEffect(() => {
    if (held.length > 0) {
      waited.current = held;
      return;
    }
    const was = waited.current;
    waited.current = [];
    // Still out means the narrator closed the question, not that the request ended.
    if (was.length > 0 && !was.some(requests.isOut) && (always || was.every(requests.endedWell))) close();
  });
}
