import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { overlay } from '../overlay/overlayService';
import { usePort } from '../ports/usePort';
import { createTipsStore, type TipsStore } from './tipsStore';
import type { TipId } from './tips.catalog';

const stores = new WeakMap<object, TipsStore>();

function useTipsStore(): TipsStore {
  const system = usePort('system');
  let store = stores.get(system);
  if (!store) {
    store = createTipsStore(system);
    stores.set(system, store);
  }
  return store;
}

/** Whether a tip should show now, and how to dismiss it. `visible` is false until the host has said what was dismissed. */
export function useFirstUseTip(id: TipId): { visible: boolean; dismissed: boolean; dismiss: () => void } {
  const store = useTipsStore();
  const seen = useSyncExternalStore(store.subscribe, store.snapshot);
  useEffect(() => {
    void store.load();
  }, [store]);
  const dismiss = useCallback(() => {
    void store.dismiss(id).then((problem) => {
      if (problem) overlay.toast(`The guide could not be saved as read: ${problem}`, { tone: 'error' });
    });
  }, [store, id]);
  const dismissed = (seen?.has(id) ?? false) || store.closedThisRun.has(id);
  return { visible: seen !== null && !dismissed, dismissed, dismiss };
}

/** The dismissed tips (`null` until the host has said, or when it could not be read: `failed`), read live, with a way to show them all again or read again. The Settings row and its Changed mark use it. */
export function useTips(): {
  seen: ReadonlySet<string> | null;
  failed: boolean;
  reset: () => Promise<string | null>;
  forget: (id: TipId) => Promise<string | null>;
  retry: () => void;
} {
  const store = useTipsStore();
  const seen = useSyncExternalStore(store.subscribe, store.snapshot);
  const failed = useSyncExternalStore(store.subscribe, store.failed);
  useEffect(() => {
    void store.load();
  }, [store]);
  const retry = useCallback(() => void store.load(), [store]);
  return { seen, failed, reset: store.reset, forget: store.forget, retry };
}
