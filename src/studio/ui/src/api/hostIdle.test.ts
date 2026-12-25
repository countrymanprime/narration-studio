import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOST_LONG_CALL_MS, HOST_QUIET_MS, trackHostCall, whenHostIdle } from './hostIdle';
import { createMockApi } from './mockApi';
import { withCoalescedReads } from './withCoalescedReads';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

/** A call the test answers, and whether the wait that began beside it has ended. */
function held() {
  let answer = (): void => undefined;
  let fail = (): void => undefined;
  const call = new Promise<void>((resolve, reject) => {
    answer = resolve;
    fail = () => reject(new Error('no'));
  });
  call.catch(() => undefined);
  return { call, answer: () => answer(), fail: () => fail() };
}
const waiting = () => {
  const seen = { idle: false };
  void whenHostIdle().then(() => (seen.idle = true));
  return seen;
};

describe('whenHostIdle', () => {
  it('waits for the quiet spell when nothing is out', async () => {
    const seen = waiting();
    await vi.advanceTimersByTimeAsync(HOST_QUIET_MS - 25);
    expect(seen.idle).toBe(false);
    await vi.advanceTimersByTimeAsync(25);
    expect(seen.idle).toBe(true);
  });

  it('waits for a call that is out, answered or refused, and ignores what is not a promise', async () => {
    for (const end of ['answer', 'fail'] as const) {
      const one = held();
      trackHostCall(one.call);
      trackHostCall('not a promise');
      const seen = waiting();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(seen.idle).toBe(false);
      one[end]();
      await vi.advanceTimersByTimeAsync(HOST_QUIET_MS);
      expect(seen.idle).toBe(true);
    }
  });

  it('stops waiting for a call that has been out too long', async () => {
    const one = held();
    trackHostCall(one.call);
    const seen = waiting();
    await vi.advanceTimersByTimeAsync(HOST_LONG_CALL_MS - 100);
    expect(seen.idle).toBe(false);
    await vi.advanceTimersByTimeAsync(HOST_QUIET_MS + 100);
    expect(seen.idle).toBe(true);
    one.answer(); // the record of what is out is the app's: nothing is left in it for the next test
  });

  it('hears of every call made through the app api, reads and writes', async () => {
    for (const name of ['manuscriptChapters', 'saveSettings', 'workspacePeaks'] as const) {
      const one = held();
      const api = withCoalescedReads({ ...createMockApi(), [name]: () => one.call });
      void (api[name] as (arg: string) => Promise<unknown>)('c-1');
      const seen = waiting();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(seen.idle, name).toBe(false);
      one.answer();
      await vi.advanceTimersByTimeAsync(HOST_QUIET_MS);
      expect(seen.idle, name).toBe(true);
    }
  });
});
