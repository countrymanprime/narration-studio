// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { overlay } from '../../../overlay/overlayService';
import type { ChapterRead } from './chapterSource';
import { REREAD_GIVES_UP_MS, useRereadFeedback } from './useRereadFeedback';

// Owner rule: a button never does nothing or looks like it does nothing. Read again is pending until the read comes back, and says so when it found nothing.

const read = (kind: 'ready' | 'empty' | 'unreadable' | 'reading', told = true): ChapterRead =>
  ({ audio: kind === 'unreadable' ? { kind, reason: 'The tracks could not be read: REAPER did not answer.', told } : { kind } }) as ChapterRead;

describe('useRereadFeedback', () => {
  it('is pending from the press until the page reads again, then says there is still no audio', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const onReread = vi.fn();
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', onReread), { initialProps: { r: read('empty') } });
    expect(result.current.rereading).toBe(false);
    act(() => result.current.reread());
    expect(onReread).toHaveBeenCalledTimes(1);
    expect(result.current.rereading).toBe(true);
    rerender({ r: read('empty') });
    expect(result.current.rereading).toBe(false);
    expect(toast).toHaveBeenCalledWith(expect.stringContaining('Chapter One again from the saved project: there is still no audio'));
    toast.mockRestore();
  });

  // #3586 (qa, intent): a read again that fails again is the shared sentence in the note, not a second wording that claims the saved project was read.
  it('answers with the shared sentence, not a claim that the saved project was read, when the tracks could not be read again', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', vi.fn()), { initialProps: { r: read('unreadable') } });
    act(() => result.current.reread());
    rerender({ r: read('unreadable') });
    expect(result.current.rereading).toBe(false);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledWith('The tracks could not be read: REAPER did not answer.');
    toast.mockRestore();
  });

  it('leaves a reason no toast had said to the header’s mark, so one failure is one message', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', vi.fn()), { initialProps: { r: read('unreadable', false) } });
    act(() => result.current.reread());
    rerender({ r: read('unreadable', false) });
    expect(result.current.rereading).toBe(false);
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('says nothing while the tracks are being read: that is no answer about the audio', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', vi.fn()), { initialProps: { r: read('empty') } });
    act(() => result.current.reread());
    rerender({ r: read('reading') });
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('says nothing when the read found audio: the note goes and the script fills', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', vi.fn()), { initialProps: { r: read('empty') } });
    act(() => result.current.reread());
    rerender({ r: read('ready') });
    expect(result.current.rereading).toBe(false);
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('says nothing for a read the narrator did not ask for (a save, a focus read)', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { rerender } = renderHook(({ r }) => useRereadFeedback(r, 'Chapter One', vi.fn()), { initialProps: { r: read('empty') } });
    rerender({ r: read('empty') });
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
  });

  it('gives up on a read that never returns: the button stops pending and a toast says the project could not be read', () => {
    vi.useFakeTimers();
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const same = read('empty');
    const { result } = renderHook(() => useRereadFeedback(same, 'Chapter One', vi.fn()));
    act(() => result.current.reread());
    expect(result.current.rereading).toBe(true);
    act(() => {
      vi.advanceTimersByTime(REREAD_GIVES_UP_MS + 10);
    });
    expect(result.current.rereading).toBe(false);
    expect(toast).toHaveBeenCalledWith('The saved project could not be read. Try again.', { tone: 'error' });
    toast.mockRestore();
    vi.useRealTimers();
  });

  it('cuts a very long chapter name so the sentence still ends the way it should', () => {
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => {});
    const { result, rerender } = renderHook(({ r }) => useRereadFeedback(r, 'x'.repeat(11_000), vi.fn()), { initialProps: { r: read('empty') } });
    act(() => result.current.reread());
    rerender({ r: read('empty') });
    const text = toast.mock.calls[0][0] as string;
    expect(text.length).toBeLessThan(160);
    expect(text.endsWith('there is still no audio in it.')).toBe(true);
    toast.mockRestore();
  });
});
