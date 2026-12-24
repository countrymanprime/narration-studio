import { takeKeyChords } from '../../../input/hints';
import { defaultKeymap, type Keymap } from '../../../input/keymap';
import { KeyHint } from '../../primitives/KeyHint';

/**
 * "Still starts or stops the take", drawn in a picker a take key beats (Text settings, Record options): the keys are the narrator's own (`reading.toggle`), so a
 * rebound key shows, and a screen reader hears them as the footer's hint says them. A plain Enter and Num Enter are the picker's there (#4339), so they are not named.
 */
export function TakeKeyHint({ keymap = defaultKeymap() }: { keymap?: Keymap }) {
  const takes = (keymap['reading.toggle'] ?? []).filter(
    (each) => !(each.source === 'keyboard' && (each.code === 'Enter' || each.code === 'NumpadEnter') && each.modifiers.length === 0),
  );
  const [first, ...also] = takeKeyChords({ ...keymap, 'reading.toggle': takes });
  if (!first) return null;
  return <KeyHint keys={first} also={also.length > 0 ? also : undefined} action="Still starts or stops the take" />;
}
