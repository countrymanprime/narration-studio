import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { SAME_SOUND, type Sound } from './cleanupRows';

// The breaths, plosives, noise and clicks applied this session, so a second Apply cannot treat a sound twice (#5163). A trimmed gap is known
// from the chapter's cuts; nothing else records these, so they are kept beside the journal whose Undo takes them back.

interface Applied {
  /** One entry for each time a sound was treated: an Undo takes back its own and leaves an earlier one. */
  marks: readonly Sound[];
  /** Fixed sounds the narrator ticked by hand to treat again, as after an undo in the DAW itself, which the app cannot see. */
  opened: readonly Sound[];
}

interface Store {
  applied: Applied;
  listeners: Set<() => void>;
}

const stores = new WeakMap<object, Store>();

function storeOf(journal: object): Store {
  let store = stores.get(journal);
  if (!store) stores.set(journal, (store = { applied: { marks: [], opened: [] }, listeners: new Set() }));
  return store;
}

const same = (a: Sound, b: Sound): boolean => a.kind === b.kind && a.of === b.of && Math.abs(a.at - b.at) < SAME_SOUND;

const without = (sounds: readonly Sound[], sound: Sound): Sound[] => sounds.filter((s) => !same(s, sound));

/** Marks the sounds applied, or takes one treatment of each back once its change is undone. */
export type MarkApplied = (sounds: readonly Sound[], applied: boolean) => void;

export function useAppliedRows(journal: object): {
  fixed: (sound: Sound) => boolean;
  mark: MarkApplied;
  choose: (sound: Sound, include: boolean) => void;
} {
  const store = storeOf(journal);
  const applied = useSyncExternalStore(
    useCallback(
      (listener: () => void) => {
        store.listeners.add(listener);
        return () => store.listeners.delete(listener);
      },
      [store],
    ),
    () => store.applied,
  );
  const set = useCallback(
    (next: (now: Applied) => Applied) => {
      store.applied = next(store.applied);
      store.listeners.forEach((listener) => listener());
    },
    [store],
  );
  const mark = useCallback<MarkApplied>(
    (sounds, on) =>
      set(({ marks, opened }) => {
        if (on) return { marks: [...marks, ...sounds], opened: sounds.reduce(without, opened) };
        const left = [...marks];
        for (const sound of sounds) {
          const at = left.findIndex((s) => same(s, sound));
          if (at >= 0) left.splice(at, 1);
        }
        return { marks: left, opened };
      }),
    [set],
  );
  const choose = useCallback(
    (sound: Sound, include: boolean) =>
      set(({ marks, opened }) => ({
        marks,
        opened: include && marks.some((s) => same(s, sound)) ? [...without(opened, sound), sound] : without(opened, sound),
      })),
    [set],
  );
  const fixed = useMemo(
    () =>
      (sound: Sound): boolean =>
        applied.marks.some((s) => same(s, sound)) && !applied.opened.some((s) => same(s, sound)),
    [applied],
  );
  return { fixed, mark, choose };
}
