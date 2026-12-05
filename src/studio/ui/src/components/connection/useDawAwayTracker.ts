import { useEffect } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import { useDawStatus } from './useDawStatus';
import { forgetOpenOnce } from './useOpenOnce';
import { noteAnswered, noteDropped } from './useDawToast';

/**
 * The part of the DAW's toast that has to outlive any one page (#4060): the app calls it once, so no page unmounting can strand the toast. When the DAW answers, wherever the narrator is, the toast about it being off
 * goes at once, and "<DAW> is connected." is said when the narrator was told it was off and a page that says the state is up. Only a positive answer counts: a DAW not heard from yet (no read, or the session stopped)
 * is not an answer. When it answers while none of the pages that say its state is mounted (Script, Settings, Story Bible and the Booth's own pages draw nothing about it), the dialog that opened by itself for the
 * earlier loss may open again for the next, so a page reached after a second loss still says why it is limited. When it is heard to be off again, a "connected" still waiting is dropped and one on screen goes
 * (`noteDropped`), with no page mounted too.
 */
export function useDawAwayTracker(): void {
  const overlay = useOverlay();
  const { off, caps, dawName } = useDawStatus();
  const answered = off === null && caps !== null;
  // A DAW heard to be off (a read that says so, not a session that has not read yet).
  const dropped = off !== null && caps !== null;
  useEffect(() => {
    if (answered && noteAnswered(overlay, dawName)) forgetOpenOnce('reaper-off:');
  }, [answered, dawName, overlay]);
  useEffect(() => {
    if (dropped) noteDropped(overlay);
  }, [dropped, overlay]);
}
