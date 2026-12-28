import { describe, expect, it } from 'vitest';
import { stepWords } from './wordSelect';

const TEXT = "Alice was beginning, didn't she?";
const words = (span: { start: number; end: number } | null) => span && TEXT.slice(span.start, span.end);
const at = (part: string) => ({ start: TEXT.indexOf(part), end: TEXT.indexOf(part) + part.length });

describe('stepWords', () => {
  it('begins on the first word, then takes one more and gives one back', () => {
    expect(words(stepWords(TEXT, null, 'extend'))).toBe('Alice');
    expect(words(stepWords(TEXT, at('Alice'), 'extend'))).toBe('Alice was');
    expect(words(stepWords(TEXT, at('Alice was'), 'shrink'))).toBe('Alice');
  });
  it('with one word left, giving back takes the word before it', () => {
    expect(words(stepWords(TEXT, at('was'), 'shrink'))).toBe('Alice was');
    expect(words(stepWords(TEXT, at('Alice'), 'shrink'))).toBe('Alice');
  });
  it('moves by whole words, keeps an apostrophe in its word and stays at the ends of the paragraph', () => {
    expect(words(stepWords(TEXT, at('beginning'), 'next'))).toBe("didn't");
    expect(words(stepWords(TEXT, at('was'), 'previous'))).toBe('Alice');
    expect(words(stepWords(TEXT, at('she'), 'next'))).toBe('she');
    expect(words(stepWords(TEXT, at('she'), 'extend'))).toBe('she');
  });
  it('keeps a letter and its marks in one word', () => {
    const marked = 'cafe\u0301 \u05e9\u05b8\u05c1\u05dc\u05d5\u05b9\u05dd';
    const first = stepWords(marked, null, 'extend')!;
    expect(marked.slice(first.start, first.end)).toBe('cafe\u0301');
    const next = stepWords(marked, first, 'next')!;
    expect(next.end).toBe(marked.length);
  });

  it('has nothing to select in a paragraph with no words', () => {
    expect(stepWords('— …', null, 'extend')).toBeNull();
  });
});
