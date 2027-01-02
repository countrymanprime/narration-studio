import { describe, expect, it } from 'vitest';
import type { Finding } from '../../../../api/contracts/findings';
import type { WorkspaceAlignmentResult } from '../../../../api/contracts/workspace';
import type { LinePassage } from '../types';
import { stretchesNow, trimStretches } from './trimStretches';

const found = (cls: string, start: number, end: number, item = '{A}'): Finding =>
  ({
    id: `${cls}-${start}-${item}`,
    source: { item_guid: item },
    time_range: { start, end },
    evidence: { class: cls, duration_seconds: end - start },
    review: { status: 'unreviewed' },
  }) as unknown as Finding;

// The item starts 100 s into the project and 10 s into its file, at rate 1: the line's words play at 101 to 110.
const ws = {
  items: [{ index: 0, itemGuid: '{A}', live: true, position: 100, sourceStart: 10, playRate: 1 }],
  tokens: [
    { i: 3, item: 0, start: 11, end: 12 },
    { i: 4, item: 0, start: 19, end: 20 },
    { i: 5, item: 0, start: 30, end: 31 },
  ],
} as unknown as WorkspaceAlignmentResult;
const line = { firstToken: 3, lastToken: 4 } as LinePassage;

describe('trimStretches', () => {
  it("keeps the pauses inside the line's own audio: not another item, another line, or a pause too short to shorten", () => {
    const all = [
      found('silence', 103, 106),
      found('silence', 115, 118),
      found('silence', 103, 106, '{B}'),
      found('silence', 107, 107.9),
      found('breath', 102, 102.4),
    ];
    expect(trimStretches(all, 'trim-silence', ws, line).map((r) => r.sec)).toEqual([103]);
    expect(trimStretches(all, 'trim-breaths', ws, line).map((r) => r.sec)).toEqual([102]);
  });

  it('leaves out a stretch the cuts already hold', () => {
    const all = [found('breath', 102, 102.4), found('breath', 105, 105.4)];
    expect(trimStretches(all, 'trim-breaths', ws, line, (r) => r.sec === 102).map((r) => r.sec)).toEqual([105]);
  });

  // An item at double speed plays its file's seconds 11 to 20 at 100.5 to 105 in the project.
  it('places the line by the play rate of its item', () => {
    const fast = { ...ws, items: [{ ...ws.items[0]!, playRate: 2 }] };
    const all = [found('breath', 104, 104.4), found('breath', 106, 106.4)];
    expect(trimStretches(all, 'trim-breaths', fast, line).map((r) => r.sec)).toEqual([104]);
  });

  it('after a trim judges each stretch where it is now, and drops audio no item holds', () => {
    const rows = trimStretches([found('breath', 102, 102.4), found('breath', 105, 105.4)], 'trim-breaths', ws, line);
    const places = [null, { itemId: 'piece', start: 103, end: 103.4 }];
    expect(stretchesNow(rows, places, { from: 101, to: 104 }).map((r) => r.sec)).toEqual([105]);
  });
});
