import type { BaseUIEvent } from '@base-ui/react/types';
import type { KeyboardEvent } from 'react';

/** The elements whose Space went down with Ctrl, Alt or Meta held, until it comes up. */
const chordedSpace = new WeakSet<EventTarget>();

/**
 * Base UI presses a composite item (a menu item, a toolbar button) on the keydown of Space or Enter, whatever else is held, and hands the click the held
 * Ctrl, Alt and Meta. A chord with one of those held is the page's, not the item's: the Booth's Ctrl+Alt+Space (switch between Record and Cold read)
 * pressed with the chapter list open picked the highlighted chapter and, with the list closed by that press, switched the mode as if nothing had been
 * open ("Stop recording?" asked with a take running); with focus on a button of the engine panel it opened that button's dialog (#4195).
 * Give this to an item's `onKeyDown`: the item is left out of the press (`preventBaseUIHandler`), the key still reaches the page's router, which decides what
 * the chord does with a popup open. Space's own default (the page scrolling) is stopped as the library stops it for a press. Any other key, and Shift alone, is left alone.
 * Space is told by `key === ' '` on purpose: it mirrors Base UI's own check in `useButton`, not the router's `code`, so the two agree on what a press is.
 */
export function ignoreChordPress(event: BaseUIEvent<KeyboardEvent<HTMLElement>>): void {
  if (event.key !== ' ' && event.key !== 'Enter') return;
  const held = event.ctrlKey || event.altKey || event.metaKey;
  // A radio presses on Space's keyup, when Ctrl or Alt may already be up: the keydown says whether the press is a chord.
  let chord = held;
  if (event.key === ' ') {
    if (event.type === 'keyup') chord = chordedSpace.delete(event.currentTarget) || held;
    else if (held) chordedSpace.add(event.currentTarget);
    else chordedSpace.delete(event.currentTarget);
  }
  if (!chord) return;
  event.preventBaseUIHandler();
  event.preventDefault();
}
