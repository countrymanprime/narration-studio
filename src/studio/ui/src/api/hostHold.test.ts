import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from './mockApi';
import { withHostHold } from './hostHold';

afterEach(() => vi.useRealTimers());

describe('the held host reads of the mock (#4303)', () => {
  it('answers a held read only after the hold, and the other calls at once', async () => {
    vi.useFakeTimers();
    const api = withHostHold(createMockApi(), '12s');
    const held = vi.fn();
    void api.tracksLive().then(held);
    void api.chapterTrackMapList().then(held);
    const other = await api.bootstrap();
    expect(other).toBeDefined();
    await vi.advanceTimersByTimeAsync(11_900);
    expect(held).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(held).toHaveBeenCalledTimes(2);
  });

  it('is the api itself with no hold', () => {
    const api = createMockApi();
    expect(withHostHold(api, null)).toBe(api);
    expect(withHostHold(api, '0s')).toBe(api);
  });
});
