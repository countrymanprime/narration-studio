import { describe, expect, it, vi } from 'vitest';
import { createJournal } from '../../../../studio/journal/createJournal';
import type { DawResult } from '../../../../api/contracts/daw';
import type { CleanupDeps } from '../../cleanup/cleanupApply';
import type { CleanupRow } from '../../cleanup/cleanupRows';
import type { LinePassage } from '../types';
import { levelMatchCommand } from '../../levelMatchCommand';
import { normaliseCommand, trimCommand, type LevelMatcher, type PrepTakeBack } from './prepSteps';

// #5053: a trim and a level match are taken back from the app where the DAW can undo its own steps.
const passage = { id: 'ps-1', chapterId: 'c1' } as LinePassage;
const cut: DawResult = { ok: true, changed: true, message: 'Cut.', undoSteps: 1 };
const rows = [12, 30].map((sec) => ({ key: `gaps:g:${sec}`, sec, end: sec + 2, itemGuid: 'g', done: false }) as CleanupRow);
/** Clean up's DAW calls, as `useCleanupDeps` lends them. */
const depsOf = (takeBack?: CleanupDeps['takeBack']): CleanupDeps => ({
  trim: async () => cut,
  record: async () => ['record'],
  ...(takeBack ? { takeBack } : {}),
});

const back = () => ({ undoLast: vi.fn(async () => cut), onUndone: vi.fn() }) satisfies PrepTakeBack;

describe('the undo of a prep step', () => {
  it('a trim takes back one cut point for each cut the DAW made, then reads the figures again', async () => {
    const undoLast = vi.fn(async () => cut);
    const forget = vi.fn(async () => {});
    const onUndone = vi.fn();
    const command = trimCommand(passage, 'trim-silence', rows, depsOf({ undoLast, forget }), 'REAPER', onUndone);
    const ran = await command.run();
    if (!ran.ok) throw new Error(ran.refusal.reason);
    expect(command.dawAction?.(ran.value)).toEqual({ kind: 'cut_range', steps: 2 });
    expect(await command.undo!.call(command, ran.value)).toMatchObject({ ok: true });
    expect(undoLast.mock.calls).toEqual([['cut_range', 2]]);
    expect(forget).toHaveBeenCalledTimes(2);
    expect(onUndone).toHaveBeenCalledOnce();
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

  // Match levels… and Normalise leave the same undo point in the DAW, so both are entries and the DAW only ever takes back the newest.
  it('does not take a later level match back for the Undo of Normalise', async () => {
    const matcher = { levelMatchApply: async () => ({ changed: [{ itemGuid: 'i' }], stale: [] }) } as unknown as LevelMatcher;
    const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
    const takeBack = back();
    const first = await journal.act(normaliseCommand(matcher, passage, 'REAPER', takeBack));
    const later = await journal.act(
      levelMatchCommand({
        apply: () => matcher.levelMatchApply('c1', 'rms_dbfs', -20, 2),
        label: () => 'Matched levels on 1 item',
        touches: ['takes'],
        unchanged: () => ({ ok: false, refusal: { code: 'unchanged', reason: 'Nothing.' } }),
        failed: String,
        dawName: 'REAPER',
        takeBack: back(),
      }),
    );
    if (!first.ok || !later.ok) throw new Error('not run');
    expect(await journal.undo(first.value.id)).toMatchObject({ ok: false });
    expect(takeBack.undoLast).not.toHaveBeenCalled();
  });

  it('with no Undo in the DAW, each says where to take it back', () => {
    expect(trimCommand(passage, 'trim-silence', rows, depsOf(), 'Audacity', () => {}).notUndoableReason).toBe('Use Edit > Undo in Audacity.');
    expect(normaliseCommand({} as LevelMatcher, passage, 'Audacity').notUndoableReason).toBe('Undo the level change in Audacity.');
  });
});
