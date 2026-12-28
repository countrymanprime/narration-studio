/**
 * Hears Tab and Shift+Tab ahead of the move they make, so a caller can set where that move starts from. It runs no command: the browser moves
 * the keyboard as it would.
 */
export function onTab(run: () => void): () => void {
  const heard = (event: KeyboardEvent) => {
    if (event.key === 'Tab' && !event.ctrlKey && !event.altKey && !event.metaKey) run();
  };
  document.addEventListener('keydown', heard, true);
  return () => document.removeEventListener('keydown', heard, true);
}
