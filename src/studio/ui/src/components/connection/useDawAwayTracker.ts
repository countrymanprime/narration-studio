import { useEffect } from 'react';
import { useDawStatus } from './useDawStatus';
import { forgetOpenOnce } from './useOpenOnce';
import { noteAnsweredWhileAway } from './useDawToast';

/**
 * The part of the DAW's toast that has to outlive any one page (#4060): the app calls it once. Script, Settings, Story Bible and the Booth's own pages say nothing about the
 * DAW, so when it answers again while none of the pages that do is mounted, the narrator was not there to see it. The toast's memory takes it as told, with no word, and the dialog
 * that opened by itself for the earlier loss may open again for the next, so a page reached after a second loss still says why it is limited.
 */
export function useDawAwayTracker(): void {
  const off = useDawStatus().off;
  useEffect(() => {
    if (off === null && noteAnsweredWhileAway()) forgetOpenOnce('reaper-off:');
  }, [off]);
}
