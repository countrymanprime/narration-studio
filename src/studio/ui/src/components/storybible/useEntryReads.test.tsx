// @vitest-environment jsdom
// #4060: the entry's sections are drawn together, once every read has answered, so none of them pushes what is already shown down.
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SECTIONS_WAIT_MS, useEntryReads, useReportRead } from './useEntryReads';

afterEach(() => vi.useRealTimers());

describe('useEntryReads', () => {
  it('is ready once all the expected sections have answered, and not before', () => {
    const { result } = renderHook(() => useEntryReads(2));
    expect(result.current.ready).toBe(false);
    act(() => result.current.report(true));
    expect(result.current.ready).toBe(false);
    act(() => result.current.report(true));
    expect(result.current.ready).toBe(true);
  });

  it('waits for nothing when the entry has no such section', () => {
    expect(renderHook(() => useEntryReads(0)).result.current.ready).toBe(true);
  });

  it('waits again when a section goes away and comes back', () => {
    const { result } = renderHook(() => useEntryReads(1));
    const section = renderHook(() => useReportRead(result.current.report, true));
    expect(result.current.ready).toBe(true);
    act(() => section.unmount());
    expect(result.current.ready).toBe(false);
  });

  it('does not wait for ever on a read that never answers', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useEntryReads(1));
    act(() => void vi.advanceTimersByTime(SECTIONS_WAIT_MS - 1));
    expect(result.current.ready).toBe(false);
    act(() => void vi.advanceTimersByTime(1));
    expect(result.current.ready).toBe(true);
  });
});
