import type { KeyboardEvent } from 'react';

/**
 * Enter in a single-line box does what that box's Save does (#3495, council on #4529). A held Enter and the Enter that ends an input method's word do nothing,
 * and Enter with a modifier is left to the page's commands. Only for a Save that stores: never one that sends, starts or deletes.
 */
export const enterKey = (onEnter: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (!event.repeat && !event.nativeEvent.isComposing) onEnter();
};
