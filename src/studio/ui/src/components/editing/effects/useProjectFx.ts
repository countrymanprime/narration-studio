import { useCallback } from 'react';
import type { DawFxState } from '../../../daw/dawSession';
import { useDawSession, useDawState } from '../../../daw/useDawSession';

export interface ProjectFxState extends DawFxState {
  /** Reads the DAW's FX again (the visible Check again). */
  checkAgain: () => Promise<void>;
}

/**
 * The FX on the linked DAW's tracks and master track (`workspaceProjectFx`, #2251 item 36), from the app's DAW session: read at app
 * start, when the DAW's capabilities change, when the window is focused again and on Check again, so the list is there before this tab
 * opens. A failed read keeps its sentence, and the last list with the time it was read.
 */
export function useProjectFx(): ProjectFxState {
  const session = useDawSession();
  const fx = useDawState((state) => state.fx);
  const checkAgain = useCallback(() => session.refreshFx(), [session]);
  return { ...fx, checkAgain };
}
