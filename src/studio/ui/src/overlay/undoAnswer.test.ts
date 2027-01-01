// What the undo key, the jump menu and History answer on screen (#4694).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createOverlayService } from './overlayService';

const setup = () => {
  const overlay = createOverlayService();
  const texts = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  return { overlay, texts };
};
const done = () => Promise.resolve({ ok: true as const, value: null });

describe('the answer to an undo by key', () => {
  it('shows a change that had no message of its own, one at a time', () => {
    const { overlay, texts } = setup();
    overlay.sayUndone('Replied in a thread', 1);
    overlay.sayUndone('Changed the type of a mark', 2);
    overlay.sayUndone('Added a mark', 3);
    expect(texts()).toEqual(['Undone: Added a mark']);
    expect(overlay.getSnapshot().announcement).toBe('');
  });

  it("keeps a change's own sentence, and uses History's name where its message only had its own words", () => {
    const { overlay, texts } = setup();
    overlay.toastUndo('Take saved', done, { entry: 1, undone: 'Removed the last take.' });
    overlay.toastUndo('Bookmark deleted.', done, { entry: 2 });
    overlay.settleUndo(() => false);
    overlay.sayUndone('Deleted a bookmark', 2);
    expect(texts()).toEqual(['Undone: Deleted a bookmark']);
    overlay.sayUndone('Saved a take', 1);
    expect(texts()).toEqual(['Removed the last take.']);
  });

  it('is marked as the answer by key, by refusal, from a message button and when it failed, so it is drawn in front (#4781)', async () => {
    const { overlay } = setup();
    const answers = () =>
      overlay
        .getSnapshot()
        .toasts.filter((toast) => toast.answer)
        .map((toast) => toast.text);
    overlay.toast('Bookmark added.');
    overlay.sayUndone('Added a mark', 1);
    expect(answers()).toEqual(['Undone: Added a mark']);
    overlay.sayUndoRefused('The DAW did not answer.');
    expect(answers()).toEqual(['The DAW did not answer.']);
    overlay.toastUndo('Take saved', () => Promise.reject(new Error('down')), { entry: 2 });
    overlay
      .getSnapshot()
      .toasts.find((toast) => toast.text === 'Take saved')!
      .action!.onAction();
    await Promise.resolve();
    await Promise.resolve();
    expect(answers()).toContain('The change could not be undone. It is still there.');
  });

  it('keeps one answer: a later one replaces an earlier one about something else (#4781)', async () => {
    const { overlay, texts } = setup();
    overlay.toastUndo('Take saved', () => Promise.reject(new Error('down')), { entry: 2, topic: 'take' });
    overlay.getSnapshot().toasts[0]!.action!.onAction();
    await Promise.resolve();
    await Promise.resolve();
    overlay.sayUndone('Added a mark', 3);
    expect(texts().filter((text) => text !== 'Take saved')).toEqual(['Undone: Added a mark']);
  });

  it("answers a message's own Undo with the change's name, as the keys do, for every change (#4791)", async () => {
    const { overlay, texts } = setup();
    const names = new Map([
      [1, 'Added the bookmark “once upon”'],
      [2, 'Set the stopping place in Chapter 1'],
    ]);
    const stop = overlay.namesUndone((entry) => names.get(entry));
    for (const [entry, said] of [
      [1, 'Bookmark added.'],
      [2, 'Stopping place marked.'],
      [3, 'Deleted 1 word.'],
    ] as const) {
      overlay.toastUndo(said, done, { entry });
      overlay
        .getSnapshot()
        .toasts.find((toast) => toast.text === said)!
        .action!.onAction();
      await Promise.resolve();
      await Promise.resolve();
      expect(texts()).toContain(`Undone: ${names.get(entry) ?? said}`);
    }
    stop();
    overlay.toastUndo('Bookmark added.', done, { entry: 1 });
    overlay
      .getSnapshot()
      .toasts.find((toast) => toast.text === 'Bookmark added.')!
      .action!.onAction();
    await Promise.resolve();
    await Promise.resolve();
    expect(texts()).toContain('Undone: Bookmark added.');
  });

  it('a slow undo answers without taking a newer message on the same topic, or its Undo', async () => {
    const { overlay, texts } = setup();
    let finish = () => {};
    const slow = () => new Promise<{ ok: true; value: null }>((resolve) => (finish = () => resolve({ ok: true, value: null })));
    overlay.toastUndo('Bookmark added.', slow, { entry: 1, topic: 'bookmark' });
    const first = overlay.getSnapshot().toasts[0]!;
    first.action!.onAction();
    overlay.dismissToast(first.id);
    overlay.toastUndo('Bookmark added.', done, { entry: 2, topic: 'bookmark' });
    finish();
    await Promise.resolve();
    await Promise.resolve();
    expect(texts()).toEqual(['Bookmark added.', 'Undone: Bookmark added.']);
    expect(overlay.getSnapshot().toasts[0]!.action?.label).toBe('Undo');
  });

  it('drops the Undo key from a message once a newer change is made, and gives it back when that is undone (#4740)', () => {
    const { overlay } = setup();
    const gone = () => overlay.getSnapshot().toasts.map((toast) => toast.undo?.keyGone === true);
    overlay.settleUndo(() => true, 1);
    overlay.toastUndo('Bookmark added.', done, { entry: 1, keys: ['Ctrl', 'Z'] });
    expect(gone()).toEqual([false]);
    overlay.settleUndo(() => true, 2);
    expect(gone()).toEqual([true]);
    overlay.settleUndo(() => true, 1);
    expect(gone()).toEqual([false]);
    // Raised after a newer change was already made: no key from the start.
    overlay.settleUndo(() => true, 5);
    overlay.toastUndo('Stopping place marked.', done, { entry: 4 });
    expect(gone()).toEqual([true, true]);
  });

  it("gives an undo's answer up to the message of a newer change, and keeps a refusal and an answer through a plain notice (#4817)", () => {
    const { overlay, texts } = setup();
    overlay.sayUndone('Added a mark', 1);
    overlay.toast('Recording just started.');
    expect(texts()).toEqual(['Undone: Added a mark', 'Recording just started.']);
    overlay.toastUndo('Bookmark added.', done, { entry: 2 });
    expect(texts()).toEqual(['Bookmark added.', 'Recording just started.']);
    expect(overlay.getSnapshot().toasts[0]!.replaces).toBeDefined();
    overlay.sayUndoRefused('Undo the newer change first.');
    overlay.toastUndo('Stopping place marked.', done, { entry: 3 });
    expect(texts()).toContain('Undo the newer change first.');
  });

  it("takes away the undone step's own message and leaves the others", () => {
    const { overlay, texts } = setup();
    overlay.toast('Bookmark added.', { entry: 1 });
    overlay.toast('Marked “tea” as Word stress.', { entry: 2 });
    overlay.settleUndo((entry) => entry !== 2);
    expect(texts()).toEqual(['Bookmark added.']);
  });

  it('keeps a right-to-left name held apart when the cut falls inside it', () => {
    const { overlay, texts } = setup();
    overlay.sayUndone(`Removed \u2068${'ص'.repeat(100)}\u2069.`);
    expect(texts()[0]!.endsWith('…\u2069')).toBe(true);
  });

  it('cuts a very long name, and a refusal takes the same place', () => {
    const { overlay, texts } = setup();
    overlay.sayUndone(`Added “${'long '.repeat(40)}” to the Story Bible`);
    expect(texts()[0]!.length).toBeLessThanOrEqual('Undone: '.length + 80);
    overlay.sayUndoRefused('Nothing to undo');
    expect(texts()).toEqual(['Nothing to undo']);
    overlay.sayUndone('Added a mark');
    expect(texts()).toEqual(['Undone: Added a mark']);
  });
});

// A message's Undo that is not `toastUndo` has to answer for itself (#4791): a new one is added here with how it does.
describe('every Undo button outside toastUndo', () => {
  const ANSWERS: Record<string, string> = {
    'components/project/ProjectPicker.tsx': 'overlay.sayUndone(',
    'components/production/useChapterSyncToast.ts': 'overlay.sayUndone(',
    'components/settings/KeyboardPanel.tsx': "'Shortcuts restored.'",
  };
  const src = join(__dirname, '..');
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory() ? files(join(dir, entry.name)) : /\.tsx?$/.test(entry.name) && !/\.(test|stories)\./.test(entry.name) ? [join(dir, entry.name)] : [],
    );

  it('answers on screen', () => {
    const offering = files(src)
      .filter((file) => /label: 'Undo', onAction|label: 'Undo',\s*\n\s*onAction/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(src, file).replaceAll('\\', '/'))
      .filter((file) => file !== 'overlay/overlayService.ts');
    expect(offering.sort()).toEqual(Object.keys(ANSWERS).sort());
    for (const file of offering) expect(readFileSync(join(src, file), 'utf8'), file).toContain(ANSWERS[file]);
  });
});
