import type { KeyboardEvent } from 'react';
import { answeredFromBox } from './dialogClosed';

/** Not a held Enter, nor the one that ends an input method's word (229: what some send without saying they are composing, as `KeyboardSource` checks). */
export const isOwnEnter = (event: KeyboardEvent): boolean => !event.repeat && !event.nativeEvent?.isComposing && event.keyCode !== 229;

/**
 * Enter in a single-line box does what that box's Save does (#3495, council on #4529). A held Enter and the Enter that ends an input method's word do nothing,
 * and Enter with a modifier is left to the page's commands. Only for a Save that stores: never one that sends, starts or deletes.
 */
export const enterKey = (onEnter: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  event.preventDefault();
  if (!isOwnEnter(event)) return;
  if (event.target instanceof Element && event.target.closest('[role="dialog"], [role="alertdialog"]')) answeredFromBox();
  onEnter();
};
