import { describe, expect, it } from 'vitest';
import { creditsFixAnchor } from './creditsFix';

describe('creditsFixAnchor', () => {
  it('goes to the Narrator name row only when the name is all that is missing', () => {
    expect(creditsFixAnchor(['Narrator'])).toBe('narrator');
    expect(creditsFixAnchor(['Title', 'Narrator'])).toBe('credits');
    expect(creditsFixAnchor(['Title'])).toBe('credits');
    expect(creditsFixAnchor([])).toBe('credits');
  });
});
