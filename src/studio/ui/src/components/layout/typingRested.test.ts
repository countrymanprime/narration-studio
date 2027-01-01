// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askWhenNotTyping } from './typingRested';

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

const box = (): HTMLTextAreaElement => {
  const field = document.body.appendChild(document.createElement('textarea'));
  field.focus();
  return field;
};
const key = (field: HTMLElement) => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));

describe('askWhenNotTyping', () => {
  it('asks at once when the keyboard is not in a text field', () => {
    const ask = vi.fn();
    askWhenNotTyping(ask, new AbortController().signal);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('waits while keys are pressed in a field, then asks once', async () => {
    vi.useFakeTimers();
    const field = box();
    const ask = vi.fn();
    askWhenNotTyping(ask, new AbortController().signal);
    for (let press = 0; press < 4; press++) {
      await vi.advanceTimersByTimeAsync(1000);
      key(field);
    }
    expect(ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('does not ask for leaving the field: a key or a pointer press anywhere starts the wait again', async () => {
    vi.useFakeTimers();
    const field = box();
    const ask = vi.fn();
    askWhenNotTyping(ask, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1000);
    field.blur();
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('waits for another dialog to close, and then for quiet again', async () => {
    vi.useFakeTimers();
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'alertdialog');
    const ask = vi.fn();
    askWhenNotTyping(ask, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(5000);
    expect(ask).not.toHaveBeenCalled();
    dialog.remove();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ask).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(600);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('asks nothing once called off', async () => {
    vi.useFakeTimers();
    box();
    const ask = vi.fn();
    const off = new AbortController();
    askWhenNotTyping(ask, off.signal);
    off.abort();
    await vi.advanceTimersByTimeAsync(5000);
    expect(ask).not.toHaveBeenCalled();
  });
});
