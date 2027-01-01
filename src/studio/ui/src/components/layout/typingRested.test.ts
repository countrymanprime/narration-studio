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

  it('asks as soon as the field is left', async () => {
    const field = box();
    const ask = vi.fn();
    askWhenNotTyping(ask, new AbortController().signal);
    field.blur();
    await Promise.resolve();
    await Promise.resolve();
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
