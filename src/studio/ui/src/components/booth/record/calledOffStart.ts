import type { DawKind } from '../../../api/contracts/daw';
import type { DawClient } from '../../../ports/daw';
import { START_CALLED_OFF_SENT, startedCalledOffSentence } from '../toastSentences';
import { createHeldToast, type HeldOverlay } from '../useHeldToast';
import { PRESS_NOTE_TOPIC } from './pressLimits';

/**
 * The start the narrator called off that the DAW has and has not answered (#4355). It is held outside any page: the narrator can leave the
 * Booth meanwhile, its message stays until the answer, and a Booth opened again keeps Record busy.
 */
type CalledOff = {
  held: ReturnType<typeof createHeldToast>;
  kind: DawKind | undefined;
  stopping: boolean;
  off: () => void;
};
let out: CalledOff | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
export const subscribeCalledOff = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
export const calledOffOut = (): boolean => out !== null;
/** The DAW records the take that was called off: nothing takes the call-off back now. */
export const calledOffStopping = (): boolean => out?.stopping === true;

/** Says, again if it was said, that the start is called off or that its take is being stopped. */
export function sayCalledOffAgain(): void {
  if (!out) return;
  const text = out.stopping ? startedCalledOffSentence(out.kind) : START_CALLED_OFF_SENT(out.kind);
  out.held.toast(text, { topic: PRESS_NOTE_TOPIC, returns: true });
}

/** The DAW was seen recording the take that was called off. */
export function calledOffRecording(): void {
  if (!out || out.stopping) return;
  out.stopping = true;
  sayCalledOffAgain();
  changed();
}

export function callOffSentStart(overlay: HeldOverlay, daw: DawClient, kind: DawKind | undefined): void {
  if (!out) {
    const off = daw.subscribeTransport?.((transport) => {
      if (transport.recording) calledOffRecording();
    });
    const mine: CalledOff = { held: createHeldToast(overlay), kind, stopping: false, off: off ?? (() => undefined) };
    out = mine;
    // The take may have begun before the call-off: the transport only says changes.
    void daw.projectState().then(
      (state) => {
        if (out === mine && state.playState === 'recording') calledOffRecording();
      },
      () => undefined,
    );
  }
  sayCalledOffAgain();
  changed();
}

/** The start was answered, or the call-off taken back: the message goes, unless the outcome has already replaced it. */
export function endCalledOff(): void {
  if (!out) return;
  out.off();
  out.held.release(PRESS_NOTE_TOPIC);
  out = null;
  changed();
}
