// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import type { TracksStamp } from '../../api/contracts/tracks';
import { LAUNCH_CHECK_DELAY_MS, LAUNCH_CHECK_LATEST_MS, STAMP_LIMIT_MS, TRACKS_VERIFY_MS, useTrackFreshness, verdictOf, type Held } from './useTrackFreshness';

const stamp = (over: Partial<TracksStamp> = {}): TracksStamp => ({ saved: '00000000000000aa', live: 'absent', revision: '', ...over });
const REV = '00000000000000ff';

afterEach(cleanup);

// The table of the state matrix (the comment in useTrackFreshness.ts): each row is one case of "may this copy stand in for a read?".
describe('verdictOf', () => {
  const savedTracks: Held = { stamp: stamp(), source: 'saved', revision: '' };
  const liveTracks: Held = { stamp: stamp({ live: 'present', revision: REV }), source: 'live', revision: REV };

  it('is current when nothing the host reads changed and REAPER stands as it did', () => {
    expect(verdictOf('tracks', savedTracks, stamp())).toBe('current');
    expect(verdictOf('tracks', liveTracks, stamp({ live: 'present', revision: REV }))).toBe('current');
    expect(verdictOf('links', { stamp: stamp() }, stamp())).toBe('current');
    expect(verdictOf('links', { stamp: stamp({ live: 'present', revision: REV }) }, stamp({ live: 'present', revision: REV }))).toBe('current');
  });
  it('is changed when a file changed, whoever REAPER is', () => {
    for (const now of [
      stamp({ saved: '00000000000000ab' }),
      stamp({ saved: '00000000000000ab', live: 'present', revision: REV }),
      stamp({ saved: '', live: 'unknown' }),
    ])
      expect(verdictOf('tracks', savedTracks, now)).toBe('changed');
    expect(verdictOf('links', { stamp: stamp() }, stamp({ saved: '00000000000000ab' }))).toBe('changed');
  });
  it('is changed when REAPER has the project open and the copy is the saved file’s, or the other way', () => {
    expect(verdictOf('tracks', savedTracks, stamp({ live: 'present', revision: REV }))).toBe('changed');
    expect(verdictOf('tracks', liveTracks, stamp())).toBe('changed');
    expect(verdictOf('links', { stamp: stamp() }, stamp({ live: 'present', revision: REV }))).toBe('changed');
    expect(verdictOf('links', { stamp: stamp({ live: 'present', revision: REV }) }, stamp())).toBe('changed');
  });
  it('is changed when REAPER’s track list has another revision', () => {
    expect(verdictOf('tracks', liveTracks, stamp({ live: 'present', revision: '00000000000000fe' }))).toBe('changed');
    expect(verdictOf('links', { stamp: stamp({ live: 'present', revision: REV }) }, stamp({ live: 'present', revision: '00000000000000fe' }))).toBe('changed');
  });
  it('stays provisional while the heartbeat is unknown and the files are as they were', () => {
    expect(verdictOf('tracks', savedTracks, stamp({ live: 'unknown' }))).toBe('provisional');
    expect(verdictOf('links', { stamp: stamp() }, stamp({ live: 'unknown' }))).toBe('provisional');
  });
  it('has no basis to trust a part held with no stamp (an older host, a stamp that failed)', () => {
    expect(verdictOf('tracks', undefined, stamp())).toBe('changed');
    expect(verdictOf('tracks', { stamp: null, source: 'saved' }, stamp())).toBe('changed');
    expect(verdictOf('links', { stamp: null }, stamp())).toBe('changed');
  });
});

