import { describe, expect, it } from 'vitest';
import { decisionName, sentenceOf } from './decisionName';

const bare = (text: string) => text.replace(/[\u2066-\u2069]/g, '');

describe('decisionName', () => {
  it('names the suggestion and the entry it belongs to', () => {
    expect(decisionName('Accepted', { what: 'Bill', entry: 'White Rabbit' })).toEqual({ label: 'Accepted “Bill” on White Rabbit' });
    expect(decisionName('Rejected', { what: 'Bill', entry: 'White Rabbit' })).toEqual({ label: 'Rejected “Bill” on White Rabbit' });
    expect(decisionName('Marked', { what: 'Bill', entry: 'White Rabbit' })).toEqual({ label: 'Marked “Bill” on White Rabbit as reviewed' });
  });

  it('names one with no entry by itself, without its full stop', () => {
    expect(decisionName('Accepted', { what: 'Knows how to manage the Queen.' })).toEqual({ label: 'Accepted “Knows how to manage the Queen”' });
  });

  it('adds no second pair of marks to one that opens with a quotation mark', () => {
    expect(decisionName('Rejected', { what: '“Off with her head!” spoken by Queen' }).label).toBe('Rejected “Off with her head!” spoken by Queen');
  });

  it('shortens a long suggestion and entry, and keeps the whole sentence as the detail', () => {
    const what = 'A very long claim that goes on well past forty characters';
    const entry = 'The Most Honourable Marchioness of Carabas and Elsewhere';
    const { label, detail } = decisionName('Accepted', { what, entry });
    expect(label).toBe('Accepted “A very long claim that goes on well pas…” on The Most Honourable Marchione…');
    expect(detail).toBe(`Accepted “${what}” on ${entry}`);
  });

  it('isolates names written right to left', () => {
    const { label } = decisionName('Accepted', { what: 'שלום', entry: 'אליס' });
    expect(label).toContain('\u2068שלום\u2069');
    expect(label).toContain('\u2068אליס\u2069');
    expect(bare(label)).toBe('Accepted “שלום” on אליס');
  });

  it('closes a quotation the cut left open', () => {
    const { label } = decisionName('Accepted', { what: '“Off with her head! Off with his head! Off!” spoken by Queen', entry: 'Queen' });
    expect(label).toBe('Accepted “Off with her head! Off with his head!…” on Queen');
  });

  it('does not take an apostrophe for the closing mark', () => {
    const { label } = decisionName('Accepted', { what: '‘I don’t know what you mean by that, said the Queen’' });
    expect(label.endsWith('…’')).toBe(true);
  });

  it('adds no second full stop to a message', () => {
    expect(sentenceOf('Accepted “Bill” on White Rabbit')).toBe('Accepted “Bill” on White Rabbit.');
    expect(sentenceOf('Accepted “Bill” on John Smith Jr.')).toBe('Accepted “Bill” on John Smith Jr.');
    expect(sentenceOf('Accepted “Bill” on The Most Honourable Marchione…')).toBe('Accepted “Bill” on The Most Honourable Marchione…');
  });
});
