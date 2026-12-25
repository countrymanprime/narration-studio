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
  it('has nothing to select in a paragraph with no words', () => {
    expect(stepWords('— …', null, 'extend')).toBeNull();
  });
});
