import { useEffect, useRef } from 'react';
import { useOverlay } from '../../overlay/OverlayProvider';
import { isolatedIfRtl } from '../../visibleText';

/** The one topic of the DAW's connection state: a newer word replaces the old one. */
const DAW_TOPIC = 'daw-connection';

/** What the narrator was last told, module-wide, so another page mounting while the DAW is still off does not tell them again. */
let told: string | null = null;

/** Forgets what was told (tests, so one test's toast does not count as already shown for the next). */
export function resetDawToast(): void {
  told = null;
}

/**
 * The DAW's connection state as a toast (#4060): `off` is the sentence for a DAW that is not answering (the connecting one from `useDawConnecting`, or "<name> not connected"), `null` is one that
 * answers. The toast is raised once for each change of the sentence, never for a heartbeat or a page change, and carries the one button that opens the dialog with the reasons. When the
 * DAW answers again after the narrator was told it was off, "<name> connected." says so once. Nothing is drawn in a page or its header, so the state's coming and going moves nothing.
 */
export function useDawToast(off: string | null, name: string, details: () => void): void {
  const overlay = useOverlay();
  const open = useRef(details);
  open.current = details;
  useEffect(() => {
    if (off === told) return;
    if (off !== null) overlay.toast(off, { topic: DAW_TOPIC, action: { label: 'Show details', onAction: () => open.current() } });
    else if (told !== null) overlay.toast(`${isolatedIfRtl(name)} connected.`, { topic: DAW_TOPIC });
    told = off;
  }, [off, name, overlay]);
}
