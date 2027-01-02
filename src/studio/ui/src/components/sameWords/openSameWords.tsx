import { overlay } from '../../overlay/overlayService';
import { SameWordsList } from './SameWordsDialog';

export const SAME_WORDS_TITLE = 'Words treated as the same';

/** The one list, opened from Proof's notes, Settings and the jump menu (#2808). */
export function openSameWords(): void {
  overlay.open({
    kind: 'dialog',
    title: SAME_WORDS_TITLE,
    dismissOnOutsidePress: true,
    render: ({ close }) => <SameWordsList close={close} />,
  });
}
