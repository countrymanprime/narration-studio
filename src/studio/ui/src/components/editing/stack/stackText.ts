/** The words the stack controls use, one place so the dialog, the menu and the tests read the same sentences. */
export const STACK_TEXT = {
  unstack: 'Un-stack the takes',
  unstackGo: 'Put them back',
  /** The chip under a line whose later reads sit on the first read's spot. */
  stacked: 'Stacked',
} as const;

export const KEPT_REASON = 'A take is kept';
export const KEPT_UNSTACK = 'Undo the kept take first.';
export const NO_STACKED = 'There are no stacked takes to put back.';
export const CHECKING = 'Checking what the DAW can do.';
export const NO_ANSWER = 'Could not ask the DAW what it can do.';
export const AUDACITY_BACKUPS = 'Audacity makes this change in several edits, so it needs backups, and they are not available.';
