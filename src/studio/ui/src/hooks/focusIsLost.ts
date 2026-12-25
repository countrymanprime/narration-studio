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
  const release = () => {
    // The window losing focus blurs the control too, and gives it back with the window: it still holds the keys then.
    if (document.activeElement === element) return;
    element.removeAttribute('data-owns-keys');
    element.removeEventListener('blur', release);
  };
  element.addEventListener('blur', release);
  element.focus();
}
