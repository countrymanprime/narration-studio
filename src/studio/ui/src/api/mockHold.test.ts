import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi } from './mockApi';

afterEach(() => vi.useRealTimers());

// `?mockHold=tracks:12s` (#4303): the host's track and link reads answer late, the way a host busy at launch answers them.
describe('the mock host holding its track and link reads', () => {
  it('answers a held read only after the hold, and the other calls at once', async () => {
    vi.useFakeTimers();
    const api = createMockApi({}, { heldTracksMs: 12_000 });
    const held = vi.fn();
    void api.tracksLive().then(held);
    void api.chapterTrackMapList().then(held);
    void api.chapterTrackLinks().then(held);
    expect(await api.bootstrap()).toBeDefined();
    await vi.advanceTimersByTimeAsync(11_900);
    expect(held).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(held).toHaveBeenCalledTimes(3);
  });

  it('never answers a bare `tracks` hold', async () => {
    vi.useFakeTimers();
    const api = createMockApi({}, { heldTracksMs: Infinity });
    const held = vi.fn();
    void api.tracksLive().then(held);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(held).not.toHaveBeenCalled();
  });

  it('holds nothing without the seed', async () => {
    const api = createMockApi();
    expect((await api.tracksLive()).project).toBeDefined();
  });
});
