import { describe, expect, it, vi } from 'vitest';
import { cleanUpCommand } from './stackCommand';

// #5053: the hide of the other reads is taken back by its own kind, never another's.
const line = { id: 'p-1', chapterId: 'chapter-1', firstToken: 0, lastToken: 3 };
const done = { ok: true, changed: true, message: 'Muted 1 other take in REAPER.', undoSteps: 1 };

describe('the hide of the other reads', () => {
  it('is taken back as hide_takes, once', async () => {
    const undoLast = vi.fn(async () => done);
    const command = cleanUpCommand({ hideTakes: async () => done, undoLast }, line, 't-1', 1, true);
    const ran = await command.run();
    expect(command.dawAction?.(done)).toEqual({ kind: 'hide_takes', steps: 1 });
    await command.undo!(ran.ok ? ran.value : done);
    expect(undoLast.mock.calls).toEqual([['hide_takes', 1]]);
  });

  it('has no Undo where the DAW has none to give', () => {
    const command = cleanUpCommand({ hideTakes: async () => done, undoLast: vi.fn() }, line, 't-1', 1, false);
    expect(command.undo).toBeUndefined();
    expect(command.notUndoableReason).toBe('The app cannot undo this hide. The reads are muted, not deleted.');
  });
});
