/** Asks for the menu of an element as a right-click at `at` would, for a key that opens it. False when something answered (the event was prevented). */
export function openContextMenu(el: Element, at: { left: number; bottom: number }): boolean {
  return el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: at.left, clientY: at.bottom }));
}
