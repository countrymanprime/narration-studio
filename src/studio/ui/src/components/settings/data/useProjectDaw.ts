import { useEffect, useSyncExternalStore } from 'react';
import type { DawChoice, DawKind } from '../../../api/contracts/daw';
import type { PortOf } from '../../../ports';
import { useDawState } from '../../../daw/useDawSession';
import { usePort } from '../../../ports/usePort';
import { apiErrorMessage } from '../../../api/errorMessage';
import { currentProjectEpoch, onEngineChanged, projectChanged } from './engineSignal';

type Ports = { dawChoice: PortOf<'dawChoice'>; system: PortOf<'system'> };

/**
 * The one holder of the project's DAW choice, per API: every screen that names the project's tool reads this one copy, so the header chip, the Booth
 * and Settings cannot hold different answers (a read that failed for one mount is the failure for all). It reads while something is subscribed: on the
 * first subscriber, when "Record with" is changed here, when another project is attached and when the capability report changes. The newest answer
 * wins: a read that answers after a newer one is ignored. The host's answer to an accepted "Record with" is adopted at once and kept if the read
 * after it fails; a failed read keeps what was last read. A project attach forgets the previous project's choice until a read has succeeded, so
 * another project is never worded with the last one's tool. undefined until a read has succeeded.
 */
type Held = { choice: DawChoice | undefined; error: string | undefined };

function createStore({ dawChoice, system }: Ports) {
  let held: Held = { choice: undefined, error: undefined };
  let newest = 0;
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  let caps = -1;
  const hold = (next: Held) => {
    if (next.choice === held.choice && next.error === held.error) return;
    held = next;
    listeners.forEach((listener) => listener());
  };
  const set = (next: DawChoice | undefined) => hold({ choice: next, error: undefined });
  /** Reads the choice; resolves with the answer (undefined when the read failed), whether or not a newer read has made it stale. */
  const read = (): Promise<DawChoice | undefined> => {
    const mine = ++newest;
    return dawChoice.dawChoice().then(
      (next) => {
        if (mine === newest) set(next);
        return next;
      },
      (failure: unknown) => {
        // A failed read keeps what was last read and says why, for the screens that show the failure (Settings' Record with card).
        if (mine === newest) hold({ choice: held.choice, error: `How this project records could not be read: ${apiErrorMessage(failure)}` });
        return undefined;
      },
    );
  };
  const start = () => {
    void read();
    const stopEngine = onEngineChanged((accepted) => {
      // The accepted answer is newer than any read still on its way: the read below makes those older, and it keeps the accepted answer if it fails.
      if (accepted) set(accepted);
      void read();
    });
    // A project switch changes the choice in place, without a remount: the new project's choice is read as soon as the host says it attached, and the last project's is not kept meanwhile.
    const stopAttach = system.subscribeProjectAttach(() => {
      projectChanged();
      set(undefined);
      void read();
    });
    return () => {
      newest += 1;
      stopEngine();
      stopAttach();
    };
  };
  return {
    get: () => held,
    reread: read,
    /** A project file was linked here (the host said so, with the file's name when it gave one): the held choice moves on from "not linked" at once, and the read after it, whatever it says, overwrites. An answer that belongs to a project attached before is not held for the attached project, which is read again instead. */
    markLinked: (file: string | undefined, began: number) => {
      // Nobody listens (the last reader left and the held choice was cleared): nothing to hold, nothing to read.
      if (listeners.size === 0) return;
      // The host links the project that is open when its picker closes, which may not be the one the link began under: the held choice is not guessed for the
      // project attached since, but it is read again.
      if (began !== currentProjectEpoch()) {
        void read();
        return;
      }
      const current = held.choice;
      // Linked and answering is `connected`; linked and not answering is `linked` (this contract's word for it). `connected` is a defence: the host's choice reports a reachable linked project
      // as `connected` on its own read, and a project that was `not_linked` is not reachable in practice. A project already linked takes the file the host returned.
      if (current?.state === 'not_linked')
        hold({ choice: { ...current, state: current.reachable ? 'connected' : 'linked', linkedFile: file ?? null }, error: held.error });
      else if (current && file !== undefined && current.linkedFile !== file) hold({ choice: { ...current, linkedFile: file }, error: held.error });
      void read();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (listeners.size === 1) stop = start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = undefined;
          // Nothing is listening for the project's changes any more, so what was held may be another project's by the next subscriber.
          caps = -1;
          held = { choice: undefined, error: undefined };
        }
      };
    },
    /** The capability report changed (the DAW started or stopped answering): the choice's state moved with it. */
    capsChanged: (version: number) => {
      if (caps === version) return;
      const first = caps === -1;
      caps = version;
      if (!first && listeners.size > 0) void read();
    },
  };
}

const stores = new WeakMap<object, ReturnType<typeof createStore>>();
function storeFor(ports: Ports) {
  let store = stores.get(ports.dawChoice);
  if (!store) {
    store = createStore(ports);
    stores.set(ports.dawChoice, store);
  }
  return store;
}

/**
 * The project's DAW choice (`dawChoice`), from the one holder above: the header chip, the Booth's setup chip and Settings' rows and sentences read the same
 * answer. undefined until a read has succeeded.
 */
export function useProjectDawChoice(): DawChoice | undefined {
  return useProjectDawChoiceState().choice;
}

/**
 * The same holder, with the reason the last read failed (kept until one succeeds) and `reread`, which asks the host now and resolves with the answer,
 * undefined when it failed: Settings' Record with card and the connect dialog read again on their own events (Test connection, a check, a link).
 */
export function useProjectDawChoiceState(): { choice: DawChoice | undefined; error: string | undefined; reread: () => Promise<DawChoice | undefined> } {
  const dawChoice = usePort('dawChoice');
  const system = usePort('system');
  const store = storeFor({ dawChoice, system });
  const capsVersion = useDawState((state) => state.capsVersion);
  useEffect(() => store.capsChanged(capsVersion), [store, capsVersion]);
  const { choice, error } = useSyncExternalStore(store.subscribe, store.get, store.get);
  return { choice, error, reread: store.reread };
}

/**
 * The recording tool this project records with, by name (`DawChoice.daw`: "REAPER", "Audacity", "Built-in"), for the rows, sentences and the
 * header chip that are about one tool: the name of `useProjectDawChoice`. `fallback` stands in until a read has succeeded, and when no project is open.
 */
export function useProjectDaw<F extends string>(fallback: F): DawKind | F {
  const choice = useProjectDawChoice();
  return (choice?.hasProject ? choice.daw : undefined) ?? fallback;
}

/** Tells the one holder that a project file was linked (call it when the host's link answered `linked`); nothing happens when no screen is listening. */
export function noteProjectLinked(port: PortOf<'dawChoice'>, began: number, path?: string): void {
  stores.get(port)?.markLinked(path === undefined ? undefined : (path.split(/[\\/]/).pop() ?? path), began);
}
