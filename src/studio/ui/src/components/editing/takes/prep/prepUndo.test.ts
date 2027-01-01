import { describe, expect, it, vi } from 'vitest';
import type { DawResult } from '../../../../api/contracts/daw';
import type { DawClient } from '../../../../ports/daw';
import type { LinePassage } from '../types';
import { normaliseCommand, trimCommand, type LevelMatcher, type PrepTakeBack } from './prepSteps';

// #5053: a trim and a level match are taken back from the app where the DAW can undo its own steps.
const passage = { id: 'ps-1', chapterId: 'c1' } as LinePassage;
const cut: DawResult = { ok: true, changed: true, message: 'Cut.', undoSteps: 1 };
const ranges = [
  { firstToken: 0, lastToken: 1 },
  { firstToken: 4, lastToken: 5 },
] as never;

const back = () => ({ undoLast: vi.fn(async () => cut), onUndone: vi.fn() }) satisfies PrepTakeBack;

describe('the undo of a prep step', () => {
  it('a trim takes back one cut point for each cut the DAW made, then reads the figures again', async () => {
    const takeBack = back();
    const command = trimCommand({ deleteRange: async () => cut } as unknown as DawClient, passage, 'trim-silence', ranges, 'REAPER', takeBack);
    const ran = await command.run();
    if (!ran.ok) throw new Error(ran.refusal.reason);
    expect(command.dawAction?.(ran.value)).toEqual({ kind: 'cut_range', steps: 2 });
    expect(await command.undo!.call(command, ran.value)).toMatchObject({ ok: true });
    expect(takeBack.undoLast.mock.calls).toEqual([['cut_range', 2]]);
    expect(takeBack.onUndone).toHaveBeenCalledOnce();
  });

  it('a level match is one point of its own kind, and a refused Undo reads nothing again', async () => {
    const takeBack = back();
    takeBack.undoLast.mockResolvedValueOnce({ ...cut, ok: false, message: 'No.' });
    const matcher = { levelMatchApply: async () => ({ changed: [{ itemGuid: 'i' }], stale: [] }) } as unknown as LevelMatcher;
    const command = normaliseCommand(matcher, passage, 'REAPER', takeBack);
    const ran = await command.run();
    if (!ran.ok) throw new Error(ran.refusal.reason);
    expect(command.dawAction?.(ran.value)).toEqual({ kind: 'level_match', steps: 1 });
    expect(await command.undo!.call(command, ran.value)).toMatchObject({ ok: false, refusal: { reason: 'No.' } });
    expect(takeBack.onUndone).not.toHaveBeenCalled();
  });

  it('with no Undo in the DAW, each says where to take it back', () => {
    const daw = {} as DawClient;
    expect(trimCommand(daw, passage, 'trim-silence', ranges, 'Audacity').notUndoableReason).toBe('Undo the trim in Audacity.');
    expect(normaliseCommand({} as LevelMatcher, passage, 'Audacity').notUndoableReason).toBe('Undo the level change in Audacity.');
  });
});
