import { plural } from '../../plural';
import type { LevelMatchUnchecked } from '../../api/contracts/cleanup';

/** What to say when there is nothing to change but not every item was judged; undefined when all were, so the track really is level. */
export function nothingChangedSentence({ unchecked = 0, silent = 0 }: LevelMatchUnchecked): string | undefined {
  // An item that changed needs a save; one turned all the way down is usually meant to be.
  if (unchecked > 0) return `No level was changed: ${plural(unchecked + silent, 'item')} could not be checked. Save the project in REAPER and try again.`;
  if (silent === 0) return undefined;
  return `No level was changed. ${plural(silent, 'item')} ${silent === 1 ? 'is turned all the way down and was left as it is' : 'are turned all the way down and were left as they are'}.`;
}

/** The line a question adds when some items will not be touched because they were not judged. */
export function leftOutSentence({ unchecked = 0, silent = 0 }: LevelMatchUnchecked): string | undefined {
  const count = unchecked + silent;
  if (count === 0) return undefined;
  return `${plural(count, 'more item')} could not be checked and ${count === 1 ? 'is left as it is' : 'are left as they are'}.`;
}
