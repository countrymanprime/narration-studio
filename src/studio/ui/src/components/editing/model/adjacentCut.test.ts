import { describe, expect, it } from 'vitest';
import { summarize } from './selection';
import type { ChapterDoc, DocItem } from './doc';

// #4564: an end snapped a millisecond past an earlier closed cut's point was converted to the far side of the whole cut, so the record
// overlapped it and was refused after the DAW had cut.
describe('a range beside an earlier closed cut', () => {
  const word = { key: 'p:0', pid: 'p', kind: 'w', st: 'ok', text: 'do', gap: ' ', t0: 9.5, t1: 10, off0: 9.5, off1: 10, fx: [], conf: 1 } as unknown as DocItem;
  const doc = { items: [word], index: new Map([['p:0', 0]]) } as unknown as ChapterDoc;
  const cuts = [{ a: 10, b: 12, mode: 'close' as const }];
  const range = (snap: (t: number) => number) => summarize(doc, ['p:0'], cuts, snap).ranges[0];

  it.each([-0.002, -0.001, 0, 0.001, 0.002])('ends before the cut when the end snaps %s s off its point', (moved) => {
    const r = range((t) => (t === 10 ? t + moved : t));
    expect(r.b).toBeCloseTo(10 + moved, 3);
  });

  it.each([-0.002, 0, 0.002])('starts after the cut when the start snaps %s s off its point', (moved) => {
    const after = { ...word, t0: 10, t1: 10.5 } as DocItem;
    const r = summarize({ ...doc, items: [after] }, ['p:0'], cuts, (t) => (t === 10 ? t + moved : t)).ranges[0];
    expect(r.a).toBeCloseTo(12 + moved, 3);
  });
});
