// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gesture, serializeGesture } from './gestures';
import { holdKeysUnderAlt, withoutHeldAlt } from './heldAlt';
import { HOLD_ALT_MS, useKeysShown } from './useKeysShown';

// #5144: when the keys show on a held Alt, and what a key pressed under them means.

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  holdKeysUnderAlt(null);
  vi.useRealTimers();
});

const alt = { key: 'Alt', code: 'AltLeft', altKey: true };
const press = (init: KeyboardEventInit) => act(() => void fireEvent.keyDown(document.body, init));
const wait = () => act(() => void vi.advanceTimersByTime(HOLD_ALT_MS));

describe('useKeysShown', () => {
  it('shows on Alt held, and a window that loses focus (Alt+Tab) lets go', () => {
    const { result } = renderHook(() => useKeysShown(false));
    press(alt);
    wait();
    expect(result.current.shown).toBe('held');
    act(() => void fireEvent.blur(window));
    expect(result.current.shown).toBeNull();
  });

  it.each([
    ['Ctrl+Alt, as AltGr arrives', { ...alt, ctrlKey: true }],
    ['AltGraph', { key: 'AltGraph', code: 'AltRight' }],
    ['Alt+Shift', { ...alt, shiftKey: true }],
  ])('shows nothing for %s', (_, init) => {
    const { result } = renderHook(() => useKeysShown(false));
    press(init);
    wait();
    expect(result.current.shown).toBeNull();
  });

  it('shows nothing while off (a take), also what was kept before it', () => {
    const { result, rerender } = renderHook((off: boolean) => useKeysShown(off), { initialProps: false });
    act(() => result.current.toggle());
    expect(result.current.shown).toBe('kept');
    rerender(true);
    expect(result.current.shown).toBeNull();
    press(alt);
    wait();
    act(() => result.current.toggle());
    expect(result.current.shown).toBeNull();
  });
});

describe('a key under a held Alt', () => {
  it('drops its Alt only when a shown key is named by the rest', () => {
    holdKeysUnderAlt(new Set([serializeGesture(gesture('keyboard', 'ArrowLeft'))]));
    const shown = gesture('keyboard', 'ArrowLeft', ['Alt']);
    const other = gesture('keyboard', 'ArrowRight', ['Alt']);
    expect(withoutHeldAlt(other)).toBe(other);
    expect(withoutHeldAlt(shown).modifiers).toEqual([]);
    holdKeysUnderAlt(null);
    expect(withoutHeldAlt(shown)).toBe(shown);
  });
});
