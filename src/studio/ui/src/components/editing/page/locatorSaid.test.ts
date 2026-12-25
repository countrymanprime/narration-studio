import { describe, expect, it } from 'vitest';
import { HEADING_PARAGRAPH, type HeardWord } from '../../../ports/alignment';
import { docFromHeard } from '../script/docFromHeard';
import { cutWordsOf } from '../range/common/locate';
import { acceptedOf, docOfParts, locatorOf, type ChapterRead } from './chapterSource';

// An added word is named to the DAW by its place among the alignment's added words; the heading's are not, since no cut record can name
// the heading.
describe('the locator names added words', () => {
  it('gives a body paragraph’s added word its index, and the heading’s none', () => {
    const at = (text: string, off0: number, extra: Partial<HeardWord>): HeardWord => ({ text, item: 0, off0, off1: off0 + 0.4, conf: 0.9, ...extra });
    const doc = docFromHeard(
      [
        { id: HEADING_PARAGRAPH, text: 'Chapter one' },
        { id: 'p-1', text: 'Alice sat' },
      ],
      {
        heard: {
          engine: { id: 'e', name: 'E' },
          words: [
            at('Chapter', 0, { paragraphId: HEADING_PARAGRAPH, ordinal: 0 }),
            at('um', 1, { added: true, said: 0 }),
            at('one', 2, { paragraphId: HEADING_PARAGRAPH, ordinal: 1 }),
            at('Alice', 3, { paragraphId: 'p-1', ordinal: 0 }),
            at('er', 4, { added: true, said: 1 }),
            at('sat', 5, { paragraphId: 'p-1', ordinal: 1, token: 3 }),
          ],
        },
      },
    );
    const locator = locatorOf(doc, { workspace: { tokens: [], items: [] } } as unknown as ChapterRead);
    expect(doc.items.filter((i) => i.kind === 'x').map((i) => [i.text, locator.said?.(i.key)])).toEqual([
      ['um', undefined],
      ['er', 1],
    ]);
    // A word heard as a script token that the page sets apart as added is cut by that token.
    const apart = docFromHeard([{ id: 'p-1', text: 'Alice' }], {
      heard: {
        engine: { id: 'e', name: 'E' },
        words: [at('zebra', 0, { paragraphId: 'p-1', ordinal: 0, token: 7 }), at('Alice', 1, { paragraphId: 'p-1', ordinal: 0, token: 0 })],
      },
    });
    const extra = apart.items.find((i) => i.kind === 'x')!;
    const found = locatorOf(apart, { workspace: { tokens: [], items: [] } } as unknown as ChapterRead);
    expect(cutWordsOf(found, { keys: [extra.key] })).toEqual({ firstToken: 7, lastToken: 7 });
  });
});

// #4559: a kept added word is matched on what was heard and where, so another word under the same `xN` after a new check is flagged.
describe('an added word the narrator kept', () => {
  const heard = (text: string, start: number) => ({
    heard: {
      engine: { id: 'e', name: 'E' },
      words: [
        { text, item: 0, off0: start, off1: start + 0.3, conf: 0.9, added: true as const, said: 0 },
        { text: 'Alice', item: 0, off0: 9, off1: 9.4, conf: 0.9, paragraphId: 'p-1', ordinal: 0 },
      ],
    },
  });
  const read = (text: string, start: number) =>
    ({
      workspace: { title: '', subtitle: '', paragraphs: [{ id: 'p-1', text: 'Alice' }], tokens: [], items: [{ index: 0, itemGuid: '{I}' }] },
      answer: heard(text, start),
      cuts: [],
      effects: [],
      ...acceptedOf([
        {
          key: 'p-1:x0',
          paragraphId: 'p-1',
          ordinal: 0,
          text: 'um',
          acceptedAt: '',
          paragraph: 0,
          stale: false,
          at: { itemGuid: '{I}', start: 2, end: 2.3 },
        },
      ]),
    }) as unknown as ChapterRead;
  const accepted = (text: string, start: number) => docOfParts(read(text, start), true).items.find((i) => i.kind === 'x')?.accepted;

  it('stays unflagged for the same word at the same place only', () => {
    expect(accepted('um', 2)).toBe(true);
    expect(accepted('er', 2)).toBeUndefined();
    expect(accepted('um', 5)).toBeUndefined();
  });
});

// The page's aligner can match an added word to a script word nobody heard; its audio is still the added word's.
describe('an added word matched to a script word', () => {
  it('is named by its added index', () => {
    const doc = docFromHeard([{ id: 'p-1', text: 'Alice sat' }], {
      heard: {
        engine: { id: 'e', name: 'E' },
        words: [
          { text: 'Alice', item: 0, off0: 0, off1: 0.4, conf: 0.9, paragraphId: 'p-1', ordinal: 0 },
          { text: 'sat', item: 0, off0: 1, off1: 1.4, conf: 0.9, added: true, said: 3 },
        ],
      },
    });
    const word = doc.items.find((i) => i.src?.said === 3)!;
    expect(word.kind).not.toBe('x');
    expect(locatorOf(doc, { workspace: { tokens: [], items: [] } } as unknown as ChapterRead).said?.(word.key)).toBe(3);
  });
});
