// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clickForPress, forgetEchoClicks, pressAgeMs } from './echoGuard';

/** How long a busy page kept the key waiting. */
const WAITED_MS = 1500;

// A key that presses a button: the click made for it is as old as the key (#5188).
describe('clickForPress', () => {
  let age: number;
  let button: HTMLButtonElement;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    forgetEchoClicks();
    age = -1;
    button = document.body.appendChild(document.createElement('button'));
    button.addEventListener('click', () => (age = pressAgeMs()));
  });
  afterEach(() => {
    button.remove();
    vi.useRealTimers();
  });

  const stalledKey = () => {
    const key = new KeyboardEvent('keydown', { code: 'KeyW' });
    Object.defineProperty(key, 'timeStamp', { value: performance.now() });
    vi.advanceTimersByTime(WAITED_MS);
    window.dispatchEvent(key);
  };
  it('keeps the whole age of the key, the time its handling has taken so far included', () => {
    stalledKey();
    vi.advanceTimersByTime(20);
    clickForPress(button);
    expect(age).toBe(WAITED_MS + 20);
  });

  it('hands the age to its own click only: a later click is as old as itself', () => {
    stalledKey();
    clickForPress(button);
    vi.advanceTimersByTime(1000);
    const click = new MouseEvent('click');
    Object.defineProperty(click, 'timeStamp', { value: performance.now() });
    vi.advanceTimersByTime(300);
    button.dispatchEvent(click);
    expect(age).toBe(300);
  });

  it('carries nothing from a key that is no longer being handled', () => {
    stalledKey();
    vi.advanceTimersByTime(51);
    clickForPress(button);
    // jsdom stamps the scripted click by another clock than the faked one, so it reads as unbelievable: no age.
    expect(age).toBe(0);
  });
});
