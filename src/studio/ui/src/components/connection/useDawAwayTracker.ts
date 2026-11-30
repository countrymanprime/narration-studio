import { useEffect } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import { useDawStatus } from './useDawStatus';
import { forgetOpenOnce } from './useOpenOnce';
import { noteAnswered } from './useDawToast';

/**
 * The part of the DAW's toast that has to outlive any one page (#4060): the app calls it once, so no page unmounting can strand the toast. When the DAW answers, wherever the narrator is, the
 * standing toast about it being off goes at once, and "<DAW> is connected." is said when the narrator was told it was off. When it answers while none of the pages that say its state
 * is mounted (Script, Settings, Story Bible and the Booth's own pages draw nothing about it), the dialog that opened by itself for the earlier loss may open again for the next, so a page
 * reached after a second loss still says why it is limited.
 */
export function useDawAwayTracker(): void {
  const overlay = useOverlay();
  const { off, dawName } = useDawStatus();
  useEffect(() => {
    if (off === null && noteAnswered(overlay, dawName)) forgetOpenOnce('reaper-off:');
  }, [off, dawName, overlay]);
}
