import { NARRATION_PICK } from '../../api/contracts/storyBible';
import { overlay } from '../../overlay/overlayService';
import type { Journal } from '../../studio/journal/createJournal';
import type { GuideDialogueCue } from '../../types';
import { isPlainNarration } from './dialogueCues.selectors';

/** The reading text of the page on screen: the Booth's, or the Script reader's scroller. */
const readingText = () =>
  document.querySelector<HTMLElement>('[data-booth-text]') ?? document.querySelector<HTMLElement>('[data-reader]')?.parentElement ?? null;

/**
 * A plain line set to narration loses its chip, so the change is said, with its Undo, and the keyboard the chip had goes to the reading
 * text (#4257). Any other choice keeps a chip that says it, and nothing is done.
 */
export function offerPlainNarrationUndo(journal: Pick<Journal, 'undo'>, cue: GuideDialogueCue | undefined, pick: string, entry: number) {
  if (pick !== NARRATION_PICK || !cue || !isPlainNarration({ ...cue, speaker_source: 'narration' })) return;
  overlay.toastUndo(
    'Set to narration.',
    async () => {
      const undone = await journal.undo(entry);
      return undone.ok ? { ok: true as const } : undone;
    },
    { entry },
  );
  // Once the page has drawn the line without its chip.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      // No ring: the narrator did not move there, and on the reading it would stay through a take.
      const options: FocusOptions & { focusVisible?: boolean } = { preventScroll: true, focusVisible: false };
      if (document.activeElement === document.body) readingText()?.focus(options);
    }),
  );
}
