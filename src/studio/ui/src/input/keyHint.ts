import { useSyncExternalStore } from 'react';

// A key label as data (#5144): what the keys are, the words, and where `KeysLayer` draws it. The Booth, Script, Editing and Proof build theirs
// from the narrator's keymap.

/** One label: the keys, then what they do. Keys are named as `KeyCap` knows them ("↑", "Esc", "Right-click", "Space"). */
export interface KeyHintItem {
  keys: string[];
  /** The other ways to the same action (the Booth's Record / stop is also Enter and the numpad's Enter): drawn after the keys, each behind "or". */
  also?: string[][];
  label: string;
  id?: string;
  /** The keys do nothing in the page's present state (the Booth's voice keys in a cold read): its words are struck through (a lowered opacity fails the contrast rule), still listed. */
  off?: boolean;
  /** Why it does nothing now: the hint's tooltip and what a screen reader adds after it. */
  offReason?: string;
  /** For a page that shows its keys where they act (#5144, `KeysLayer`), not in a strip: where this label goes. */
  place?: 'line' | 'top' | 'bottom' | 'button' | 'beside' | 'keys';
  /** A label in two lines, the keys above the words, for a button among close neighbours. */
  stacked?: boolean;
  /** Labels of one group take a fixed two-row pattern over their buttons; `actions` are all at `target` or all at `fallback`. */
  group?: 'actions' | 'words';
  /** A label about several controls at once (the two chapter arrows): it points between all that `target` finds. */
  span?: boolean;
  /** Drawn only while nothing this selector finds is in the window (a button, a row that has its own label then). */
  unless?: string;
  /** Where the label finds no room by what it acts on, it stands in the bottom group instead: the key is always named somewhere. */
  spill?: boolean;
  /** Drawn only while the keyboard is on something this selector matches: the key acts only there. */
  focus?: string;
  /** For `beside`: the row stands left of its control, not right of it. */
  before?: boolean;
  /** Where the label goes when `target` has no room for its whole group. */
  fallback?: string;
  /** On such a page, the button this key presses, as a selector: the label stands over it while it is on screen. */
  target?: string;
  /** The hint is listed first, in the document and on the screen, so it keeps the first row when the strip wraps (the Booth's Exit). */
  pin?: boolean;
  /**
   * What stands in this hint's place while the keyboard is on a control of that kind (its `data-key-strip`), whose own keys these are (#4833):
   * other keys and words, or `null` for nothing. A hint with no `keys` of its own is drawn only while something stands in its place.
   */
  held?: Partial<Record<KeyStrip, { keys: string[]; label: string; place?: 'keys' } | null>>;
}

/** A control that takes keys the strip otherwise gives to the page: Proof's window, one of its handles, Editing's waveform, a handle of its range. */
export type KeyStrip = 'window' | 'window-edge' | 'waveform' | 'range-edge';

const onFocusMove = (changed: () => void) => {
  document.addEventListener('focusin', changed);
  document.addEventListener('focusout', changed);
  return () => {
    document.removeEventListener('focusin', changed);
    document.removeEventListener('focusout', changed);
  };
};
const keyStrip = () => document.activeElement?.getAttribute('data-key-strip') as KeyStrip | null | undefined;

/** The hint as it reads now: itself, or what stands in its place for the control that has the keyboard. */
function asHeld(hint: KeyHintItem, strip: KeyStrip | null | undefined): KeyHintItem[] {
  const held = strip ? hint.held?.[strip] : undefined;
  if (held === null) return [];
  // Where its words change, it is no longer about the button it names: it goes to the foot, into the group where the page says so.
  const foot = held?.place ?? (hint.place === 'keys' ? 'keys' : 'bottom');
  if (held) return [{ label: held.label, keys: held.keys, id: hint.id, ...(hint.place ? { place: foot } : {}) }];
  return hint.keys.length > 0 ? [hint] : [];
}

/** The labels as they read for the control that has the keyboard now (`KeyHintItem.held`), drawn again when it moves. */
export function useHeldHints(hints: readonly KeyHintItem[]): KeyHintItem[] {
  const strip = useSyncExternalStore(onFocusMove, keyStrip, () => null);
  return hints.flatMap((hint) => asHeld(hint, strip));
}
