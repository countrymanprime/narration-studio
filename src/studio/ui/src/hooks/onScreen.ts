/** Whether any of `el` can be seen: not scrolled out of the window, nor under the header or the key bar. Where nothing is laid out it counts as seen. */
export function onScreen(el: Element | null): boolean {
  if (!el) return false;
  if (typeof document.elementFromPoint !== 'function') return true;
  const box = el.getBoundingClientRect();
  const top = Math.max(box.top, 0);
  const bottom = Math.min(box.bottom, window.innerHeight);
  if (bottom <= top) return false;
  return el.contains(document.elementFromPoint(box.left + box.width / 2, (top + bottom) / 2));
}
