import { describe, expect, it, vi } from 'vitest';
import * as drafts from '../../studio/drafts/unsavedDrafts';
import { SaveTimeout } from '../../studio/drafts/unsavedDrafts';
import { forgetSaveReports, savedSince, saveOrAsk } from './saveOrAsk';

const wanted = () => true;
const overlayWith = (...answers: boolean[]) => ({ confirm: vi.fn(async () => answers.shift() ?? false), toast: vi.fn(), dismissTopic: vi.fn() });
const failing = (times: number) => {
  let left = times;
  return vi.fn(async () => {
    if (left-- > 0) throw new Error('the disk is full');
  });
};

describe('saveOrAsk', () => {
  it('saves without a word when the save works, also on the second try', async () => {
    for (const times of [0, 1]) {
      const overlay = overlayWith();
      const save = failing(times);
      expect(await saveOrAsk(overlay, { of: 'x', failed: 'Not saved', save, wanted })).toBe(true);
      expect(save).toHaveBeenCalledTimes(times + 1);
      expect(overlay.confirm).not.toHaveBeenCalled();
      expect(overlay.toast).not.toHaveBeenCalled();
    }
  });

  it('asks after two failures, saves again on Retry, and stops on Cancel', async () => {
    const yes = overlayWith(true);
    const save = failing(2);
    expect(await saveOrAsk(yes, { of: 'x', failed: 'Not saved', save, wanted })).toBe(true);
    expect(save).toHaveBeenCalledTimes(3);
    expect(yes.confirm).toHaveBeenCalledWith(
      // Neither a press aimed at what was under the dialog nor a held Enter answers it.
      expect.objectContaining({ title: 'Not saved', body: 'the disk is full', confirmLabel: 'Retry', armAfterMs: 500, ignoreEnterAfterMs: 500 }),
    );

    const no = overlayWith(false);
    const never = failing(9);
    expect(await saveOrAsk(no, { of: 'x', failed: 'Not saved', save: never, wanted })).toBe(false);
    expect(never).toHaveBeenCalledTimes(2);
    expect(no.toast).not.toHaveBeenCalled();
  });

  it('asks at once for a change that must not be sent twice', async () => {
    const overlay = overlayWith(false);
    const save = failing(9);
    await saveOrAsk(overlay, { of: 'x', failed: 'Not removed', save, repeatable: false, wanted });
    expect(save).toHaveBeenCalledTimes(1);
    expect(overlay.confirm).toHaveBeenCalledTimes(1);
  });

  it('asks at once about a host that never answered', async () => {
    const overlay = overlayWith(false);
    const save = vi.fn(async () => {
      throw new SaveTimeout();
    });
    await saveOrAsk(overlay, { of: 'x', failed: 'Not saved', save, wanted });
    expect(save).toHaveBeenCalledTimes(1);
    expect(overlay.confirm).toHaveBeenCalledTimes(1);
  });

  it('only reports while the leave question is open, after its own second try', async () => {
    const open = vi.spyOn(drafts, 'leaveQuestionOpen').mockReturnValue(true);
    const overlay = overlayWith(true);
    const save = failing(9);
    expect(await saveOrAsk(overlay, { of: 'x', failed: 'Not saved', save, wanted })).toBe(false);
    expect(save).toHaveBeenCalledTimes(2);
    expect(overlay.confirm).not.toHaveBeenCalled();
    expect(overlay.toast).toHaveBeenCalledWith('Not saved: the disk is full', expect.objectContaining({ tone: 'error' }));
    open.mockRestore();
  });

  it('only reports once there is nothing to ask about', async () => {
    const overlay = overlayWith(true);
    const save = failing(9);
    expect(await saveOrAsk(overlay, { of: 'x', failed: 'Not saved', save, wanted: () => false })).toBe(false);
    expect(save).toHaveBeenCalledTimes(1);
    expect(overlay.confirm).not.toHaveBeenCalled();
    expect(overlay.toast).toHaveBeenCalledWith('Not saved: the disk is full', expect.objectContaining({ tone: 'error' }));
  });

  it('asks only about the newest save of a thing, and Retry saves that one', async () => {
    const overlay = overlayWith(true);
    const older = failing(9);
    const newer = failing(2);
    const [first, second] = await Promise.all([
      saveOrAsk(overlay, { of: 'zoom', failed: 'Not saved', save: older, wanted }),
      saveOrAsk(overlay, { of: 'zoom', failed: 'Not saved', save: newer, wanted }),
    ]);
    expect([first, second]).toEqual([false, true]);
    expect(older).toHaveBeenCalledTimes(1);
    expect(newer).toHaveBeenCalledTimes(3);
    expect(overlay.confirm).toHaveBeenCalledTimes(1);
    expect(overlay.toast).not.toHaveBeenCalled();
  });

  it('takes its message away once everything it was about has saved, or is discarded', async () => {
    const overlay = overlayWith();
    const gone = () => false;
    await saveOrAsk(overlay, { of: 'rows:1', things: ['a', 'b'], failed: 'Not saved', save: failing(1), wanted: gone });
    const { topic } = overlay.toast.mock.calls[0]![1] as { topic: string };
    savedSince(overlay, ['a']);
    expect(overlay.dismissTopic).not.toHaveBeenCalled();
    await saveOrAsk(overlay, { of: 'b', failed: 'Not saved', save: failing(0), wanted: gone });
    expect(overlay.dismissTopic).toHaveBeenCalledWith(topic);

    await saveOrAsk(overlay, { of: 'c', failed: 'Not saved', save: failing(1), wanted: gone });
    overlay.dismissTopic.mockClear();
    forgetSaveReports(overlay);
    expect(overlay.dismissTopic).toHaveBeenCalledWith('save-failed:c');
  });
});
