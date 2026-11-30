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

/** Calls `listener` whenever the engine changed; returns the way to stop. */
export function onEngineChanged(listener: (accepted?: DawChoice) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
