// The project's recorder was chosen in Settings. The "Record with" control keeps its own state, and rows that depend on it (Voice sample output)
// read the project's engine themselves, so this says when to read it again.
import type { DawChoice } from '../../../api/contracts/daw';

const listeners = new Set<(accepted?: DawChoice) => void>();

/**
 * Called after the narrator chose a recorder and the host accepted it. `accepted` is the host's answer to that choice, so a reader adopts it at once
 * and keeps it if the read it makes next fails.
 */
export function engineChanged(accepted?: DawChoice): void {
  for (const listener of [...listeners]) listener(accepted);
}

let projectEpoch = 0;

/** Which project is attached now, as a number that moves on every attach: an answer to something started under an earlier number is about another project. */
export const currentProjectEpoch = (): number => projectEpoch;

/** Another project was attached: a choice still being saved for the one before is not the new project's. */
export function projectChanged(): void {
  projectEpoch += 1;
}

/**
 * Starts a change of the project's recorder: call it before asking the host, and call the result with the host's answer. The answer is announced as
 * accepted unless another project was attached meanwhile, when only the change is announced (readers read the new project's choice themselves).
 */
export function engineChangeStarted(): (accepted: DawChoice) => void {
  const began = projectEpoch;
  return (accepted) => engineChanged(projectEpoch === began ? accepted : undefined);
}

/** Calls `listener` whenever the engine changed; returns the way to stop. */
export function onEngineChanged(listener: (accepted?: DawChoice) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
