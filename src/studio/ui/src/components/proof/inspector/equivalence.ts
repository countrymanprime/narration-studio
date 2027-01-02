import { equivalencePair } from '../../../api/equivalenceWords';
import type { Journal } from '../../../studio/journal/createJournal';
import type { Finding, NarrationApi } from '../../../types';
import { addSameWords, type SameWordsApi } from '../../sameWords/sameWords';

/** What the equals button asks of the host. */
export type EquivalenceApi = SameWordsApi & Pick<NarrationApi, 'transcriptAddEquivalence'>;

/**
 * A Transcript Compare note that read one word as one or two other words that the host can write: the notes the host's transcript.OneWordMisread
 * accepts, so the button is never shown for a request that can only be refused.
 */
export function oneWordMisread(finding: Finding): boolean {
  return (
    finding.analyzer === 'transcript-compare' &&
    finding.category === 'transcript_discrepancy' &&
    finding.evidence?.kind === 'MISREAD' &&
    equivalencePair(finding.manuscript?.expected, finding.manuscript?.recorded)
  );
}

/**
 * Adds the note's word and what was heard for it; the note's decision is left as it was. A refusal usually means a re-check changed the
 * note, so `onReadAgain` has the page read its notes again.
 */
export async function addFromNote(journal: Journal, api: EquivalenceApi, finding: Finding, onReadAgain: () => void): Promise<void> {
  const words = { written: finding.manuscript?.expected ?? '', heard: finding.manuscript?.recorded ?? '' };
  let refused = false;
  await addSameWords(journal, api, finding.id, words, () =>
    api.transcriptAddEquivalence(finding.id).catch((error: unknown) => {
      refused = true;
      throw error;
    }),
  );
  if (refused) onReadAgain();
}
