import { askFocus, type AskedFocus } from '../../../../hooks/focusIsLost';
import { handFocusAfterPress } from '../../../primitives/echoGuard';
import { openModalLayer, takesTypedText } from '../../../../input/targets';

// Undo of a decision brings its suggestion back a moment later, and the keyboard goes to it (#4620): to its Edit, so a second Enter decides nothing. Asked as
// the undo starts (the message's Undo, Ctrl+Z, History) and given by the list that draws the suggestion, under the one rule for a late focus (`askFocus`, #4685): only if the narrator has not
// moved on, and never out of a box being typed in.
let pending: { id: string; ask: AskedFocus } | undefined;

/** The second Enter, Space or click of the press on Undo is that press still arriving, not the narrator moving on. */
const ECHO_MS = 500;

export function askUndoFocus(id: string): void {
  pending?.ask.cancel();
  const asked = Date.now();
  const echo = (event: Event) =>
    Date.now() - asked < ECHO_MS && (event instanceof KeyboardEvent ? event.key === 'Enter' || event.key === ' ' : (event as MouseEvent).detail > 1);
  pending = { id, ask: askFocus({ press: 'mousedown', echo }) };
}

export function giveUndoFocus(list: HTMLElement | null): void {
  const row = [...(list?.querySelectorAll<HTMLElement>('[data-sug]') ?? [])].find((found) => found.dataset.sug === pending?.id);
  if (!pending || !row) return;
  // A dialog or panel over the list (History) keeps the keyboard: nothing behind it takes it.
  const modal = openModalLayer();
  if (!takesTypedText(document.activeElement) && (!modal || modal.contains(list))) {
    // Where the app itself leaves the keyboard after a decision counts as not moved on: the list, the message, and the entry's Edit once the list is empty.
    const given = pending.ask.give(() => row.querySelector<HTMLElement>('[data-sug-edit]'), {
      // The browser scrolls only when the Edit is out of view.
      scroll: true,
      also: (at) => list!.contains(at) || at.closest('[data-toast-region]') !== null || at.matches('[aria-label="Edit this entry"]'),
    });
    // A second Enter of the press on Undo presses nothing where the keyboard landed.
    if (given) handFocusAfterPress(given);
  }
  pending.ask.cancel();
  pending = undefined;
}
