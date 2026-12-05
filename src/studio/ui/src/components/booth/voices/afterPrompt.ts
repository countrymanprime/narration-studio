import { closableLayerOpen } from '../../../input/targets';

/**
 * Runs `open` once `ms` have passed (the voice prompt that was pressed has left by then), unless Escape is pressed first: that is a change of mind, and the
 * dialog the press asked for does not open after it. Returns a function that cancels it.
 */
export function afterPrompt(open: () => void, ms: number): () => void {
  const cancel = (): void => {
    window.clearTimeout(timer);
    window.removeEventListener('keydown', onKey, true);
  };
  function onKey(event: KeyboardEvent): void {
    // A popup over the Booth takes this Escape (a take key closes it by sending one); the pending open goes on, and the next Escape is the change of mind.
    if (event.key !== 'Escape' || closableLayerOpen()) return;
    // The key is this cancel's: it must not also leave the Booth.
    event.preventDefault();
    event.stopPropagation();
    cancel();
  }
  window.addEventListener('keydown', onKey, true);
  const timer = window.setTimeout(() => {
    window.removeEventListener('keydown', onKey, true);
    open();
  }, ms);
  return cancel;
}
