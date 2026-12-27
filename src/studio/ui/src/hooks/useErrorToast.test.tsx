// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../overlay/overlayService';
import { toasts, toastTexts } from '../fixtures/toasts';
import { TOAST_ERROR_MAX_CHARS, useErrorToast, useOwnToasts } from './useErrorToast';

afterEach(() => vi.restoreAllMocks());

describe('useErrorToast', () => {
  it('toasts a message once, again for a new one, and never an empty one', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const { rerender } = renderHook(({ message }) => useErrorToast(message), { initialProps: { message: '' as string | null } });
    expect(toast).not.toHaveBeenCalled();
    rerender({ message: 'Name is taken.' });
    rerender({ message: 'Name is taken.' });
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('Name is taken.', expect.objectContaining({ tone: 'error' }));
    rerender({ message: null });
    rerender({ message: 'Name is empty.' });
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('gives the toast a Retry that runs the latest function', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ retry }) => useErrorToast('Could not read.', retry), { initialProps: { retry: first } });
    rerender({ retry: second });
    expect(toast).toHaveBeenCalledTimes(1);
    const options = toast.mock.calls[0]![1]!;
    expect(options.action?.label).toBe('Retry');
    options.action!.onAction();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('takes the toast away when the message clears, and replaces its own earlier message', () => {
    const { rerender } = renderHook(({ message }) => useErrorToast(message), { initialProps: { message: 'Gone quiet.' as string | null } });
    expect(toastTexts()).toEqual(['Gone quiet.']);
    rerender({ message: 'Still quiet.' });
    expect(toastTexts()).toEqual(['Still quiet.']);
    rerender({ message: null });
    expect(toastTexts()).toEqual([]);
  });

  // #4045: a take holds the toast back; one the narrator has had is not raised again after every take.
  it('held takes the toast down, does not raise it again, and raises one that arose while held', () => {
    const { rerender } = renderHook(({ message, held }) => useErrorToast(message, undefined, { held }), {
      initialProps: { message: 'Samples not read.' as string | null, held: false },
    });
    act(() => overlay.dismissToast(overlay.getSnapshot().toasts[0]!.id));
    rerender({ message: 'Samples not read.', held: true });
    rerender({ message: 'Samples not read.', held: false });
    expect(toastTexts()).toEqual([]);
    rerender({ message: 'Other failure.', held: true });
    expect(toastTexts()).toEqual([]);
    rerender({ message: 'Other failure.', held: false });
    expect(toastTexts()).toEqual(['Other failure.']);
    act(() => overlay.dismissToast(overlay.getSnapshot().toasts[0]!.id));
  });

  it('says it again when the caller asks, and nothing with no message', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const { result, rerender } = renderHook(({ message }) => useErrorToast(message), { initialProps: { message: 'Could not read.' } });
    act(() => result.current());
    expect(toast).toHaveBeenCalledTimes(2);
    rerender({ message: '' });
    act(() => result.current());
    expect(toast).toHaveBeenCalledTimes(2);
  });

  it('cuts a long message without splitting an emoji across the cut (#3862)', () => {
    const { unmount } = renderHook(() => useErrorToast(`${'a'.repeat(TOAST_ERROR_MAX_CHARS - 1)}${'😀'.repeat(20)}`));
    const text = toastTexts().find((toast) => toast.startsWith('aaa'))!;
    expect(text.endsWith('…')).toBe(true);
    // A lone half of a surrogate pair is drawn as a replacement box.
    expect(text).not.toMatch(/\p{Surrogate}/u);
    expect(Array.from(text).length).toBeLessThanOrEqual(TOAST_ERROR_MAX_CHARS);
    unmount();
  });

  it('takes its toast away with the component, and a Retry held past that raises nothing', () => {
    const retry = vi.fn();
    const { unmount } = renderHook(() => useErrorToast('Left behind.', retry));
    const held = toasts().find((toast) => toast.text === 'Left behind.')!;
    unmount();
    expect(toastTexts()).not.toContain('Left behind.');
    held.action!.onAction();
    expect(toastTexts()).not.toContain('Left behind.');
  });
});

describe('useOwnToasts (#3857)', () => {
  it('takes a failure said where it happened away with the component, and says the component is gone', () => {
    const { result, unmount } = renderHook(() => useOwnToasts());
    const own = result.current;
    overlay.toast('Read failed.', { tone: 'error', topic: own.topic });
    overlay.toast("Another's.", { tone: 'error', topic: 'other' });
    expect(own.alive.current).toBe(true);
    unmount();
    expect(own.alive.current).toBe(false);
    expect(toastTexts()).not.toContain('Read failed.');
    expect(toastTexts()).toContain("Another's.");
    overlay.dismissTopic('other');
  });
});
