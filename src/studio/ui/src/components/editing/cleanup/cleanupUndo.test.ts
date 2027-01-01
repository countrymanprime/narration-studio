import { describe, expect, it, vi } from 'vitest';
import type { DawResult } from '../../../api/contracts/daw';
import { applyCleanupCommand, type ApplyOutcome, type CleanupDeps } from './cleanupApply';

// #4585: a gap apply is undone from the app, in as many `undo_last` calls as the DAW takes.
const done: DawResult = { ok: true, changed: true, message: 'Done.', undoSteps: 0 };
const outcome: ApplyOutcome = { applied: [], stale: [], undoSteps: 15, cuts: ['cut1', 'cut2'] };

function setup(undoLast: (kind: string, steps: number) => Promise<DawResult>) {
  const forget = vi.fn(async () => undefined);
  const command = applyCleanupCommand('gaps', [], { limit: 1.2 } as never, 'chapter-1', { takeBack: { undoLast, forget } } as unknown as CleanupDeps, 'REAPER');
  return { command, forget, undo: (stillOpen?: () => boolean) => command.undo!.call(command, outcome, stillOpen) };
}

describe('the undo of a gap apply', () => {
  it('asks in twelves, and a retry asks only for what is left', async () => {
    const undoLast = vi
      .fn(async (_kind: string, _steps: number) => done)
      .mockResolvedValueOnce(done)
      .mockResolvedValueOnce({ ...done, ok: false, message: 'No.' });
    const { undo, forget } = setup(undoLast);
    expect(await undo()).toMatchObject({ ok: false, refusal: { reason: 'No.' } });
    expect(forget).not.toHaveBeenCalled();
    expect(await undo()).toMatchObject({ ok: true });
    expect(undoLast.mock.calls).toEqual([
      ['cut_range', 12],
      ['cut_range', 3],
      ['cut_range', 3],
    ]);
    expect(forget.mock.calls).toEqual([
      ['chapter-1', 'cut2'],
      ['chapter-1', 'cut1'],
    ]);
  });

  it('is kept as unconfirmed when the DAW does not answer', async () => {
    const { undo } = setup(() => Promise.reject(new Error('timed out')));
    expect(await undo()).toMatchObject({ ok: false, refusal: { code: 'daw-unconfirmed' } });
  });

  it('forgets no record once another project is open', async () => {
    const { undo, forget } = setup(async () => done);
    expect(await undo(() => false)).toMatchObject({ ok: false, refusal: { code: 'project-changed' } });
    expect(forget).not.toHaveBeenCalled();
  });

  it('stops being checked against the DAW once the DAW has taken everything back', async () => {
    const { command } = setup(async () => done);
    expect(command.dawSettled?.()).toBe(false);
    await command.undo!.call(command, outcome);
    expect(command.dawSettled?.()).toBe(true);
  });
});

describe('the undo of a lowered stretch or a repaired click', () => {
  const command = (kind: 'breaths' | 'clicks', canUndo: boolean) =>
    applyCleanupCommand(
      kind,
      [],
      {} as never,
      'chapter-1',
      { takeBack: { undoLast: vi.fn(async () => done), forget: vi.fn(), canUndo } } as unknown as CleanupDeps,
      'REAPER',
    );

  it('asks the DAW by its own kind where it can, and otherwise says where to undo', () => {
    expect(command('breaths', true).dawAction?.(outcome)).toEqual({ kind: 'range_gain', steps: 12 });
    expect(command('clicks', true).dawAction?.(outcome)).toEqual({ kind: 'click_repair', steps: 12 });
    expect(command('clicks', false).undo).toBeUndefined();
    expect(command('clicks', false).notUndoableReason).toBe('Use Edit > Undo in REAPER.');
  });
});
