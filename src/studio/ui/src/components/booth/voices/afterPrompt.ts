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
    if (event.key !== 'Escape') return;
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
