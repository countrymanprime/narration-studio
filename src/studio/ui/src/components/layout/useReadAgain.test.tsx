// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { holdUnreadReports, useReadAgain, useUnreadReport } from './useReadAgain';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const after = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('useReadAgain', () => {
  it('reads nothing while the read works', async () => {
    const read = vi.fn(async () => {});
    renderHook(() => useReadAgain(false, read));
    await after(120_000);
    expect(read).not.toHaveBeenCalled();
  });

  it('reads again after 2 s and 10 s, then once a minute, and says so after the second', async () => {
    const read = vi.fn(async () => {});
    const { result } = renderHook(() => useReadAgain(true, read));
    await after(1999);
    expect(read).toHaveBeenCalledTimes(0);
    await after(1);
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.current.said).toBe(false);
    await after(10_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(result.current.said).toBe(true);
    await after(60_000);
    await after(60_000);
    expect(read).toHaveBeenCalledTimes(4);
    expect(result.current.said).toBe(true);
  });

  it('reads at once when the window comes back, and a read that rejects counts like any other', async () => {
    const read = vi.fn(async () => {
      throw new Error('still down');
    });
    renderHook(() => useReadAgain(true, read));
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(read).toHaveBeenCalledTimes(1);
    await after(2000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('starts over once a read works, not while one that cleared the failure is still out', async () => {
    let answer = () => {};
    const read = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { result, rerender } = renderHook(({ failed }) => useReadAgain(failed, read), { initialProps: { failed: true } });
    await after(2000);
    await act(async () => answer());
    // The second read takes the failure back while it is out, as a reader that clears its error first does: the first still counts.
    await after(10_000);
    rerender({ failed: false });
    rerender({ failed: true });
    await act(async () => answer());
    expect(result.current.said).toBe(true);
    rerender({ failed: false });
    expect(result.current.said).toBe(false);
    rerender({ failed: true });
    expect(result.current.said).toBe(false);
  });

  it('holds what was said while a read that took its failure back is out', async () => {
    let answer = () => {};
    const read = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { result, rerender } = renderHook(({ failed }) => useReadAgain(failed, read), { initialProps: { failed: true } });
    await after(2000);
    await act(async () => answer());
    await after(10_000);
    await act(async () => answer());
    await after(60_000);
    rerender({ failed: false });
    expect(result.current.said).toBe(true);
    await act(async () => answer());
    expect(result.current.said).toBe(false);
  });

  it('answers a press once the read it asked for has answered', async () => {
    let answer = () => {};
    const read = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const { result } = renderHook(() => useReadAgain(true, read));
    const done = vi.fn();
    act(() => void result.current.press().then(done));
    await act(async () => {});
    expect(done).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(done).toHaveBeenCalledOnce();
    expect(result.current.said).toBe(true);
  });
});

// #5247: the Booth holds the message while a take is on; one raised by a read that failed meanwhile comes after it, as a plain one.
describe('holdUnreadReports', () => {
  it('raises nothing while it holds, and says a plain one when the last hold ends', () => {
    const toast = vi.spyOn(overlay, 'toast');
    const release = holdUnreadReports(5000);
    const other = holdUnreadReports(5000);
    const hook = renderHook(() => useUnreadReport('the voice setup'));
    release();
    expect(toast).not.toHaveBeenCalled();
    other();
    expect(toast).toHaveBeenCalledExactlyOnceWith('The voice setup could not be read. The app keeps trying.', expect.objectContaining({ durationMs: 5000 }));
    expect(toast.mock.calls[0]![1]).not.toHaveProperty('tone');
    hook.unmount();
    toast.mockRestore();
  });

  it('rewords a message that is already up when another read joins it', () => {
    const first = renderHook(() => useUnreadReport('the voice setup'));
    const release = holdUnreadReports(5000);
    const second = renderHook(() => useUnreadReport('the pickups'));
    expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toEqual(['The voice setup and the pickups could not be read. The app keeps trying.']);
    release();
    second.unmount();
    first.unmount();
  });
});
