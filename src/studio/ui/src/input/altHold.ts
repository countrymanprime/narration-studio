/**
 * Alt alone, held for `after` ms (#5144): not AltGr (which arrives as Ctrl+Alt or "AltGraph") and not a chord, which ends the wait, as does
 * letting go or the window losing focus. `onHeld` absent, nothing is waited for; a tapped Alt is still kept from the window's menu. Returns the
 * function that stops listening.
 */
export function listenForAltHold({ after, onHeld, onLetGo }: { after: number; onHeld?: () => void; onLetGo?: () => void }): () => void {
  let timer = 0;
  const stop = () => window.clearTimeout(timer);
  const letGo = () => {
    stop();
    onLetGo?.();
  };
  const down = (event: KeyboardEvent) => {
    if (event.key === 'Alt' && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
      // A tapped Alt would otherwise move the keyboard to the window's menu.
      event.preventDefault();
      if (!event.repeat && onHeld) {
        stop();
        timer = window.setTimeout(onHeld, after);
      }
      return;
    }
    stop();
  };
  const up = (event: KeyboardEvent) => {
    if (event.key !== 'Alt') return;
    event.preventDefault();
    letGo();
  };
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
  window.addEventListener('blur', letGo);
  return () => {
    stop();
    window.removeEventListener('keydown', down, true);
    window.removeEventListener('keyup', up, true);
    window.removeEventListener('blur', letGo);
  };
}
