import { describe, expect, it } from 'vitest';
import { recordPlaceWords } from './recordPlace';

const drawn = (text: string) => text.replace(/[⁦-⁩]/g, '');

describe('the words beside Record (#5061)', () => {
  it('say each place in a few words', () => {
    expect(recordPlaceWords({ kind: 'over', paragraph: 11 }, false)).toBe('Records over ¶ 11');
    expect(recordPlaceWords({ kind: 'top' }, false)).toBe('Records over, from the top');
    expect(recordPlaceWords({ kind: 'after' }, false)).toBe('New take, after the last audio');
    expect(recordPlaceWords({ kind: 'new' }, false)).toBe('New take');
  });

  it('name the voice only on a chapter with voice folders', () => {
    const place = { kind: 'over', paragraph: 11, trackName: 'Hero' } as const;
    expect(drawn(recordPlaceWords(place, true))).toBe('Records over ¶ 11 on Hero');
    expect(recordPlaceWords(place, false)).toBe('Records over ¶ 11');
  });

  it.each([
    ['A'.repeat(10_000), `Records over ¶ 1 on ${'A'.repeat(23)}…`],
    ['  ', 'Records over ¶ 1'],
  ])('cut a huge voice name and leave a blank one out (#3323)', (trackName, said) => {
    expect(drawn(recordPlaceWords({ kind: 'over', paragraph: 1, trackName }, true))).toBe(said);
  });
});
