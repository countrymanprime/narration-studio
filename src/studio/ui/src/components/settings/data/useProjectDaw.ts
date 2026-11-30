import { useEffect, useSyncExternalStore } from 'react';
import type { DawChoice } from '../../../api/contracts/daw';
import type { PortOf } from '../../../ports';
import { useDawState } from '../../../daw/useDawSession';
import { usePort } from '../../../ports/usePort';
import { onEngineChanged } from './engineSignal';

type Ports = { dawChoice: PortOf<'dawChoice'>; system: PortOf<'system'> };

/**
 * The one holder of the project's DAW choice, per API: every screen that names the project's tool reads this one copy, so the header chip, the Booth
 * and Settings cannot hold different answers (a read that failed for one mount is the failure for all). It reads while something is subscribed: on the
 * first subscriber, when "Record with" is changed here, when another project is attached and when the capability report changes. The newest answer
 * wins: a read that answers after a newer one is ignored. The host's answer to an accepted "Record with" is adopted at once and kept if the read
 * after it fails; a failed read keeps what was last read. A project attach forgets the previous project's choice until a read has succeeded, so
 * another project is never worded with the last one's tool. undefined until a read has succeeded.
 */
function createStore({ dawChoice, system }: Ports) {
  let choice: DawChoice | undefined;
  let newest = 0;
  const listeners = new Set<() => void>();
  let stop: (() => void) | undefined;
  let caps = -1;
  const set = (next: DawChoice | undefined) => {
    if (next === choice) return;
    choice = next;
    listeners.forEach((listener) => listener());
  };
  const read = () => {
    const mine = ++newest;
    void dawChoice.dawChoice().then(
      (next) => mine === newest && set(next),
      () => undefined,
    );
  };
  const start = () => {
    read();
    const stopEngine = onEngineChanged((accepted) => {
      // The accepted answer is newer than any read still on its way: the read below makes those older, and it keeps the accepted answer if it fails.
      if (accepted) set(accepted);
      read();
    });
    // A project switch changes the choice in place, without a remount: the new project's choice is read as soon as the host says it attached, and the last project's is not kept meanwhile.
    const stopAttach = system.subscribeProjectAttach(() => {
      newest += 1;
      set(undefined);
      read();
    });
    return () => {
      newest += 1;
      stopEngine();
      stopAttach();
    };
  };
  return {
    get: () => choice,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (listeners.size === 1) stop = start();
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          stop?.();
          stop = undefined;
        }
      };
    },
    /** The capability report changed (the DAW started or stopped answering): the choice's state moved with it. */
    capsChanged: (version: number) => {
      if (caps === version) return;
      const first = caps === -1;
      caps = version;
      if (!first && listeners.size > 0) read();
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
  const dawChoice = usePort('dawChoice');
  const system = usePort('system');
  const store = storeFor({ dawChoice, system });
  const capsVersion = useDawState((state) => state.capsVersion);
  useEffect(() => store.capsChanged(capsVersion), [store, capsVersion]);
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/**
 * The recording tool this project records with, by name (`DawChoice.daw`: "REAPER", "Audacity", "Built-in"), for the rows, sentences and the
 * header chip that are about one tool: the name of `useProjectDawChoice`. `fallback` stands in until a read has succeeded, and when no project is open.
 */
export function useProjectDaw(fallback: string): string {
  const choice = useProjectDawChoice();
  return (choice?.hasProject ? choice.daw : undefined) ?? fallback;
}
