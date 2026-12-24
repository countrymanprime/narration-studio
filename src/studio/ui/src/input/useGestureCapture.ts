import { useEffect } from 'react';
import { gestureFromKeyboardEvent, type Gesture } from './gestures';
import { hidSource } from './HidSource';
import type { InputSource } from './InputSource';
import { midiSource } from './MidiSource';

// A modifier held alone never forms a gesture: waiting for a real
// key lets a narrator hold Ctrl while reaching for a chord without an early, meaningless "Control" capture.
const MODIFIER_CODES: ReadonlySet<string> = new Set([
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'OSLeft',
  'OSRight',
]);

const isBareEscape = (event: KeyboardEvent) => event.code === 'Escape' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;

/** Marks the recorder's own box, so its buttons can be pressed with the keys it would otherwise record. */
export const GESTURE_RECORDER_ATTRIBUTE = 'data-gesture-recorder';
/** Marks the button that opened the recorder, which still has the focus when it opens: Enter and Space pressed on it are recorded. */
export const GESTURE_OPENER_ATTRIBUTE = 'data-gesture-opener';

// The keys a keyboard needs to use the page while a recorder is open (#4232): Tab and Shift+Tab move the focus and are never
// recorded, a text box takes what is typed in it, and a bare Enter or Space on a focused control presses it, unless that
// control is the one that opened the recorder.
function isForThePage(event: KeyboardEvent): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  if (event.code !== 'Escape' && event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return true;
  if (event.code === 'Tab') return true;
  if (event.shiftKey || !['Enter', 'NumpadEnter', 'Space'].includes(event.code)) return false;
  if (!(event.target instanceof Element)) return false;
  const control = event.target.closest('button, a[href], input, select, textarea, summary, [role="button"]');
  return control !== null && !control.hasAttribute(GESTURE_OPENER_ATTRIBUTE);
}

/**
 * The recorder's "press a key or a pedal" step (a keyboard-type pedal presents as a keyboard, so this alone covers
 * it; MIDI and HID add their own capture below). Lives in
 * `src/input/` and listens on the capture phase, so `listenerGuard.test.ts`'s scan stays clean (docs/architecture/studio-shell-and-registries.md: a command
 * listener stays out of `src/components/`) and so the press never also reaches a bound command underneath the
 * recorder (Escape cancels the recorder instead of running `help.shortcuts`, say).
 *
 * It also learns MIDI, subscribing to the same `midiSource` singleton the router does. There is no DOM
 * propagation to swallow a MIDI press the way `stopPropagation` does for a key, so `midiSource` itself resolves the
 * race: this subscription starts only while the recorder is open, later than the router's, so it is offered a press
 * first and its `preventDefault()` below stops the router from also running whatever command that gesture already
 * happens to be bound to.
 *
 * The same for `hidSource`. A device must already be paired (`requestHidDevice`, from a future "Connect a
 * pedal" button) before the recorder can learn a press from it - opening the recorder itself grants no new device
 * access, since WebHID's `requestDevice()` needs its own user gesture, not this one.
 */
export function useGestureCapture(
  active: boolean,
  onCapture: (gesture: Gesture) => void,
  onCancel: () => void,
  target: Pick<Document, 'addEventListener' | 'removeEventListener'> = document,
  midi: InputSource = midiSource,
  hid: InputSource = hidSource,
): void {
  useEffect(() => {
    if (!active) return undefined;
    const onKeyDown = (event: Event) => {
      const keyboardEvent = event as KeyboardEvent;
      if (keyboardEvent.repeat || MODIFIER_CODES.has(keyboardEvent.code) || isForThePage(keyboardEvent)) return;
      keyboardEvent.preventDefault();
      keyboardEvent.stopPropagation();
      if (isBareEscape(keyboardEvent)) {
        onCancel();
        return;
      }
      onCapture(gestureFromKeyboardEvent(keyboardEvent));
    };
    target.addEventListener('keydown', onKeyDown, true);
    const learn = (event: { gesture: Gesture; preventDefault: () => void }) => {
      event.preventDefault();
      onCapture(event.gesture);
    };
    const unsubscribeMidi = midi.subscribe(learn);
    const unsubscribeHid = hid.subscribe(learn);
    return () => {
      target.removeEventListener('keydown', onKeyDown, true);
      unsubscribeMidi();
      unsubscribeHid();
    };
  }, [active, onCapture, onCancel, target, midi, hid]);
}
