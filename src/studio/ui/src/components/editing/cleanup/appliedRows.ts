import { useCallback, useSyncExternalStore } from 'react';

// The breaths, plosives, noise and clicks applied this session, by row key, so a second Apply cannot treat a sound twice (#5163). A trimmed
// gap is known from the chapter's cuts; nothing else records these, so they are kept beside the journal whose Undo takes them back.

interface Applied {
  keys: ReadonlySet<string>;
  listeners: Set<() => void>;
}

const stores = new WeakMap<object, Applied>();

function storeOf(journal: object): Applied {
  let store = stores.get(journal);
  if (!store) stores.set(journal, (store = { keys: new Set(), listeners: new Set() }));
  return store;
}

/** Marks the rows applied, or not applied again once their change is taken back. */
export type MarkApplied = (keys: readonly string[], applied: boolean) => void;

export function useAppliedRows(journal: object): { applied: ReadonlySet<string>; mark: MarkApplied } {
  const store = storeOf(journal);
  const applied = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        store.listeners.add(listener);
        return () => store.listeners.delete(listener);
      },
      [store],
    ),
    () => store.keys,
  );
  const mark = useCallback<MarkApplied>(
    (keys, on) => {
      const next = new Set(store.keys);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      store.keys = next;
      store.listeners.forEach((listener) => listener());
    },
    [store],
  );
  return { applied, mark };
}
