import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { usePort } from '../ports/usePort';
import { overlay, TOAST_MAX_MS } from '../overlay/overlayService';
import type { DawKind } from '../api/contracts/daw';
import { useDawKind } from '../useDawKind';
import { DAW_ACTION_KINDS } from '../api/contracts/daw';
import { createJournal, type Journal, type StillOpen } from './journal/createJournal';
import { createHostEvents, createKeyedSlots, createSlots, StudioStoreProvider, useStudio, type StudioRegistry } from './slots';
import { createStudioStore, READ_GIVES_UP_MS, type StudioStore } from './store/createStudioStore';
import { bindProjectGate } from '../sharedChapter';
import { folderKey } from '../projectFolder';

export { useStudio };

/** The DAW as the header chip and the journal's sentences name it. `none` is the built-in recorder. */
export function dawShortName(daw: DawKind): string {
  return daw === 'none' ? 'Built-in' : daw;
}

const StudioContext = createContext<Journal | null>(null);
const StoreContext = createContext<StudioStore<StudioRegistry> | null>(null);

/** A `StillOpen` for the project the store is on now. After an attach it waits to hear which project that was: a second launch may attach this one again. */
function markProject(store: StudioStore<StudioRegistry>): StillOpen {
  const on = store.project();
  const same = () => on === undefined || folderKey(store.project() ?? '') === folderKey(on);
  return () => {
    if (!store.unheard()) return same();
    return new Promise<boolean>((resolve) => {
      const answer = (still: boolean) => {
        clearTimeout(timer);
        stop();
        resolve(still);
      };
      const stop = store.subscribe(() => !store.unheard() && answer(same()));
      const timer = setTimeout(() => answer(false), READ_GIVES_UP_MS);
    });
  };
}

/**
 * The composition root of the command journal and the read-model store for the shell. It creates the one journal
 * the jump menu's Undo and the History panel read and the one store the slots live in, starts the store and stops it on unmount. A project
 * switch empties both: what was loaded for the old project is dropped and a load still in flight for it is ignored. The DAW's
 * name comes from the DAW capabilities; its last action comes from the DAW port for the kinds of change it can undo, else 'unknown'. A test passes its own
 * `journal` and `store`.
 */
export function StudioProvider({
  journal: provided,
  store: providedStore,
  children,
}: {
  journal?: Journal;
  store?: StudioStore<StudioRegistry>;
  children: ReactNode;
}) {
  const daw = useDawKind();
  const manuscript = usePort('manuscript');
  const bookmarks = usePort('bookmarks');
  const system = usePort('system');
  const nameRef = useRef('the DAW');
  nameRef.current = daw ? dawShortName(daw) : 'the DAW';
  const chapterSync = usePort('chapterSync');
  const dawPort = usePort('daw');
  const dawRef = useRef(dawPort);
  dawRef.current = dawPort;
  const waits = useRef(0);
  const storeRef = useRef<StudioStore<StudioRegistry> | null>(null);
  const [created] = useState(() =>
    createJournal({
      dawName: () => nameRef.current,
      // The DAW answers for the kinds of change it can undo; an entry that named none, or one this build does not know, cannot be told.
      dawLastAction: async (action) => {
        const kind = DAW_ACTION_KINDS.find((k) => k === action?.kind);
        return kind ? dawRef.current.lastAction(kind) : 'unknown';
      },
      onActWait: (doing) => {
        // A topic of its own, so one change that ends does not take down another's message.
        const topic = `daw-waiting-${++waits.current}`;
        overlay.toast(`${doing}. Waiting for ${nameRef.current}…`, { topic, durationMs: TOAST_MAX_MS });
        return () => overlay.dismissTopic(topic);
      },
      onUndoStart: (id) => overlay.undoStarting(id),
      projectMark: () => markProject(storeRef.current!),
      // A slow link answers long after the press, and a press that shows nothing reads as one that was lost.
      onDawWait: (_label, id) => {
        overlay.undoWaiting(id);
        // The longest a toast stays: the check and the undo together can take most of a minute, and it is dismissed when they end.
        overlay.toast(`Undoing. Waiting for ${nameRef.current}…`, { topic: 'undo-waiting', durationMs: TOAST_MAX_MS });
        return () => overlay.dismissTopic('undo-waiting');
      },
    }),
  );
  const [createdStore] = useState(() =>
    createStudioStore({
      registry: createSlots(manuscript, bookmarks),
      keyed: createKeyedSlots(manuscript),
      subscribe: createHostEvents({
        subscribeJobEnded: system.subscribeJobEnded,
        subscribeRecordEnded: (handler) => dawRef.current.subscribeRecordEnded?.(handler) ?? (() => undefined),
        subscribeChapterSync: (handler) => chapterSync.subscribeChapterSync(handler),
      }),
      // The failure is recorded in the slot's `errors` for the page that reads it; a warning, because a slot that cannot be read is handled, not a crash.
      onError: (slot, error) => console.warn(`studio slot ${slot}:`, error),
    }),
  );
  const journal = provided ?? created;
  const store = providedStore ?? createdStore;
  storeRef.current = store;
  useEffect(() => store.start(), [store]);
  // The last chapter's writes wait while the store has not heard which project the host attached (see `sharedChapter.ts`).
  useEffect(
    () =>
      bindProjectGate({
        awaitingProject: () => store.awaitingProject(),
        project: () => store.project(),
        chapterIds: () => store.getState().slots.chapters?.map((chapter) => chapter.id),
        subscribe: store.subscribe,
      }),
    [store],
  );
  useEffect(
    () =>
      system.subscribeProjectAttach((state) => {
        if (!state.attached) return;
        store.reset();
        journal.clear();
      }),
    [system, store, journal],
  );
  return (
    <StudioContext.Provider value={journal}>
      <StoreContext.Provider value={store}>
        <StudioStoreProvider store={store}>{children}</StudioStoreProvider>
      </StoreContext.Provider>
    </StudioContext.Provider>
  );
}

export function useJournal(): Journal {
  const journal = useContext(StudioContext);
  if (!journal) throw new Error('useJournal needs a <StudioProvider> above it.');
  return journal;
}

/**
 * The app's journal, or one of its own where nothing provides it (a component mounted alone in a test), so a change made there is still one undoable
 * entry and never a bare host call.
 */
export function useJournalOrOwn(): Journal {
  const provided = useContext(StudioContext);
  const [own] = useState(() => (provided ? undefined : createJournal({ dawName: () => 'the DAW', dawLastAction: async () => 'unknown' })));
  return provided ?? own!;
}

/** The store, or null where no <StudioProvider> is above (a unit render of one component): a reader that can fall back to its own read uses this. */
export function useOptionalStoreHandle(): StudioStore<StudioRegistry> | null {
  return useContext(StoreContext);
}

/** The store itself, for a caller that asks a slot to load (`load('chapters')`); a page reads a slot with `useStudio`. */
export function useStoreHandle(): StudioStore<StudioRegistry> {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStoreHandle needs a <StudioProvider> above it.');
  return store;
}

const noSubscribe = () => () => undefined;

/** The store's generation (`StudioStore.generation`), which changes each time the store is emptied: a hook lists it to ask again for what it lost. 0 where there is no store. */
export function useStoreGeneration(store: StudioStore<StudioRegistry> | null): number {
  return useSyncExternalStore(
    store ? store.subscribe : noSubscribe,
    () => store?.generation() ?? 0,
    () => 0,
  );
}
