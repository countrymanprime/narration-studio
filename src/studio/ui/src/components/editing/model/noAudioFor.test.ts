import { describe, expect, it } from 'vitest';
import { READING_TRACKS } from '../../engine/destination';
import { noAudioFor } from './selection';

// A word with no audio is not a word known to have none while the chapter's tracks are still read: every refusal that says "no audio" says the reading instead.
describe('noAudioFor', () => {
  it('says the tracks are being read while they are, and that there is no audio once they were', () => {
    expect(noAudioFor({ reading: true })).toBe(READING_TRACKS);
    expect(noAudioFor({})).toBe('There is no audio for these words.');
    expect(noAudioFor({ reading: false })).toBe('There is no audio for these words.');
  });
});
