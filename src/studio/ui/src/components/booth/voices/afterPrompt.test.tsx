// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { afterPrompt } from './afterPrompt';

const escape = (): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
};

describe('afterPrompt', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('opens once the time has passed', () => {
    const open = vi.fn();
    afterPrompt(open, 100);
    vi.advanceTimersByTime(100);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('does not open after an Escape, and the Escape is its own (it does not also leave the Booth)', () => {
    const open = vi.fn();
    afterPrompt(open, 100);
    expect(escape().defaultPrevented).toBe(true);
    vi.advanceTimersByTime(200);
    expect(open).not.toHaveBeenCalled();
  });

  it('leaves an Escape to an open popup, and still opens', () => {
    document.body.innerHTML = '<div role="menu"></div>';
    const open = vi.fn();
    afterPrompt(open, 100);
    expect(escape().defaultPrevented).toBe(false);
    vi.advanceTimersByTime(100);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('the returned function cancels it', () => {
    const open = vi.fn();
    afterPrompt(open, 100)();
    vi.advanceTimersByTime(200);
    expect(open).not.toHaveBeenCalled();
  });
});
