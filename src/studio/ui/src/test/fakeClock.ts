import { vi } from 'vitest';

/**
 * A fake clock that moves only when the test or Testing Library's `waitFor` moves it, never with real time (#4187). `waitFor` and `findBy` move a fake clock
 * themselves only when they see Jest's, so this hands them Vitest's under that name. Use it in place of `vi.useFakeTimers({ shouldAdvanceTime: true })`, whose
 * clock also runs on by itself on a loaded machine, past a limit the test meant to stop short of. The test still ends with `vi.useRealTimers()`.
 */
export function installTestClock(): void {
  vi.stubGlobal('jest', { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  vi.useFakeTimers();
}
