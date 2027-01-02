import { useCallback, useEffect, useRef, useState } from 'react';
import { listAudioOutputs, type OutputListing } from '../../voicesamples/audioOutputs';

export type DeviceListing = { phase: 'loading' } | ({ phase: 'ready' } & OutputListing);

/** How often the list is read again while the saved output is missing, so a speaker plugged back in is found without a press. */
export const RECHECK_MS = 5000;

/**
 * This computer's outputs, read when the page that draws the picker opens, when the window gets focus, when the computer says one came or went, and every
 * `RECHECK_MS` while `saved` (an output's name, '' when none) is not in the list. The reads say nothing of their own.
 */
export function useOutputDevices(saved = ''): DeviceListing {
  const [listing, setListing] = useState<DeviceListing>({ phase: 'loading' });
  // Only the newest read is shown: an older answer that arrives late would put back a list from before an output was plugged in (qa-breaker B4).
  const latest = useRef(0);
  const read = useCallback(() => {
    const mine = ++latest.current;
    void listAudioOutputs().then((result) => {
      if (mine === latest.current) setListing({ phase: 'ready', ...result });
    });
  }, []);
  useEffect(() => {
    read();
    const devices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    window.addEventListener('focus', read);
    devices?.addEventListener?.('devicechange', read);
    return () => {
      window.removeEventListener('focus', read);
      devices?.removeEventListener?.('devicechange', read);
    };
  }, [read]);
  const missing = saved !== '' && listing.phase === 'ready' && !(listing.status === 'ok' && listing.outputs.some((out) => out.label === saved));
  useEffect(() => {
    if (!missing) return;
    const timer = window.setInterval(read, RECHECK_MS);
    return () => window.clearInterval(timer);
  }, [missing, read]);
  return listing;
}
