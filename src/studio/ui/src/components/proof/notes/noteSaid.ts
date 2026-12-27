import type { Finding } from '../../../api/contracts/findings';
import { noteRow } from './noteRows';

/** The type word written out, where the row shortens it. */
const TYPE_WORD: Partial<Record<string, string>> = { pron: 'pronunciation' };

/**
 * What a screen reader is told when the selection has moved to another note with the keyboard somewhere else than on its row (#4867): which
 * note is current now, by its type and time, or its words where it has no time.
 */
export function movedToSentence(way: 'Next' | 'Previous', finding: Finding): string {
  const row = noteRow(finding);
  const where = row.seconds !== null ? row.time : row.marked ? `“${row.marked}”` : row.headline;
  return `${way} note: ${TYPE_WORD[row.type] ?? row.type}, ${where}.`;
}

export const LAST_NOTE_SENTENCE = 'This is the last note in the list.';
export const NO_NOTES_SENTENCE = 'No notes left in this list.';
