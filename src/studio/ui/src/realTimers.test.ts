// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRealTimers } from './realTimers';

// What `realTimers.ts` is for: jsdom 31 starts the interval that runs its animation frames and its focus fix-up on the global `setInterval`.
const frameFires = (): Promise<boolean> =>
  new Promise((resolve) => {
    const gaveUp = setTimeout(() => resolve(false), 200);
    window.requestAnimationFrame(() => {
      clearTimeout(gaveUp);
      resolve(true);
    });
  });

/** A focused element removed while timers are fake: jsdom asks for a focus fix-up, and starts its interval on the fake clock. */
function removeFocusedElementUnderFakeTimers(): void {
  vi.useFakeTimers();
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  input.remove();
}

afterEach(() => vi.useRealTimers());

describe('useRealTimers', () => {
  it('lets the frames of the next test run after a test that left a focus fix-up pending under fake timers', async () => {
    removeFocusedElementUnderFakeTimers();
    useRealTimers();
    expect(await frameFires()).toBe(true);
  });

  // The last test of the file: it leaves jsdom's interval stuck. When jsdom no longer does, this fails: drop `realTimers.ts` and its uses.
  it('is needed: with the plain call, the frames of every later test stop running (jsdom 31)', async () => {
    removeFocusedElementUnderFakeTimers();
    vi.useRealTimers();
    expect(await frameFires()).toBe(false);
  });
});
