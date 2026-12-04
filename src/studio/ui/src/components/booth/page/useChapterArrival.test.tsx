// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHAPTER_ARRIVAL_MS, useChapterArrival } from './useChapterArrival';

afterEach(() => vi.useRealTimers());

const settle = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

describe('a chapter that was asked for and is still arriving', () => {
  it('is pending until its session is registered and ready, and a waiting press then acts through that session, never the one left', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterArrival('chapter-1'));
    const left = vi.fn();
    const arrived = vi.fn();
    const unregisterLeft = result.current.setPress(left, 'chapter-1', () => true);
    expect(result.current.pending()).toBe(false);
    act(() => result.current.begin('chapter-2'));
    expect(result.current.pending()).toBe(true);
    const waited = result.current.wait();
    unregisterLeft();
    let ready = false;
    act(() => void result.current.setPress(arrived, 'chapter-2', () => ready));
    // Registered but not ready (its microphone is not read yet): still waiting.
    await settle(300);
    expect(result.current.pending()).toBe(true);
    ready = true;
    await settle(60);
    await expect(waited).resolves.toBe('go');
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

  it('is never a standing hold: once the chapter is ready nothing is pending', () => {
    const { result } = renderHook(() => useChapterArrival('a'));
    act(() => result.current.begin('b'));
    act(
      () =>
        void result.current.setPress(
          () => undefined,
          'b',
          () => true,
        ),
    );
    expect(result.current.pending()).toBe(false);
  });

  it('a press that waited the limit is told it is late, and the chapter stays pending: the next press waits too and is never released into the chapter being left (B1-W)', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterArrival('chapter-1'));
    const left = vi.fn();
    result.current.setPress(left, 'chapter-1', () => true);
    act(() => result.current.begin('chapter-2'));
    const first = result.current.wait();
    await settle(CHAPTER_ARRIVAL_MS + 1);
    await expect(first).resolves.toBe('late');
    expect(result.current.pending()).toBe(true);
    const second = result.current.wait();
    await settle(CHAPTER_ARRIVAL_MS + 1);
    await expect(second).resolves.toBe('late');
    expect(result.current.pending()).toBe(true);
    expect(left).not.toHaveBeenCalled();
  });

  it('an address that was seen asking for the chapter and then asks for something else cancels the wait, and a waiting press starts nothing', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useChapterArrival('chapter-1'));
    act(() => result.current.begin('chapter-2'));
    // Before the address has asked for it, another address is no cancel (the write is on its way).
    act(() => result.current.noteAsked('chapter-1'));
    expect(result.current.pending()).toBe(true);
    act(() => result.current.noteAsked('chapter-2'));
    const waited = result.current.wait();
    act(() => result.current.noteAsked('chapter-1'));
    await expect(waited).resolves.toBe('cancelled');
    expect(result.current.pending()).toBe(false);
  });

  it('leaving the Booth cancels it', async () => {
    const { result, unmount } = renderHook(() => useChapterArrival('chapter-1'));
    act(() => result.current.begin('chapter-2'));
    const waited = result.current.wait();
    unmount();
    await expect(waited).resolves.toBe('cancelled');
  });
});
