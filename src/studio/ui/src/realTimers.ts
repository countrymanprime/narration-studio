import { vi } from 'vitest';

/**
 * `vi.useRealTimers()` for a test that had fake ones, after letting them tick once.
 *
 * jsdom 31 runs `requestAnimationFrame` (and the focus fix-up after a focused element is removed) from one interval it starts with the global
 * `setInterval` when the first frame is asked for, and stops it when nothing is pending. Started while fake timers are on, it is a fake interval
 * that never ticks unless the test advances time; its handle stays set, so once timers are real jsdom never starts a real one, and no frame of any
 * later test in the file runs (a Dialog's initial focus, a menu's open: Toast.test and BoothNextPage.test, seen on jsdom 31). One tick under the
 * fake clock runs what is pending and stops it.
 */
export function useRealTimers(): void {
  if (vi.isFakeTimers()) vi.advanceTimersByTime(50);
  vi.useRealTimers();
}
