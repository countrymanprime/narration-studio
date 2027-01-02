// @vitest-environment jsdom
// The message of a Booth read that keeps failing, around a take (#5046).
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearToasts, failTwiceMore, fakeClock, toasts, toastTexts } from '../../fixtures/toasts';
import { useUnreadReport } from '../layout/useReadAgain';
import { useBoothReadAgain } from './useBoothReadAgain';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.useRealTimers();
});

const SAID = 'The pickups could not be read. The app keeps trying.';
const failing = () => Promise.reject(new Error('locked'));

function mount(read: () => Promise<unknown> = failing) {
  fakeClock();
  return renderHook(({ hush, quiet }) => useBoothReadAgain(true, read, { name: 'the pickups', hush, quiet }), {
    initialProps: { hush: false, quiet: false },
  });
}

describe('a message already up when a take begins', () => {
  it('stays through the hush', async () => {
    const view = mount();
    await failTwiceMore();
    expect(toastTexts()).toEqual([SAID]);
    view.rerender({ hush: true, quiet: false });
    expect(toastTexts()).toEqual([SAID]);
  });

  it('goes when the read is to be quiet', async () => {
    const view = mount();
    await failTwiceMore();
    view.rerender({ hush: true, quiet: true });
    expect(toastTexts()).toEqual([]);
  });
});

describe('a press while the app’s own read is out', () => {
  it('is answered by that read: a failure is said at once', async () => {
    let refuse = () => {};
    const view = mount(() => new Promise((_, reject) => (refuse = () => reject(new Error('locked')))));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(view.result.current.busy).toBe(true);
    act(() => view.result.current.run());
    await act(async () => refuse());
    expect(toastTexts()).toEqual([SAID]);
  });
});

describe('one message for several reads', () => {
  it('stays an error while one of them is said as an error', () => {
    renderHook(() => {
      useUnreadReport('the pickups', undefined, { plain: { durationMs: 10_000 } });
      useUnreadReport('the credits');
    });
    expect(toasts().map((toast) => toast.tone)).toEqual(['error']);
  });
});
