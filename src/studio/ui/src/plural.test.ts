import { describe, expect, it } from 'vitest';
import { formatCount, nameList, plural, pluralOrBare, pluralWord, shortNameList } from './plural';

describe('plural', () => {
  it('says one for exactly one and the many form for everything else, zero included', () => {
    expect([0, 1, 2].map((n) => plural(n, 'take'))).toEqual(['0 takes', '1 take', '2 takes']);
    expect(plural(-1, 'take')).toBe('-1 takes');
    expect(plural(1.5, 'hour')).toBe('1.5 hours');
  });
  it('takes an irregular many form', () => {
    expect(plural(1, 'punch', 'punches')).toBe('1 punch');
    expect(plural(2, 'punch', 'punches')).toBe('2 punches');
  });
  it('groups thousands the way every other count in the app is written', () => {
    expect(plural(1234, 'word')).toBe('1,234 words');
    expect(plural(1_000_000, 'word')).toBe('1,000,000 words');
  });
  it('reads 0 for a count the host did not send and never throws', () => {
    for (const bad of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])
      expect(plural(bad as unknown as number, 'take')).toBe('0 takes');
    expect(plural(-0, 'take')).toBe('0 takes');
  });
  it('writes only the word when the sentence puts the count somewhere else', () => {
    expect([pluralWord(1, 'take'), pluralWord(3, 'take'), pluralWord(2, 'punch', 'punches')]).toEqual(['take', 'takes', 'punches']);
  });
});

describe('formatCount', () => {
  it('groups thousands and reads 0 for a count that is missing', () => {
    expect([0, 999, 1000, 5002, 7_995_521].map(formatCount)).toEqual(['0', '999', '1,000', '5,002', '7,995,521']);
    expect([Number.NaN, Number.POSITIVE_INFINITY, undefined as unknown as number].map(formatCount)).toEqual(['0', '0', '0']);
  });
});

describe('pluralOrBare', () => {
  it('is the bare noun for one and the counted plural otherwise', () => {
    expect([0, 1, 2, 1234].map((n) => pluralOrBare(n, 'chapter'))).toEqual(['0 chapters', 'chapter', '2 chapters', '1,234 chapters']);
    expect(pluralOrBare(2, 'punch', 'punches')).toBe('2 punches');
  });
});

describe('nameList', () => {
  it('says one, two and a few names as a sentence does, and many as a count', () => {
    expect(nameList([])).toBe('');
    expect(nameList(['Alice'])).toBe('Alice');
    expect(nameList(['Alice', 'Hatter'])).toBe('Alice and Hatter');
    expect(nameList(['Alice', 'Hatter', 'White Rabbit'])).toBe('Alice, Hatter and White Rabbit');
    expect(nameList(['a', 'b', 'c', 'd', 'e', 'f'])).toBe('6 characters');
    expect(nameList(['a', 'b', 'c', 'd', 'e', 'f'], 'track', Infinity)).toBe('a, b, c, d, e and f');
  });

  it('keeps a right-to-left name from reordering its neighbours', () => {
    expect(nameList(['Alice', 'علي'])).not.toBe('Alice and علي');
  });
});

describe('shortNameList', () => {
  it('names them while they are few, fit a line and read apart', () => {
    expect(shortNameList(['Ch 1', 'Ch 2'], 'chapter', 2)).toBe('Ch 1 and Ch 2');
    expect(shortNameList(['War and Peace'], 'chapter', 2)).toBe('War and Peace');
  });
  it.each([
    ['too many', ['a', 'b', 'c']],
    ['two that read the same', ['a', 'a']],
    ['a joiner inside a name', ['War and Peace', 'b']],
    ['too long for the line', ['x'.repeat(41)]],
  ])('is null for %s', (_why, names) => expect(shortNameList(names, 'chapter', 2)).toBeNull());
});
