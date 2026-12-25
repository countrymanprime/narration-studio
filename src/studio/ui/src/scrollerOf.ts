const scrolls = (element: Element): boolean => {
  const { overflowY } = getComputedStyle(element);
  return (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') && element.scrollHeight > element.clientHeight + 1;
};

/** The nearest ancestor that scrolls vertically (the page's main area), or the window. */
export function scrollerOf(element: Element): HTMLElement | Window {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (scrolls(parent)) return parent;
  }
  return window;
}
