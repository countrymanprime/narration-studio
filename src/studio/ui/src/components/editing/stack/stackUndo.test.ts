import { describe, expect, it, vi } from 'vitest';
import type { DawResult } from '../../../api/contracts/daw';
import type { StackPlan } from '../model/stacking';
import { splitCommand } from '../takes/split/splitCommand';
import { stackCommand, unstackCommand, type StackDone } from './stackCommand';
import type { StackActing } from './stackPlan';

// #5053: a stack, an un-stack and a split are taken back from the app, each by its own kind, and the app's records follow.
const done: DawResult = { ok: true, changed: true, message: 'Done in REAPER.', undoSteps: 1 };
const REAPER: StackActing = { kind: 'daw', dawName: 'REAPER' };
const plan = {
  groups: [{ passage: { id: 'p-1', takes: [{ id: 't-1' }, { id: 't-2' }] }, base: { id: 't-1', start: 10 }, moves: [{ takeId: 't-2', from: 14, to: 10 }] }],
  shift: 0,
  takes: 1,
} as unknown as StackPlan;
const ran: StackDone = { message: 'Done.', takes: 1 };

function deps(undoLast = vi.fn(async () => done), canUndo = true) {
  const log = { editingStackRecord: vi.fn(async () => ({}) as never), editingStackRemove: vi.fn(async () => ({}) as never) };
  return { log, undoLast, deps: { daw: { stackTakes: async () => done, unstackTakes: async () => done, undoLast }, log, canUndo, onChange: vi.fn() } };
}
const ask = { chapterId: 'chapter-1', plan };

describe.each([
  ['stack', stackCommand, 'stack_takes', 'editingStackRemove'],
  ['un-stack', unstackCommand, 'unstack_takes', 'editingStackRecord'],
] as const)('the undo of a %s', (_name, command, kind, record) => {
  it('asks the DAW by its own kind, then puts the records back', async () => {
    const t = deps();
    const made = command(t.deps, REAPER, ask);
    expect(made.dawAction?.(ran)).toEqual({ kind, steps: 1 });
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: true });
    expect(t.undoLast.mock.calls).toEqual([[kind, 1]]);
    expect(t.log[record]).toHaveBeenCalledOnce();
  });

  it('keeps the records when the DAW refuses, and asks it nothing more once it has undone', async () => {
    const t = deps(vi.fn(async () => done).mockResolvedValueOnce({ ...done, ok: false, message: 'No.' }));
    const made = command(t.deps, REAPER, ask);
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: false });
    expect(t.log[record]).not.toHaveBeenCalled();
    t.log[record].mockRejectedValueOnce(new Error('the file is locked'));
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: false, refusal: { reason: 'the file is locked' } });
    expect(made.dawSettled?.()).toBe(true);
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: true });
    expect(t.undoLast).toHaveBeenCalledTimes(2);
  });

  it('has no Undo where the DAW has none to give', () => {
    const made = command(deps(undefined, false).deps, REAPER, ask);
    expect(made.undo).toBeUndefined();
    expect(made.notUndoableReason).toBeTruthy();
  });
});

describe('the undo of a split the DAW made', () => {
  const target = { chapterId: 'chapter-1', takeId: 't-1', label: 'T-1', at: 12 };
  const splitter = { splitTake: async () => done } as never;

  it('asks the DAW for its split_take step', async () => {
    const undoLast = vi.fn(async () => done);
    const made = splitCommand(splitter, { kind: 'daw', dawName: 'REAPER' }, target, undoLast);
    expect(made.dawAction?.(done)).toEqual({ kind: 'split_take', steps: 1 });
    expect(await made.undo!.call(made, done)).toMatchObject({ ok: true });
    expect(undoLast.mock.calls).toEqual([['split_take', 1]]);
  });

  it('has no Undo without one to ask', () => {
    expect(splitCommand(splitter, { kind: 'daw', dawName: 'REAPER' }, target).undo).toBeUndefined();
  });
});
