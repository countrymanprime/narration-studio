import { gestureFromKeyboardEvent } from './gestures';
import type { GestureEvent, InputSource } from './InputSource';
import { keyContextOf, watchKeyContext } from './targets';

/**
 * The Must input source (Solution Detail): a `keydown` listener on `document`, normalising modifiers through
 * `gestureFromKeyboardEvent`. Many USB footswitches present as keyboards, so this alone covers them. A held key's repeats
 * are passed on marked `repeat`, and the router runs one only for a command whose catalogue row says `repeats` (the keys that
 * step through the text); every other command is press-only, so a held key fires it once, the same as every listener it replaces.
 *
 * It listens twice for a key down. The capture phase offers the key to the router first (`early`, with a `stop()` that keeps it from every control, `catalog` rows with `beatsFocus`), because a control
 * that is focused has acted on a key by the time the bubble phase delivers it (a trigger has opened, a list has picked a row). The bubble phase is the router's ordinary pass, for the keys nothing claimed.
 *
 * A plain factory rather than a class, like the rest of `src/input/` (a target is injectable for tests, defaulting
 * to the real `document`).
 */
export function createKeyboardSource(target: Pick<Document, 'addEventListener' | 'removeEventListener'> = document): InputSource {
  return {
    subscribe(onGesture: (event: GestureEvent) => void): () => void {
      watchKeyContext();
      // The codes whose key up a `stop()` took the key down of: the key up is swallowed too (a native button and a Base UI item press on it, not on the key down).
      const swallowUp = new Set<string>();
      const gestureOf = (keyboardEvent: KeyboardEvent): GestureEvent => ({
        gesture: gestureFromKeyboardEvent(keyboardEvent),
        repeat: keyboardEvent.repeat,
        target: keyboardEvent.target,
        timeStamp: keyboardEvent.timeStamp,
        preventDefault: () => keyboardEvent.preventDefault(),
        consumed: () => keyboardEvent.defaultPrevented,
        ...(keyContextOf(keyboardEvent) ? { context: keyContextOf(keyboardEvent)! } : {}),
      });
      const onKeyDownEarly = (event: Event) => {
        const keyboardEvent = event as KeyboardEvent;
        // A key that is part of composing text (an IME's own Enter and Space) is the composition's, never a command's.
        if (keyboardEvent.isComposing || keyboardEvent.keyCode === 229) return;
        onGesture({
          ...gestureOf(keyboardEvent),
          early: true,
          stop: () => {
            keyboardEvent.preventDefault();
            keyboardEvent.stopImmediatePropagation();
            swallowUp.add(keyboardEvent.code);
          },
        });
      };
      const onKeyDown = (event: Event) => onGesture(gestureOf(event as KeyboardEvent));
      const onKeyUp = (event: Event) => {
        const keyboardEvent = event as KeyboardEvent;
        if (!swallowUp.delete(keyboardEvent.code)) return;
        keyboardEvent.preventDefault();
        keyboardEvent.stopImmediatePropagation();
      };
      // A key up that never comes (the window lost focus while a claimed key was held) must not cancel the next, unclaimed press of that key.
      const forgetHeld = () => swallowUp.clear();
      const onVisibility = () => {
        if (typeof document !== 'undefined' && document.hidden) forgetHeld();
      };
      target.addEventListener('keydown', onKeyDownEarly, true);
      target.addEventListener('keydown', onKeyDown);
      target.addEventListener('keyup', onKeyUp, true);
      if (typeof window !== 'undefined') {
        window.addEventListener('blur', forgetHeld);
        document.addEventListener('visibilitychange', onVisibility);
      }
      return () => {
        if (typeof window !== 'undefined') {
          window.removeEventListener('blur', forgetHeld);
          document.removeEventListener('visibilitychange', onVisibility);
        }
        target.removeEventListener('keydown', onKeyDownEarly, true);
        target.removeEventListener('keydown', onKeyDown);
        target.removeEventListener('keyup', onKeyUp, true);
      };
    },
  };
}
