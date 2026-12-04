// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAPTER_ARRIVAL_MS, useChapterArrival } from './useChapterArrival';

afterEach(() => vi.useRealTimers());

describe('a chapter that was asked for and is still arriving', () => {
  it('is pending from the ask until it is on screen, and a waiting press then acts through the session that arrived', async () => {
    const { result, rerender } = renderHook(({ shown }) => useChapterArrival(shown), { initialProps: { shown: 'chapter-1' } });
    const left = vi.fn();
    const arrived = vi.fn();
    const unregisterLeft = result.current.setPress(left, 'chapter-1');
    expect(result.current.pending()).toBe(false);
    act(() => result.current.begin('chapter-2'));
    expect(result.current.pending()).toBe(true);
    const waited = result.current.wait();
    // The chapter changes the session: the old one goes, the new one registers its key.
    unregisterLeft();
    rerender({ shown: 'chapter-2' });
    expect(result.current.pending()).toBe(true);
    act(() => void result.current.setPress(arrived, 'chapter-2'));
    await expect(waited).resolves.toBe(true);
    expect(result.current.pending()).toBe(false);
    result.current.press();
    expect(arrived).toHaveBeenCalledTimes(1);
    expect(left).not.toHaveBeenCalled();
  });

  it('asking for the chapter already on screen starts no wait', () => {
    const { result } = renderHook(() => useChapterArrival('chapter-1'));
    act(() => result.current.begin('chapter-1'));
    expect(result.current.pending()).toBe(false);
  });

  it('is never a standing hold: once the chapter has its session nothing is pending', () => {
    const { result } = renderHook(({ shown }) => useChapterArrival(shown), { initialProps: { shown: 'a' } });
    act(() => result.current.begin('b'));
    act(() => void result.current.setPress(() => undefined, 'b'));
    expect(result.current.pending()).toBe(false);
  });

  it('a chapter that does not arrive in time resolves the wait as not arrived, so the press says so instead of staying silent', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterArrival('chapter-1'));
    act(() => result.current.begin('chapter-2'));
    const waited = result.current.wait();
    await act(async () => void vi.advanceTimersByTime(CHAPTER_ARRIVAL_MS + 1));
    await expect(waited).resolves.toBe(false);
    expect(result.current.pending()).toBe(false);
  });
});
