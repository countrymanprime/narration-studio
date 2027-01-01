import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import type { WorkspaceAlignmentResult } from '../api/contracts/workspace';
import { workspaceAlignmentResultSchema } from '../api/schemas/workspace';
import { createHostAlignment, type HeardWord } from './alignment';

// Issue #2251 item 30: an extra run that says the chapter text again is a second take. The port marks its words with the
// side of the script they repeat, so the Editing page can show "Read twice" on the live page.
const GOLDEN = fileURLToPath(new URL('../../../../../tests/fixtures/contracts/workspace-alignment-repeat.json', import.meta.url));
const golden = workspaceAlignmentResultSchema.parse(JSON.parse(readFileSync(GOLDEN, 'utf8')));

const heard = async (result: WorkspaceAlignmentResult): Promise<HeardWord[]> => {
  const port = createHostAlignment({ workspaceAlignment: () => Promise.resolve(result), workspaceSnap: () => Promise.reject(new Error('unused')) });
  const answer = await port.heard(result.chapterId);
  if (!answer.heard) throw new Error(answer.reason);
  return answer.heard.words;
};

describe('the alignment port reads a repeat', () => {
  it('marks every word of a run that says the words before it again as repeating the previous words, after them', async () => {
    const words = await heard(golden);
    expect(words.map((w) => w.text)).toEqual(['Alice', 'was', 'begging', 'to', 'get', 'very', 'tired.', 'sorry', 'very', 'tired.']);
    expect(words.slice(7).every((w) => w.added && w.repeats === 'previous')).toBe(true);
    expect(words.slice(0, 7).every((w) => w.repeats === undefined)).toBe(true);
  });

  it('puts a restart (a run that says the words after it) before the word it restarts, marked as repeating the next words', async () => {
    const [extra] = golden.extras;
    const restart: WorkspaceAlignmentResult = {
      ...golden,
      extras: [
        {
          ...extra,
          text: 'to get sorry',
          words: (extra.words ?? []).map((w, k) => ({ ...w, text: ['to', 'get', 'sorry'][k] })),
          afterToken: 1,
          repeatOf: { start: 3, end: 5, first: 0, last: 2, text: 'to get' },
        },
      ],
    };
    const texts = (await heard(restart)).map((w) => `${w.text}${w.repeats ? `:${w.repeats}` : ''}`);
    expect(texts).toEqual(['Alice', 'was', 'begging', 'to:next', 'get:next', 'sorry:next', 'to', 'get', 'very', 'tired.']);
  });

  // A retake after the last audio reads text from further back (#5114): its words stay where they were heard, so playback and the
  // split are as if it were extra words, in one item or in its own.
  it.each(['the same item', 'its own item'])('keeps a run that reads earlier text again where it was heard, in %s', async (place) => {
    const [extra] = golden.extras;
    const item = place === 'the same item' ? (extra.words ?? [])[0].item : 1;
    const far: WorkspaceAlignmentResult = {
      ...golden,
      extras: [
        {
          ...extra,
          text: 'Alice was',
          words: (extra.words ?? []).slice(0, 2).map((w, k) => ({ ...w, item, text: ['Alice', 'was'][k] })),
          repeatOf: { start: 0, end: 2, first: 0, last: 2, text: 'Alice was' },
        },
      ],
    };
    const words = await heard(far);
    expect(words.map((w) => w.text)).toEqual(['Alice', 'was', 'begging', 'to', 'get', 'very', 'tired.', 'Alice', 'was']);
    expect(words.every((w) => w.repeats === undefined)).toBe(true);
  });

  it('leaves an aside unmarked', async () => {
    const [extra] = golden.extras;
    const aside = { ...extra };
    delete aside.repeatOf;
    const words = await heard({ ...golden, extras: [aside] });
    expect(words.every((w) => w.repeats === undefined)).toBe(true);
  });
});

describe('the alignment port numbers the added words the DAW is asked to cut', () => {
  it('counts every added word in the order of the runs, and gives none to one with no place', async () => {
    const [extra] = golden.extras;
    const words = extra.words!;
    const unplaced = { ...extra, words: words.map((w) => ({ ...w, timing: 'unplaced' as const })) };
    const answer = await heard({ ...golden, extras: [unplaced, extra] });
    expect(answer.filter((w) => w.added).map((w) => w.said)).toEqual([...words.map(() => undefined), ...words.map((_, k) => words.length + k)]);
  });
});
