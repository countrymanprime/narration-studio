import { describe, expect, it } from 'vitest';
import { notesFixture } from './testNotes';
import { movedToSentence } from './noteSaid';

describe('what is said when the selection moves (#4867)', () => {
  const [first] = notesFixture();

  it('names the type and the time', () => {
    expect(movedToSentence('Next', { ...first!, category: 'transcript_discrepancy', evidence: {}, time_range: { start: 31.9, end: 33 } })).toBe(
      'Next note: misread, 00:00:31.900.',
    );
  });

  it('gives the words in place of a time, with the type written out', () => {
    const sentence = movedToSentence('Previous', { ...first!, category: 'pronunciation', evidence: {}, time_range: undefined });
    expect(sentence).toMatch(/^Previous note: pronunciation, .+\.$/);
  });
});
