import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useOptionalStoreHandle } from './StudioProvider';

const noSubscribe = () => () => undefined;

/**
 * One key of a keyed cache of the store: read once however many components ask, shown at once when held (a stale copy is shown while it is read
 * again), and dropped by a project switch. `value` is `undefined` until the first read answers; a failed read keeps a held copy and sets `error`.
 * A reader with no key reads nothing. Without a <StudioProvider> (a component rendered alone in a test) it reads with `read`, once per key;
 * `read` must keep its identity between renders.
 */
export function useKeyed<T>(name: string, key: string | undefined, read: (key: string) => Promise<T>): { value: T | undefined; error: Error | undefined } {
  const store = useOptionalStoreHandle();
  const cache = store?.keyed(name);
  // Read to redraw on any change of the cache, and to ask again when what this reader shows has gone (a project switch), gone stale (a job ended) or was never answered.
  const subscribe = useCallback((listener: () => void) => (cache && key !== undefined ? cache.subscribe(listener, key) : noSubscribe()), [cache, key]);
  const version = useSyncExternalStore(
    subscribe,
    () => (cache && key !== undefined ? cache.version(key) : 0),
    () => 0,
  );
  const [own, setOwn] = useState<{ key: string; value?: T; error?: Error }>();
  // What a reader shows is not dropped for the budget while it is shown.
  useEffect(() => {
    if (!cache || key === undefined) return;
    return cache.pin(key);
  }, [cache, key]);
  // A reader that mounts (or moves to another key) on a key whose read failed asks once more; the effect below does not, so a failure is not looped on.
  useEffect(() => {
    if (cache && key !== undefined && cache.error(key) !== undefined) void cache.ensure(key).catch(() => undefined);
  }, [cache, key]);
  useEffect(() => {
    if (key === undefined) return;
    if (cache) {
      const failed = cache.error(key) !== undefined;
      if (!failed && (cache.get(key) === undefined || cache.isStale(key))) void cache.ensure(key).catch(() => undefined);
      return;
    }
    let live = true;
    read(key)
      .then((value) => live && setOwn({ key, value }))
      .catch((error: unknown) => live && setOwn({ key, error: error instanceof Error ? error : new Error(String(error)) }));
    return () => {
      live = false;
    };
  }, [cache, read, key, version]);
  if (key === undefined) return { value: undefined, error: undefined };
  const alone = own?.key === key ? own : undefined;
  if (!cache) return { value: alone?.value, error: alone?.error };
  return { value: cache.get(key) as T | undefined, error: cache.error(key) };
}
