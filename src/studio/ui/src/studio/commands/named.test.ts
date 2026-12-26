import { describe, expect, it } from 'vitest';
import { stripBidi } from '../../visibleText';
import { named } from './named';

const say = (quoted: string) => `Removed the mark on ${quoted}`;

describe('named', () => {
  it('quotes the words, on one line', () => {
    expect(named('tired\n  eyes', say, 'Removed a mark')).toEqual({ label: 'Removed the mark on “tired eyes”' });
  });

  it('cuts a long name in the sentence and keeps it whole in the history row', () => {
    const long = 'a very long stretch of words that goes on past the forty characters of a message';
    const { label, detail } = named(long, say, 'Removed a mark');
    expect(label).toBe('Removed the mark on “a very long stretch of words that goes…”');
    expect(detail).toBe(`Removed the mark on “${long}”`);
  });

  it('holds a right-to-left name apart from the sentence', () => {
    const { label } = named('שלום עולם', say, 'Removed a mark');
    expect(label).toContain('\u2068שלום עולם\u2069');
    expect(stripBidi(label)).toBe('Removed the mark on “שלום עולם”');
  });

  it('does not quote dialogue twice, and closes a quotation the cut left open', () => {
    expect(named('“Oh dear!”', say, 'x').label).toBe('Removed the mark on “Oh dear!”');
    expect(named('“Oh dear, I shall be far too late for the party at this rate!”', say, 'x').label).toBe(
      'Removed the mark on “Oh dear, I shall be far too late for t…”',
    );
  });

  it('says the plain sentence where there is nothing to quote', () => {
    expect(named(' \n', say, 'Removed a mark')).toEqual({ label: 'Removed a mark' });
    expect(named('\u200B', say, 'Removed a mark')).toEqual({ label: 'Removed a mark' });
  });
});
