/** Whether focus has fallen to the page: the control that had it was removed or switched off, so a page's single keys would take the next press. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.isConnected;
}
