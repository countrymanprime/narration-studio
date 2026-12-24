import { takeKeyChords } from '../../../input/hints';
import { defaultKeymap, type Keymap } from '../../../input/keymap';
import { KeyHint } from '../../primitives/KeyHint';

/**
 * "Still starts or stops the take", drawn in a popup that a take key beats (Text settings, Record options): the keys are the narrator's own (`reading.toggle`), so Num Enter and a
 * rebound key show, and a screen reader hears them as the footer's hint says them.
 */
export function TakeKeyHint({ keymap = defaultKeymap() }: { keymap?: Keymap }) {
  const [first, ...also] = takeKeyChords(keymap);
  if (!first) return null;
  return <KeyHint keys={first} also={also.length > 0 ? also : undefined} action="Still starts or stops the take" />;
}
