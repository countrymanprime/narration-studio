import type { Gesture } from './gestures';
import type { KeyContext } from './targets';

/** One gesture as it reaches the router: the normalised gesture, the DOM target it happened on (for the target
 * guard, `targets.ts`) and how to consume it so nothing else also reacts (`isScrollKey`). */
export type GestureEvent = {
  gesture: Gesture;
  target: EventTarget | null;
  preventDefault: () => void;
  /** The key was held down and the system is repeating it (`KeyboardEvent.repeat`). The router runs it only for a command with `repeats`. Keyboard only. */
  repeat?: boolean;
  /** Whether something nearer the target already took the key (a list that walks its own rows with the arrows). Keyboard only. */
  consumed?: () => boolean;
  /** What the key met when it began (`watchKeyContext`): a popup that was still closing when it was pressed owns no key. Keyboard only; without it the router asks the page as it is. */
  context?: KeyContext;
  /**
   * The gesture as the document's capture phase sees it, before any control has acted on the key. The router offers it only to a command whose catalogue row says `beatsFocus`
   * (`takeKeys.ts`); if no command claims it, the same key arrives again in the bubble phase as before (without `early`). Keyboard only.
   */
  early?: boolean;
  /** Whether the key would insert text (a single character, no Ctrl, Alt or Meta; Space does, Enter and F8 do not). Keyboard only: a device gesture types nothing. */
  types?: boolean;
  /** Takes the key from everything after the router: nothing else in the page sees it, and its key up is swallowed too, so a button does not press on it. `early` gestures only. */
  stop?: () => void;
};

/**
 * A device the router can listen to (Solution Detail, docs/architecture/studio-shell-and-registries.md): one method, `subscribe`, returning its
 * own unsubscribe. The router depends only on this interface, never on a concrete device, so a test drives a fake
 * source and `KeyboardSource` is one implementation among others (`MidiSource`, `HidSource`, later phases).
 */
export type InputSource = {
  subscribe(onGesture: (event: GestureEvent) => void): () => void;
};
