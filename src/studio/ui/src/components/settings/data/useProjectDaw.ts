import { useEffect, useRef, useState } from 'react';
import type { DawChoice } from '../../../api/contracts/daw';
import { useDawState } from '../../../daw/useDawSession';
import { usePort } from '../../../ports/usePort';
import { onEngineChanged } from './engineSignal';

const nameOf = (choice: DawChoice) => (choice.hasProject ? choice.daw : undefined);

/**
 * The recording tool this project records with, by name (`DawChoice.daw`: "REAPER", "Audacity", "Built-in"), for the rows, sentences and the
 * header chip that are about one tool. It is read when the page opens, when "Record with" is changed here, when the capability report changes
 * (the DAW starts or stops answering) and when another project is attached, so a name never stays on the tool the project used to record
 * with. The newest answer wins: a read that answers after a newer one is ignored. The host's answer to an accepted "Record with" is adopted at
 * once and kept if the read after it fails; a failed read keeps what was last read. `fallback` stands in until a read has succeeded, and
 * when no project is open.
 */
export function useProjectDaw(fallback: string): string {
  const dawChoice = usePort('dawChoice');
  const system = usePort('system');
  const capsVersion = useDawState((state) => state.capsVersion);
  const [name, setName] = useState<string>();
  const newest = useRef(0);
  useEffect(() => {
    let live = true;
    const read = () => {
      const mine = ++newest.current;
      void dawChoice.dawChoice().then(
        (choice) => live && newest.current === mine && setName(nameOf(choice)),
        () => undefined,
      );
    };
    read();
    const stopEngine = onEngineChanged((accepted) => {
      // The accepted answer is newer than any read still on its way: the read below makes those older, and it keeps the accepted answer if it fails.
      if (accepted) setName(nameOf(accepted));
      read();
    });
    // A project switch changes the choice in place, without a remount: the new project's choice is read as soon as the host says it attached.
    const stopAttach = system.subscribeProjectAttach(read);
    return () => {
      live = false;
      stopEngine();
      stopAttach();
    };
  }, [dawChoice, system, capsVersion]);
  return name ?? fallback;
}
