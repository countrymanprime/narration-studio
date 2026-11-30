// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { saveSharedChapter } from '../../sharedChapter';
import { chooseAll, chosenAll, forgetProofMemory, recordShownAll, showedAll } from './proofMemory';

afterEach(() => {
  window.localStorage.clear();
  forgetProofMemory();
});

describe('the choice of All chapters (#4099)', () => {
  it('holds while no other page writes the last chapter', () => {
    chooseAll('/p', true);
    expect(chosenAll('/p')).toBe(true);
  });

  it('ends on any choice, link or step by another page, even one back to the same chapter, and not on merely opening a page', () => {
    saveSharedChapter('/p', 'chapter-5', true);
    chooseAll('/p', true);
    saveSharedChapter('/p', 'chapter-5'); // another page merely opened on the kept chapter: nothing
    expect(chosenAll('/p')).toBe(true);
    saveSharedChapter('/p', 'chapter-3', true);
    saveSharedChapter('/p', 'chapter-5', true); // back to the value it was chosen on: the choice still ended
    expect(chosenAll('/p')).toBe(false);
    saveSharedChapter('/p', 'chapter-5', true);
    expect(chosenAll('/p')).toBe(false); // and stays ended
  });

  it('is not ended by another project’s writes', () => {
    chooseAll('/a', true);
    saveSharedChapter('/v', 'chapter-1', true);
    saveSharedChapter('/v', 'chapter-2', true);
    expect(chosenAll('/a')).toBe(true);
  });

  it('is per project, and a chapter chosen afterwards ends it', () => {
    chooseAll('/p', true);
    expect(chosenAll('/q')).toBe(false);
    chooseAll('/p', false);
    expect(chosenAll('/p')).toBe(false);
  });
});

describe('the entries that drew All chapters (#4099)', () => {
  it('are kept per project and entry, and a long session forgets the oldest instead of growing without end', () => {
    recordShownAll('/p', 'k1');
    expect(showedAll('/p', 'k1')).toBe(true);
    expect(showedAll('/q', 'k1')).toBe(false);
    for (let i = 0; i < 520; i += 1) recordShownAll('/p', `entry-${i}`);
    expect(showedAll('/p', 'entry-519')).toBe(true);
    expect(showedAll('/p', 'k1')).toBe(false); // the oldest went first
    expect(showedAll('/p', 'entry-100')).toBe(true);
  });
});
