import { useDawConnection, type DawConnectionOptions } from './useDawConnection';

/**
 * The DAW connection state and its dialog together, for a page whose header is one tree (Proof, Pickups, Master): nothing draws while the DAW
 * answers, and the state is said as a toast (`useDawToast`), not drawn in the page. A page that swaps its header while it loads (Editing) calls
 * `useDawConnection` and puts the dialog at its top.
 */
export function DawConnectionChip(options: DawConnectionOptions) {
  return useDawConnection(options).dialog;
}
