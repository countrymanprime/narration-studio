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
});
