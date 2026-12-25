// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDeepLink } from './useDeepLink';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useDeepLink', () => {
  it('leaves no fade timer behind when the page is left while the row is lit', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div data-row="a"><button></button></div>';
    const setLit = vi.fn();
    const { unmount } = renderHook(() => useDeepLink('a', true, () => {}, setLit));
    expect(setLit).toHaveBeenCalledWith('a');
    unmount();
    vi.advanceTimersByTime(5000);
    // A fade that still ran would set state on a page that is gone (in a test run, after the window is torn down).
    expect(setLit).not.toHaveBeenCalledWith(null);
  });

  it("starts the light over for a second row, so the first row's fade neither ends it early nor outlives the page", () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div data-row="a"><button></button></div><div data-row="b"><button></button></div>';
    const setLit = vi.fn();
    const done = () => {};
    const { rerender, unmount } = renderHook(({ row }) => useDeepLink(row, true, done, setLit), { initialProps: { row: 'a' } });
    vi.advanceTimersByTime(2000);
    rerender({ row: 'b' });
    vi.advanceTimersByTime(500);
    expect(setLit).not.toHaveBeenCalledWith(null);
    // The second light lasts its own full time, then goes out.
    vi.advanceTimersByTime(1699);
    expect(setLit).not.toHaveBeenCalledWith(null);
    vi.advanceTimersByTime(1);
    expect(setLit).toHaveBeenCalledWith(null);
    unmount();
  });

  it('leaves neither fade running when the page is left while the second row is lit', () => {
    vi.useFakeTimers();
    document.body.innerHTML = '<div data-row="a"><button></button></div><div data-row="b"><button></button></div>';
    const setLit = vi.fn();
    const done = () => {};
    const { rerender, unmount } = renderHook(({ row }) => useDeepLink(row, true, done, setLit), { initialProps: { row: 'a' } });
    vi.advanceTimersByTime(100);
    rerender({ row: 'b' });
    unmount();
    vi.advanceTimersByTime(5000);
    expect(setLit).not.toHaveBeenCalledWith(null);
  });
});
