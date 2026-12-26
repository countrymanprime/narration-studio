import { useCallback, useEffect, type ReactNode } from 'react';
import { appAudioPlaying } from '../../playback/appAudio';
import { ConnectionResolveDialog } from './ConnectionResolveDialog';
import { DAW_CONNECT_GRACE_MS, useDawConnecting, useReopenOnBridgeProblem } from './useDawConnecting';
import { useDawStatus } from './useDawStatus';
import { connectSentence } from '../../studio/dawNames';
import { useDawToast } from './useDawToast';
import { useOpenOnce } from './useOpenOnce';

const noop = () => undefined;

export interface DawConnectionOptions {
  /** What still works while the DAW is off, said once in the dialog; named for the DAW the capability report gives. */
  stillWorks: (dawName: string) => string;
  /** How long after the DAW stops answering it is left alone before the dialog opens by itself, on top of the host's own "starting" (tests shorten it). */
  graceMs?: number;
  /** Told whenever the dialog opens or closes, for a page that holds another dialog while this one is up so two never stack. */
  onDialogOpen?: (open: boolean) => void;
}

export interface DawConnection {
  /** The DAW is not answering. */
  off: boolean;
  /** The not-connected dialog, or null: draw it once at the page's top, not in a header the page swaps while it loads. */
  dialog: ReactNode;
  /** The dialog is up. */
  dialogOpen: boolean;
}

/**
 * The DAW's state as the same toast, for a page that shows the state itself and has no not-connected dialog (Settings: its Recording & DAW card says it and starts the DAW).
 * The toast has no Show details there; a screen reader hears the drop and the return as on every other page (walkthrough B5 on #4186).
 */
export function useDawStateToast(graceMs = DAW_CONNECT_GRACE_MS): void {
  const daw = useDawStatus();
  const connecting = useDawConnecting(Boolean(daw.off), graceMs);
  useDawToast(daw.off ? (connecting.connecting ? connecting.label(daw.dawName) : connectSentence(daw.dawName)) : null, !connecting.connecting, null);
}

/**
 * The one DAW connection state and its two marks (#2823): the toast that says it (#4060) and the not-connected dialog. It reads the app's one DAW session
 * (`useDawStatus`), so every page that uses it shows the same state, a Check again on any of them is the read all of them show, and linking the
 * project file from the dialog (the app's one link action) makes every open page follow without a reload. The dialog opens by itself once per
 * connection loss, after the app has had its time to connect on its own, and then only from the toast's Show details.
 */
export function useDawConnection({ stillWorks, graceMs = DAW_CONNECT_GRACE_MS, onDialogOpen }: DawConnectionOptions): DawConnection {
  const daw = useDawStatus();
  const connecting = useDawConnecting(Boolean(daw.off), graceMs);
  const state = useOpenOnce(daw.off ? `reaper-off:${daw.dawName}` : null, connecting.connecting);
  // A new bridge problem opens it again unasked, so not over a running play either; the message still offers it.
  const { reopen } = state;
  const reopenUnasked = useCallback(() => {
    if (!appAudioPlaying()) reopen();
  }, [reopen]);
  useReopenOnBridgeProblem(daw.off ? reopenUnasked : noop);
  const dialogOpen = Boolean(daw.off) && state.open;
  useEffect(() => {
    onDialogOpen?.(dialogOpen);
  }, [dialogOpen, onDialogOpen]);
  // The state is a toast, not a chip: nothing is drawn in the page or its header, so the DAW dropping and answering again moves nothing (#4060).
  useDawToast(
    daw.off ? (connecting.connecting ? connecting.label(daw.dawName) : connectSentence(daw.dawName)) : null,
    !connecting.connecting,
    state.reopen,
    dialogOpen,
  );
  if (!daw.off) return { off: false, dialog: null, dialogOpen: false };
  return {
    off: true,
    dialogOpen,
    dialog: dialogOpen ? (
      <ConnectionResolveDialog
        variant="reaper-off"
        daw={daw.caps?.daw ?? 'none'}
        sentence={daw.off}
        stillWorks={stillWorks(daw.dawName)}
        checkedAt={daw.checkedAt}
        heardAt={daw.heardAt}
        readFailed={daw.readFailed}
        onCheckAgain={daw.retry}
        onCaps={daw.take}
        connectingTitle={connecting.connecting ? connecting.label(daw.dawName) : undefined}
        onClose={state.close}
      />
    ) : null,
  };
}
