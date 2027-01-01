import { describe, expect, it, vi } from 'vitest';
import type { DawResult } from '../../../api/contracts/daw';
import { stackPlanOf, type StackPassage, type StackPlan } from '../model/stacking';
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
    expect(await made.undo!.call(made, ran)).toMatchObject({
      ok: false,
      refusal: { reason: 'REAPER took the change back, but the app could not note it: the file is locked. Press Undo again to finish.' },
    });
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

// An un-stack's plan moves each take from the first read's spot back to where it was recorded: taken back, the records say where it was
// recorded again, as before the un-stack.
describe('the records an un-stack undo writes', () => {
  const stacked = (id: string, at: number): StackPassage =>
    ({
      id,
      chapterId: 'chapter-1',
      base: `${id}-1`,
      takes: [
        { id: `${id}-1`, label: 'T-1', start: at, len: 4 },
        { id: `${id}-2`, label: 'T-2', start: at, len: 4 },
      ],
      stack: { offsets: { [`${id}-2`]: 10 } },
    }) as unknown as StackPassage;
  const real = stackPlanOf([stacked('p-1', 10), stacked('p-2', 40)], 'unstack');

  it('keeps the offset each take was stacked with, and a retry writes only what is left', async () => {
    const t = deps();
    const made = unstackCommand(t.deps, REAPER, { chapterId: 'chapter-1', plan: real });
    t.log.editingStackRecord.mockResolvedValueOnce({} as never).mockRejectedValueOnce(new Error('locked'));
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: false });
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: true });
    const written = (t.log.editingStackRecord.mock.calls as unknown as Array<[string, { passageId: string; moves: unknown }]>).map(([, record]) => [
      record.passageId,
      record.moves,
    ]);
    expect(written).toEqual([
      ['p-1', [{ takeId: 'p-1-2', offset: 10 }]],
      ['p-2', [{ takeId: 'p-2-2', offset: 10 }]],
      ['p-2', [{ takeId: 'p-2-2', offset: 10 }]],
    ]);
  });

  it('writes back only the take a partial un-stack moved, at its own offset', async () => {
    const t = deps();
    const passage = {
      ...stacked('p-1', 10),
      takes: [...stacked('p-1', 10).takes, { id: 'p-1-3', label: 'T-3', start: 10, len: 4 }],
      stack: { offsets: { 'p-1-2': 6, 'p-1-3': 12 } },
    } as unknown as StackPassage;
    const made = unstackCommand(t.deps, REAPER, { chapterId: 'chapter-1', plan: stackPlanOf([passage], 'unstack', ['p-1-3']) });
    expect(await made.undo!.call(made, ran)).toMatchObject({ ok: true });
    expect(t.log.editingStackRecord.mock.calls).toHaveLength(1);
    expect((t.log.editingStackRecord.mock.calls[0] as unknown as [string, { moves: unknown }])[1].moves).toEqual([{ takeId: 'p-1-3', offset: 12 }]);
  });

  it.each([
    ['stack', stackCommand],
    ['un-stack', unstackCommand],
  ] as const)('a %s by a tool that works in several steps has no Undo', (_name, command) => {
    const steps = { kind: 'steps', dawName: 'Audacity', steps: ['a', 'b'] } as unknown as StackActing;
    expect(command(deps().deps, steps, ask).undo).toBeUndefined();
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
