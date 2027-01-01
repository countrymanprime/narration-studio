import { describe, expect, it, vi } from 'vitest';
import { createOverlayService } from '../../../overlay/overlayService';
import { createJournal } from '../../../studio/journal/createJournal';
import { sayTakeMessage } from './takeMessage';

/** A stopped pickup take as the journal holds it: the take in the DAW, then the marks, then the lines. */
async function stopped(title?: string) {
  const overlay = createOverlayService();
  const journal = createJournal({ dawName: () => 'REAPER', dawLastAction: async () => 'this' });
  const entry = async (label: string, daw: boolean) => {
    const done = await journal.act({
      label,
      touches: daw ? ['takes'] : ['pickups'],
      daw,
      ...(daw ? { dawAction: () => ({ kind: 'record_take' as const, steps: 1 }) } : {}),
      run: async () => ({ ok: true as const, value: null }),
      undo: async () => ({ ok: true as const, value: null }),
    });
    return done.ok ? done.value.id : -1;
  };
  const take = await entry('take', true);
  const marks = await entry('marks', false);
  const lines = await entry('lines', false);
  sayTakeMessage(overlay, journal, {
    opener: 'Take saved',
    changes: [
      { kind: 'pickups', entry: marks, count: 1 },
      { kind: 'lines', entry: lines, count: 1 },
    ],
    take: { entry: take, undo: () => journal.undo(take), title },
  });
  // Ctrl+Z, as the app does it.
  const ctrlZ = async () => {
    const newest = journal.newest()!;
    await journal.undo(newest.id);
    overlay.settleUndo(journal.has);
    overlay.sayUndone(newest.label, newest.id);
  };
  const shown = () => overlay.getSnapshot().toasts.map((toast) => [toast.text, toast.action?.label]);
  return { overlay, journal, ctrlZ, shown };
}

describe('sayTakeMessage (#4455)', () => {
  it('one message with one Undo, and three Ctrl+Z each replace it with what is true now', async () => {
    const { ctrlZ, shown } = await stopped();
    expect(shown()).toEqual([['Take saved · 1 pickup marked recorded · 1 suspected line added to Pickups', 'Undo']]);
    await ctrlZ();
    expect(shown()).toEqual([['1 suspected line removed from Pickups. The take is kept.', undefined]]);
    await ctrlZ();
    expect(shown()).toEqual([['1 pickup is open again. The take is kept.', 'Remove the take']]);
    await ctrlZ();
    expect(shown()).toEqual([['Removed the last take.', undefined]]);
  });

  it('names the chapter whose take it removed (#4777)', async () => {
    const { ctrlZ, shown } = await stopped('Chapter 1: Down the Rabbit-Hole');
    await ctrlZ();
    await ctrlZ();
    await ctrlZ();
    expect(shown()).toEqual([['Removed the last take in Chapter 1: Down the Rabbit-Hole.', undefined]]);
  });

  it('its answers take the one place every undo answers in (#4694)', async () => {
    const { overlay, ctrlZ, shown } = await stopped();
    await ctrlZ();
    overlay.sayUndone('Added a bookmark');
    expect(shown()).toEqual([['Undone: Added a bookmark', undefined]]);
  });

  it('Remove the take removes it and says so', async () => {
    const { overlay, journal, ctrlZ, shown } = await stopped();
    await ctrlZ();
    await ctrlZ();
    overlay.getSnapshot().toasts[0].action!.onAction();
    await vi.waitFor(() => expect(shown()).toEqual([['Removed the last take.', undefined]]));
    expect(journal.newest()).toBeNull();
  });

  it('the Undo takes back all of it and says all of it', async () => {
    const { overlay, journal, shown } = await stopped();
    const pressed = overlay.getSnapshot().toasts[0]!;
    pressed.action!.onAction();
    overlay.dismissToast(pressed.id); // as the toast region does on a press
    await vi.waitFor(() =>
      expect(shown()).toEqual([['Removed the last take. 1 pickup is open again and 1 suspected line was removed from Pickups.', undefined]]),
    );
    expect(journal.newest()).toBeNull();
  });
});