describe('the freshness hook', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup(
    api: ReturnType<typeof createMockApi>,
    props: {
      watching?: boolean;
      chaptersAnswered?: boolean;
      launchCheck?: boolean;
      initial?: Parameters<typeof useTrackFreshness>[0]['initial'];
      onLinksChanged?: () => void;
    } = {},
  ) {
    const verify = vi.fn();
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const view = renderHook(
      (p: { watching: boolean; chaptersAnswered: boolean }) =>
        useTrackFreshness({ initial: props.initial ?? {}, launchCheck: props.launchCheck ?? true, verify, onLinksChanged: props.onLinksChanged, ...p }),
      {
        wrapper,
        initialProps: { watching: props.watching ?? true, chaptersAnswered: props.chaptersAnswered ?? false },
      },
    );
    return { view, verify };
  }

  it('allows a read with nothing held, and says so without asking the host', async () => {
    const api = createMockApi();
    const asked = vi.spyOn(api, 'tracksStamp');
    const { view } = setup(api);
    await expect(view.result.current.freshness.allow('tracks')).resolves.toBe(true);
    expect(asked).not.toHaveBeenCalled();
  });

  it('allows a read only when the stamp says changed, and confirms when it says current', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const { view } = setup(api, { initial: { tracks: { stamp: now, source: now.live === 'present' ? 'live' : 'saved', revision: now.revision } } });
    await act(async () => expect(await view.result.current.freshness.allow('tracks')).toBe(false));
    expect(view.result.current.confirmedAt).not.toBeNull();
    const moved = createMockApi();
    const { view: other } = setup(moved, { initial: { tracks: { stamp: { ...now, saved: 'ffffffffffffffff' }, source: 'saved', revision: '' } } });
    await act(async () => expect(await other.result.current.freshness.allow('tracks')).toBe(true));
    expect(other.result.current.confirmedAt).toBeNull();
  });

  it('never throws or reads when the stamp fails or hangs: the copy stays provisional', async () => {
    const held = { tracks: { stamp: stamp(), source: 'saved' as const, revision: '' } };
    const failing = createMockApi();
    failing.tracksStamp = () => Promise.reject(new Error('no such binding'));
    const a = setup(failing, { initial: held });
    await act(async () => expect(await a.view.result.current.freshness.allow('tracks')).toBe(false));
    expect(a.view.result.current.confirmedAt).toBeNull();
    const hanging = createMockApi();
    hanging.tracksStamp = () => new Promise(() => {});
    const b = setup(hanging, { initial: held });
    let answer: boolean | undefined;
    void b.view.result.current.freshness.allow('tracks').then((due) => (answer = due));
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_LIMIT_MS - 1));
    expect(answer).toBeUndefined();
    await act(async () => vi.advanceTimersByTimeAsync(2));
    expect(answer).toBe(false);
  });

  it('runs the launch check once, 5 s after the chapter list answered', async () => {
    const { view, verify } = setup(createMockApi());
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(verify).not.toHaveBeenCalled();
    view.rerender({ watching: true, chaptersAnswered: true });
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_DELAY_MS - 1));
    expect(verify).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(verify).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(TRACKS_VERIFY_MS - 100_000));
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('runs the launch check at the latest 60 s after mount when the chapter list never answers, and not at all with no copy', async () => {
    const { verify } = setup(createMockApi());
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS - 1));
    expect(verify).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(verify).toHaveBeenCalledTimes(1);
    const none = setup(createMockApi(), { launchCheck: false });
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS + 1));
    expect(none.verify).not.toHaveBeenCalled();
  });

  it('verifies every TRACKS_VERIFY_MS while watching and visible, not while hidden or unwatched', async () => {
    const { view, verify } = setup(createMockApi(), { launchCheck: false });
    await act(async () => vi.advanceTimersByTimeAsync(TRACKS_VERIFY_MS));
    expect(verify).toHaveBeenCalledTimes(1);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => vi.advanceTimersByTimeAsync(TRACKS_VERIFY_MS));
    expect(verify).toHaveBeenCalledTimes(1);
    visibility.mockReturnValue('visible');
    view.rerender({ watching: false, chaptersAnswered: false });
    await act(async () => vi.advanceTimersByTimeAsync(TRACKS_VERIFY_MS * 2));
    expect(verify).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });

  it('still runs the launch check when the system clock was set back after mount', async () => {
    const { verify } = setup(createMockApi());
    vi.setSystemTime(Date.now() - 3_600_000);
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS + 1));
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('counts the verify wait from the last full read, so a screen leaving and coming back does not start it again', async () => {
    const { view, verify } = setup(createMockApi(), { launchCheck: false });
    await act(async () => vi.advanceTimersByTimeAsync(TRACKS_VERIFY_MS - 60_000));
    view.rerender({ watching: false, chaptersAnswered: false });
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    view.rerender({ watching: true, chaptersAnswered: false });
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('a hung stamp call is shared, not asked again by every read', async () => {
    const api = createMockApi();
    const asked = vi.fn(() => new Promise<never>(() => {}));
    api.tracksStamp = asked;
    const { view } = setup(api);
    const { takeStamp, startStamp } = view.result.current.freshness;
    void takeStamp();
    void takeStamp();
    startStamp();
    expect(asked).toHaveBeenCalledTimes(1);
  });

  it('keeps a stamp only when it settled before the data answered, and none when it settled after', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    let settle: (value: TracksStamp) => void = () => {};
    api.tracksStamp = () => new Promise<TracksStamp>((resolve) => (settle = resolve));
    const { view } = setup(api);
    const dataAnswered = view.result.current.freshness.startStamp();
    // The data answers first; the stamp settles after it, so it may describe a newer host state than the data.
    const lateAnswer = dataAnswered();
    await act(async () => settle(now));
    expect(await lateAnswer).toBeNull();
    // Settled before the data answered: kept.
    api.tracksStamp = async () => now;
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const early = view.result.current.freshness.startStamp();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(await early()).toEqual(now);
  });

  it('confirms the copy only when every part it holds is proved, and takes a part back when a later check says changed', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const source = now.live === 'present' ? ('live' as const) : ('saved' as const);
    const initial = { tracks: { stamp: now, source, revision: now.revision }, links: { stamp: now } };
    const { view } = setup(api, { initial });
    await act(async () => expect(await view.result.current.freshness.allow('links')).toBe(false));
    expect(view.result.current.confirmedAt).toBeNull();
    await act(async () => expect(await view.result.current.freshness.allow('tracks')).toBe(false));
    expect(view.result.current.confirmedAt).not.toBeNull();
    api.tracksStamp = async () => ({ ...now, saved: 'ffffffffffffffff' });
    await act(async () => expect(await view.result.current.freshness.allow('tracks')).toBe(true));
    expect(view.result.current.confirmedAt).toBeNull();
  });

  it('runs the launch check when its timer fires a millisecond early against performance.now', async () => {
    const real = performance.now.bind(performance);
    let skew = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() - skew);
    const { verify } = setup(createMockApi());
    skew = 1;
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS));
    // The timer fired while the monotonic clock was still a millisecond short of the deadline: nothing ran, and nothing was given up.
    expect(verify).not.toHaveBeenCalled();
    skew = 0;
    await act(async () => vi.advanceTimersByTimeAsync(5));
    expect(verify).toHaveBeenCalledTimes(1);
    clock.mockRestore();
  });

  it('does not keep a stamp that settled after the data call was issued, however many equal stamps follow it', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const { view } = setup(api);
    const answers: Array<(value: TracksStamp) => void> = [];
    api.tracksStamp = () => new Promise<TracksStamp>((resolve) => answers.push(resolve));
    const dataAnswered = view.result.current.freshness.startStamp();
    // The data answered first, the host moved on to S', and both the stamp asked with the data and a second one name S': neither is a lower bound of what the data showed.
    const kept = await dataAnswered();
    expect(kept).toBeNull();
    const moved = { ...now, saved: 'moved-on' };
    await act(async () => answers[0]!(moved));
    await act(async () => vi.advanceTimersByTimeAsync(1));
    // A second stamp asked now also names S': equal stamps do not bound the gap between the data's capture and the first stamp's.
    void view.result.current.freshness.takeStamp();
    await act(async () => answers[1]?.(moved));
    view.result.current.freshness.hold('links', { stamp: kept });
    await act(async () => expect(await view.result.current.freshness.allow('links')).toBe(true));
  });

  it('keeps for a read the newest stamp the host had answered before its data call, and a slow stamp costs the next read one extra check only', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const { view } = setup(api);
    void view.result.current.freshness.takeStamp();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    const answered = view.result.current.freshness.startStamp();
    expect(await answered()).toEqual(now);
  });

  it('does not confirm from an answer the track-list event superseded, or from a check that was waiting for its stamp', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const source = now.live === 'present' ? ('live' as const) : ('saved' as const);
    const initial = { tracks: { stamp: now, source, revision: now.revision }, links: { stamp: now } };
    const { view } = setup(api, { initial });
    let settle: (value: TracksStamp) => void = () => {};
    api.tracksStamp = () => new Promise<TracksStamp>((resolve) => (settle = resolve));
    let due: Promise<boolean> = Promise.resolve(false);
    act(() => void (due = view.result.current.freshness.allow('tracks')));
    act(() => view.result.current.freshness.doubt('tracks'));
    await act(async () => settle(now));
    await act(async () => expect(await due).toBe(false));
    expect(view.result.current.confirmedAt).toBeNull();
    // A read that started before the event answers after it: it does not confirm either; one that started after does.
    const stale = view.result.current.freshness.startStamp();
    act(() => view.result.current.freshness.doubt('tracks'));
    act(() => view.result.current.freshness.read('tracks', stale.at));
    act(() => view.result.current.freshness.read('links'));
    expect(view.result.current.confirmedAt).toBeNull();
    const fresh = view.result.current.freshness.startStamp();
    act(() => view.result.current.freshness.read('tracks', fresh.at));
    expect(view.result.current.confirmedAt).not.toBeNull();
  });

  it('pins the full-read bound at five minutes, and runs a verify read at five minutes of fake time and not before', async () => {
    expect(TRACKS_VERIFY_MS).toBe(300_000);
    const { verify } = setup(createMockApi(), { launchCheck: false });
    await act(async () => vi.advanceTimersByTimeAsync(295_000));
    expect(verify).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(5_000));
    expect(verify).toHaveBeenCalledTimes(1);
  });

  it('tracks proved current confirm the links held with them, without a check of the links of their own', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const source = now.live === 'present' ? ('live' as const) : ('saved' as const);
    const { view } = setup(api, { initial: { tracks: { stamp: now, source, revision: now.revision }, links: { stamp: now } } });
    await act(async () => expect(await view.result.current.freshness.allow('tracks')).toBe(false));
    expect(view.result.current.confirmedAt).not.toBeNull();
  });

  it('tracks proved current while the links held say changed: the links are read now, and a links part that is current is not', async () => {
    const api = createMockApi();
    const now = await api.tracksStamp();
    const source = now.live === 'present' ? ('live' as const) : ('saved' as const);
    const other = now.live === 'present' ? stamp() : stamp({ live: 'present', revision: REV });
    const onLinksChanged = vi.fn();
    const changed = setup(api, { initial: { tracks: { stamp: now, source, revision: now.revision }, links: { stamp: other } }, onLinksChanged });
    await act(async () => expect(await changed.view.result.current.freshness.allow('tracks')).toBe(false));
    expect(onLinksChanged).toHaveBeenCalledTimes(1);
    expect(changed.view.result.current.confirmedAt).toBeNull();
    const same = vi.fn();
    const current = setup(api, { initial: { tracks: { stamp: now, source, revision: now.revision }, links: { stamp: now } }, onLinksChanged: same });
    await act(async () => expect(await current.view.result.current.freshness.allow('tracks')).toBe(false));
    expect(same).not.toHaveBeenCalled();
  });

  it('keeps a stamp that settled less than 100 ms ago for the read about to start, and asks again once it is older', async () => {
    const api = createMockApi();
    const asked = vi.spyOn(api, 'tracksStamp');
    const { view } = setup(api);
    await act(async () => void view.result.current.freshness.takeStamp());
    expect(asked).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(50));
    await act(async () => view.result.current.freshness.settle());
    expect(asked).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    await act(async () => view.result.current.freshness.settle());
    expect(asked).toHaveBeenCalledTimes(2);
  });

  it('holds the launch check back while the window is hidden and runs it when it is shown', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const { verify } = setup(createMockApi());
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS + 1));
    expect(verify).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(verify).toHaveBeenCalledTimes(1);
    visibility.mockRestore();
  });
});
