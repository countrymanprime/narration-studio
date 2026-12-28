import { NARRATION_PICK } from '../../api/contracts/storyBible';
import type { AskedFocus } from '../../hooks/focusIsLost';
import { overlay } from '../../overlay/overlayService';
import type { Journal } from '../../studio/journal/createJournal';
import type { GuideDialogueCue } from '../../types';
import { isPlainNarration } from './dialogueCues.selectors';

/** The reading text of the page on screen: the Booth's, or the Script reader's scroller. */
const readingText = () =>
  document.querySelector<HTMLElement>('[data-booth-text]') ?? document.querySelector<HTMLElement>('[data-reader]')?.parentElement ?? null;

/**
 * A plain line set to narration loses its chip, so the change is said, with its Undo, and the keyboard the chip had goes to the reading
 * text (#4257). Any other choice keeps a chip that says it, and nothing is done. `ask` is taken at the press (`askFocus`), so a
 * narrator who has gone on meanwhile keeps the keyboard where they put it.
 */
export function offerPlainNarrationUndo(journal: Pick<Journal, 'undo'>, cue: GuideDialogueCue | undefined, pick: string, entry: number, ask: AskedFocus) {
  if (pick !== NARRATION_PICK || !cue || !isPlainNarration({ ...cue, speaker_source: 'narration' })) return ask.cancel();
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
      ask.give(readingText, { quiet: true });
      ask.cancel();
    }),
  );
}
