import { gestureFromKeyboardEvent, serializeGesture, type Gesture } from './gestures';
import type { Keymap } from './keymap';

/** Keys that stay with what lies over the page. */
const STAYS = new Set(['Escape', 'Tab']);
/** How long after the layer is gone the page is ready for the key: its scope is popped and the keyboard is back. */
const HANDED_ON_MS = 50;

/**
 * For a layer that teaches a page's keys (the first-time guide): a key that does something on the page closes the layer (`onKey`) and then does
 * it. Esc and Tab stay with the layer; `keeps` says which others do. Returns the function that stops listening.
 */
export function handKeysToPage(keymap: Keymap, { keeps, onKey }: { keeps: (gesture: Gesture) => boolean; onKey: () => void }): () => void {
  const bound = new Set(Object.values(keymap).flatMap((gestures) => (gestures ?? []).map(serializeGesture)));
  const down = (event: KeyboardEvent) => {
    const gesture = gestureFromKeyboardEvent(event);
    if (event.repeat || STAYS.has(event.code) || !bound.has(serializeGesture(gesture)) || keeps(gesture)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const { key, code, altKey, ctrlKey, metaKey, shiftKey } = event;
    const press = { key, code, altKey, ctrlKey, metaKey, shiftKey, bubbles: true, cancelable: true };
    onKey();
    window.setTimeout(() => {
      const at = document.activeElement ?? document.body;
      at.dispatchEvent(new KeyboardEvent('keydown', press));
      at.dispatchEvent(new KeyboardEvent('keyup', press));
    }, HANDED_ON_MS);
  };
  window.addEventListener('keydown', down, true);
  return () => window.removeEventListener('keydown', down, true);
}
