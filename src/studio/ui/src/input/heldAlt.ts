import { serializeGesture, type Gesture } from './gestures';

// #5144: while the keys are shown by a held Alt, a shown key does what its label says with Alt still down (Alt+← is Word back, not the app's Back).
let shown: ReadonlySet<string> | null = null;

/** The gestures the labels on screen name, serialized, while Alt holds them up; `null` once they go. */
export function holdKeysUnderAlt(gestures: ReadonlySet<string> | null): void {
  shown = gestures;
}

/** The gesture the router should look up: without its Alt when that names a shown key. Any other chord is left as it was pressed. */
export function withoutHeldAlt(gesture: Gesture): Gesture {
  if (!shown || !gesture.modifiers.includes('Alt')) return gesture;
  const bare = { ...gesture, modifiers: gesture.modifiers.filter((modifier) => modifier !== 'Alt') };
  return shown.has(serializeGesture(bare)) ? bare : gesture;
}
