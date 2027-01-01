import { describe, expect, it } from 'vitest';

import { docOf, doubledCut, doubledStart } from './chapterSource';
import { added, LINES, P1 as p1, p2At as p2, readOf, twoRetakes } from './repeatFixtures';

// Issue #2251 item 30: where a line said twice is split into two takes, from the recording check's repeat. Seconds are
// from the paragraph's span origin (its first word less the 0.15 s lead), as `doubledCut` has always answered.

describe('a line said twice, from the check', () => {
  // p-1 is heard from 1.0 to 4.4 s; its origin is 0.85 s.
  it('splits a retake before the run: the aside goes with the second read', () => {
    const read = readOf([...p1, ...added('sorry very tired.', 5, 'previous'), ...p2(8)]);
    expect(doubledStart(read, 'p-1')).toBeCloseTo(5 - 0.85, 3);
    expect(doubledCut(read, 'p-1')).toBeCloseTo((4.4 + 5) / 2 - 0.85, 3);
    expect(doubledStart(read, 'p-2')).toBeNull();
  });

  it('splits a restart after the run, on the line it restarts', () => {
    const read = readOf([...p1, ...added('So she was sorry', 5, 'next'), ...p2(8)]);
    expect(doubledStart(read, 'p-1')).toBeNull();
    // p-2's span starts at the restart (5 s), so its origin is 4.85 s; the second read starts at 8 s.
    expect(doubledStart(read, 'p-2')).toBeCloseTo(8 - 4.85, 3);
    expect(doubledCut(read, 'p-2')).toBeCloseTo((6.9 + 8) / 2 - 4.85, 3);
    expect(docOf(read).items.filter((i) => i.pid === 'p-2' && i.dup)).toHaveLength(4);
  });

  it('has no split for an aside', () => {
    const read = readOf([...p1, ...added('um well', 5), ...p2(8)]);
    expect([doubledStart(read, 'p-1'), doubledCut(read, 'p-1')]).toEqual([null, null]);
  });

  // Two retakes one after the other at the end (#5114) are two runs of the check: deleting the second read of the last line must not
  // take the other paragraph's retake with it.
  it.each([
    ['after it', ['p-2', 'p-1']],
    ['before it', ['p-1', 'p-2']],
  ] as const)('marks only the last line said again, with another paragraph read again %s', (_, order) => {
    const items = docOf(twoRetakes(order)).items;
    expect(
      items
        .filter((i) => i.dup)
        .map((i) => i.text)
        .join(' '),
    ).toBe(LINES['p-2']);
    // The page selects and cuts extra words by their run: each read is its own.
    const runs = [...new Set(items.filter((i) => i.kind === 'x').map((i) => i.run))];
    expect(
      runs.map((run) =>
        items
          .filter((i) => i.run === run && i.kind === 'x')
          .map((i) => i.text)
          .join(' '),
      ),
    ).toEqual(order.map((pid) => LINES[pid]));
  });

  it('keeps an aside in the same run as its read with that read', () => {
    const doc = docOf(readOf([...p1, ...added('sorry very tired.', 5, 'previous').map((word) => ({ ...word, checkRun: 0 })), ...p2(8)]));
    expect(doc.items.filter((i) => i.dup)).toHaveLength(3);
  });
});
