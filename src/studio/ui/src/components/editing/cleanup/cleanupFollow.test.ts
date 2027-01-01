import { describe, expect, it, vi } from 'vitest';
import type { DawGap, DawResult } from '../../../api/contracts/daw';
import { applyCleanupCommand, type CleanupDeps, type RangeTrim } from './cleanupApply';
import type { CleanupRow } from './cleanupRows';

// #5176: after one trim the later audio is on a new item, moved up. Each trim first finds where its audio is now.
const row = { key: 'a', sec: 20, end: 22, itemGuid: 'g', done: false } as CleanupRow;
const done: DawResult = { ok: true, changed: true, message: 'Cut.', undoSteps: 1 };

const run = async (places: (DawGap | null)[] | Error) => {
  const trim = vi.fn(async () => done);
  const record = vi.fn(async (_trim: RangeTrim) => ['record']);
  const deps: CleanupDeps = {
    trim,
    record,
    locate: async () => {
      if (places instanceof Error) throw places;
      return { places };
    },
  };
  const result = await applyCleanupCommand('gaps', [row], { limit: 1 }, 'c1', deps, 'REAPER').run();
  return { result, trim, record };
};

describe('a trim finds its audio first', () => {
  it('cuts where the audio is now, and records it under what the check listed', async () => {
    const { result, trim, record } = await run([{ itemId: 'piece', start: 18, end: 19 }]);
    expect(result).toMatchObject({ ok: true });
    const sent = { chapterId: 'c1', itemGuid: 'piece', start: 18, end: 19, mode: 'mute', listed: { itemGuid: 'g', start: 21 } };
    expect(trim).toHaveBeenCalledExactlyOnceWith(sent);
    expect(record.mock.calls[0]![0]).toEqual(sent);
  });

  it('asks the DAW nothing for audio no item holds any more', async () => {
    const { result, trim } = await run([null]);
    expect(result).toMatchObject({ ok: false, refusal: { code: 'stale' } });
    expect(trim).not.toHaveBeenCalled();
  });

  it('cuts the listed place when where it is now cannot be read: the host judges it', async () => {
    const { trim } = await run(new Error('no answer'));
    expect(trim).toHaveBeenCalledExactlyOnceWith({ chapterId: 'c1', itemGuid: 'g', start: 21, end: 22, mode: 'mute' });
  });

  it('reads where the gaps are once for the whole apply, latest first, before the first cut', async () => {
    const locate = vi.fn(async (_chapter: string, gaps: DawGap[]) => ({ places: gaps }));
    const trim = vi.fn(async (_trim: RangeTrim) => done);
    const rows = [row, { ...row, key: 'b', sec: 40, end: 42 }];
    await applyCleanupCommand('gaps', rows, { limit: 1 }, 'c1', { trim, record: async () => [], locate }, 'REAPER').run();
    expect(locate).toHaveBeenCalledExactlyOnceWith('c1', [
      { itemId: 'g', start: 41, end: 42 },
      { itemId: 'g', start: 21, end: 22 },
    ]);
    expect(trim.mock.calls.map(([sent]) => sent.start)).toEqual([41, 21]);
  });
});
