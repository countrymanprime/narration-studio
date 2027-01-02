// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQuietWindow, QUIET_MS, useQuietWindow } from './quietWindow';

afterEach(() => vi.useRealTimers());

describe('the quiet window', () => {
  it('is open for QUIET_MS after start, then closed, and closes at once on reset', () => {
    vi.useFakeTimers();
    const quiet = createQuietWindow();
    expect(quiet.quiet()).toBe(false);
    quiet.start();
    expect(quiet.quiet()).toBe(true);
    vi.advanceTimersByTime(QUIET_MS - 1);
    expect(quiet.quiet()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(quiet.quiet()).toBe(false);
    quiet.start();
    quiet.reset();
    expect(quiet.quiet()).toBe(false);
  });

  it('is over when the clock is set back, not open until it catches up', () => {
    vi.useFakeTimers({ now: 10_000_000 });
    const quiet = createQuietWindow();
    quiet.start();
    vi.setSystemTime(1_000);
    expect(quiet.quiet()).toBe(false);
  });

  // A busy page: the press is made, waits, and only then reaches its handler (#5188).
  const handledAfter = (waited: number, made: () => void) => {
    const press = new MouseEvent('click', { detail: 1 });
    Object.defineProperty(press, 'timeStamp', { value: performance.now() });
    made();
    vi.advanceTimersByTime(waited);
    window.dispatchEvent(press);
  };

  it('counts from when the press was made, not from when a busy page handles it', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const quiet = createQuietWindow();
    quiet.start();
    handledAfter(2 * QUIET_MS, () => {});
    expect(quiet.quiet()).toBe(true);
  });

  it('is quiet for a press made before it opened and handled after', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const quiet = createQuietWindow();
    handledAfter(2 * QUIET_MS, () => {
      vi.advanceTimersByTime(100);
      quiet.start();
    });
    expect(quiet.quiet()).toBe(true);
  });

  it('lets a press made after it closed through, however late it is handled', () => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    const quiet = createQuietWindow();
    quiet.start();
    vi.advanceTimersByTime(QUIET_MS);
    handledAfter(2 * QUIET_MS, () => {});
    expect(quiet.quiet()).toBe(false);
  });

  it('takes its own length', () => {
    vi.useFakeTimers();
    const quiet = createQuietWindow(50);
    quiet.start();
    vi.advanceTimersByTime(50);
    expect(quiet.quiet()).toBe(false);
  });

  it('the hook keeps one window across renders and gives a new mount a closed one', () => {
    const first = renderHook(() => useQuietWindow());
    const held = first.result.current;
    held.start();
    first.rerender();
    expect(first.result.current).toBe(held);
    expect(first.result.current.quiet()).toBe(true);
    first.unmount();
    expect(renderHook(() => useQuietWindow()).result.current.quiet()).toBe(false);
  });
});
