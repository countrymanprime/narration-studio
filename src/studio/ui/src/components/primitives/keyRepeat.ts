import type { KeyboardEvent } from 'react';

/**
 * A held Enter or Space repeats keydown, and each repeat would press the button again as soon as it is free (a play would toggle with every repeat):
 * only the first press counts. `IconButton` runs it before the caller's own `onKeyDown` unless the button steps, zooms or scrolls and passes `repeats`; a `Button` that plays or previews passes it as its `onKeyDown` (`playPathsNeverWait.guard.test.ts` finds them by label and icon). A dialog's buttons do not: their repeat is `holdEnter`'s.
 */
export function ignoreKeyRepeat(event: KeyboardEvent<HTMLElement>): void {
  if (!event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
  event.preventDefault();
  // A Base UI composite item (a toolbar button) clicks on Space whether or not the default was prevented, so it is left out of the press too (#4197).
  // The flag `preventBaseUIHandler` sets, written directly: here the method may not be on the event yet (`IconButton` runs this before the handler it was handed).
  (event as { baseUIHandlerPrevented?: boolean }).baseUIHandlerPrevented = true;
}
