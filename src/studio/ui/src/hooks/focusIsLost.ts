/** Whether focus has fallen to the page: the control that had it was removed or switched off, so a page's single keys would take the next press. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}

/**
 * Focuses a stand-in for a control that has gone, on a page where a letter saves a decision: until focus leaves it, it holds the page's keys
 * (`data-owns-keys`), so the next letter typed without aiming does nothing. Where the narrator puts focus themselves, the keys work as before.
 */
export function focusHoldingKeys(element: HTMLElement | null | undefined): void {
  if (!element) return;
  element.setAttribute('data-owns-keys', '');
  element.addEventListener('blur', () => element.removeAttribute('data-owns-keys'), { once: true });
  element.focus();
}
