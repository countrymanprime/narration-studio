import { gestureFromKeyboardEvent, insertsText } from './gestures';
import { HeldKeys } from './heldKeys';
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
      // The keys whose key down a `stop()` took: their key up is swallowed too (a native button and a Base UI item press on it, not on the key down). `HeldKeys` lets every one go when the window loses focus or
      // the page is hidden, so a key up that never came does not cancel the next, unclaimed press of that key.
      const held = new HeldKeys({ onBlur: 'forget', onUp: () => {} });
      const gestureOf = (keyboardEvent: KeyboardEvent): GestureEvent => ({
        gesture: gestureFromKeyboardEvent(keyboardEvent),
        repeat: keyboardEvent.repeat,
        types: insertsText(keyboardEvent),
        target: keyboardEvent.target,
        preventDefault: () => keyboardEvent.preventDefault(),
        consumed: () => keyboardEvent.defaultPrevented,
        ...(keyContextOf(keyboardEvent) ? { context: keyContextOf(keyboardEvent)! } : {}),
      });
      const onKeyDownEarly = (event: Event) => {
        const keyboardEvent = event as KeyboardEvent;
        // A key that is part of composing text (an IME's own Enter and Space) is the composition's, never a command's.
        if (keyboardEvent.isComposing || keyboardEvent.keyCode === 229) return;
        // A fresh press of a key lets go of an entry its lost key up left: this press is judged on its own.
        if (!keyboardEvent.repeat) held.release(keyboardEvent.code);
        onGesture({
          ...gestureOf(keyboardEvent),
          early: true,
          stop: () => {
            keyboardEvent.preventDefault();
            keyboardEvent.stopImmediatePropagation();
            held.hold(keyboardEvent.code);
          },
        });
      };
      const onKeyDown = (event: Event) => {
        const keyboardEvent = event as KeyboardEvent;
        // As the capture pass: the Escape that drops an input method's candidate leaves nothing (#4023).
        if (keyboardEvent.isComposing || keyboardEvent.keyCode === 229) return;
        onGesture(gestureOf(keyboardEvent));
      };
      const onKeyUp = (event: Event) => {
        const keyboardEvent = event as KeyboardEvent;
        if (!held.isHeld(keyboardEvent.code)) return;
        held.release(keyboardEvent.code);
        keyboardEvent.preventDefault();
        keyboardEvent.stopImmediatePropagation();
      };
      target.addEventListener('keydown', onKeyDownEarly, true);
      target.addEventListener('keydown', onKeyDown);
      target.addEventListener('keyup', onKeyUp, true);
      // Added after the key up above, so that one sees a held key before `HeldKeys`' own key up lets it go.
      const detach = held.attach(
        () => {},
        () => {},
      );
      return () => {
        detach();
        target.removeEventListener('keydown', onKeyDownEarly, true);
        target.removeEventListener('keydown', onKeyDown);
        target.removeEventListener('keyup', onKeyUp, true);
      };
    },
  };
}
