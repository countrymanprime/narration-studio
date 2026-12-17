// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { mockDocumentId } from '../../api/mockHost/state';
import { projectStorageKey } from '../../projectFolder';
import { LIVE_TRACKS_SAVED_POLL_MS, liveTracksBackoffMs } from '../engine/useLiveTracks';
import { ProjectTrackProviders, useChapterTrackState, type ChapterTrackState } from './ChapterTrackState';
import { readTrackCopy, PROJECT_KEY_COPY, TRACK_COPY_INDEX_KEY } from './trackCopy';
import { LAUNCH_CHECK_LATEST_MS, STAMP_LIMIT_MS, STAMP_SETTLE_MS } from './useTrackFreshness';

const FOLDER = 'C:/Projects/Alice';

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete window.__NARRATION_MOCK_DAW__;
});

type Api = ReturnType<typeof createMockApi>;
type Watch = { items?: boolean; detail?: boolean; enabled?: boolean };

/** One launch of the page: the provider over the mock host, and one screen watching as `watches` says. A second `launch` on the same api is a relaunch. */
function launch(
  api: Api,
  { watches = [{ items: false }], documentId = mockDocumentId, enabled = true }: { watches?: Watch[]; documentId?: string; enabled?: boolean } = {},
) {
  const notify = vi.fn();
  const seen: { current?: ChapterTrackState } = {};
  function Screen({ items, detail, enabled: own }: Watch) {
    const state = useChapterTrackState(detail ? { tracks: false, detail: true } : { items, enabled: own });
    if (!detail) seen.current = state;
    return null;
  }
  const tree = (list: Watch[]) => (
    <ApiProvider api={api}>
      <ProjectTrackProviders projectFolder={FOLDER} enabled={enabled} notify={notify} documentId={documentId}>
        {list.map((watch, i) => (
          <Screen key={i} {...watch} />
        ))}
      </ProjectTrackProviders>
    </ApiProvider>
  );
  const view = render(tree(watches));
  return { seen, notify, rerender: (list: Watch[]) => view.rerender(tree(list)), unmount: view.unmount };
}

const calls = (api: Api) => ({
  tracks: vi.spyOn(api, 'tracksLive'),
  links: vi.spyOn(api, 'chapterTrackMapList'),
  detail: vi.spyOn(api, 'chapterTrackLinks'),
  stamp: vi.spyOn(api, 'tracksStamp'),
});

/** The first launch, to the point where its copy is on disk, then closed. */
async function firstRun(api: Api, watches: Watch[] = [{ items: false }, { detail: true }]) {
  const run = launch(api, { watches });
  await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
  await waitFor(() => expect(run.seen.current?.linksReadAt).not.toBeNull());
  // The first read of a launch waited for its stamp, so the copy is written by that read alone: no Refresh, focus or timer follows.
  await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.links?.stamp).toBeTruthy());
  await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.tracks?.stamp).toBeTruthy());
  run.unmount();
  const copy = readTrackCopy(FOLDER, mockDocumentId);
  expect(copy?.tracks && copy.links?.details).toBeTruthy();
  return copy!;
}

describe('the relaunch from the copy of the last run', () => {
  it('paints the outline, the links and the detail with no data call, and never sets readAt', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const copy = await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api, { watches: [{ items: false }, { detail: true }] });
    // The first render, before anything is awaited.
    expect(run.seen.current?.fromCopy).toBe(true);
    expect(run.seen.current?.outline?.tracks.map((t) => t.guid)).toEqual(copy.tracks!.outline.map((t) => t.guid));
    expect(run.seen.current?.mappings).toEqual(copy.links!.mappings);
    expect(run.seen.current?.details).toEqual(copy.links!.details);
    expect(run.seen.current?.linksPending).toBe(false);
    expect(run.seen.current?.linksReadAt).toBe(copy.links!.readAt);
    expect(run.seen.current?.readAt).toBeNull();
    expect(run.seen.current?.project).toBeUndefined();
    // The stamp says nothing changed: confirmed, and still no read of the host's data.
    await waitFor(() => expect(run.seen.current?.confirmedAt).not.toBeNull());
    expect(spies.stamp).toHaveBeenCalled();
    expect(spies.tracks).not.toHaveBeenCalled();
    expect(spies.links).not.toHaveBeenCalled();
    expect(spies.detail).not.toHaveBeenCalled();
    expect(run.seen.current?.readAt).toBeNull();
    expect(run.notify).not.toHaveBeenCalled();
  });

  it('reads in the background when the stamp changed, and the answer replaces the copy whole (a deleted track does not linger)', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const copy = await firstRun(api);
    const gone = copy.tracks!.outline[0]!.guid;
    const real = api.tracksLive.bind(api);
    api.tracksLive = async () => {
      const answer = await real();
      return { ...answer, project: { ...answer.project, tracks: answer.project.tracks.filter((t) => t.guid !== gone) } };
    };
    // A save in REAPER moved a file the host reads.
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    const run = launch(api, { watches: [{ items: false }] });
    expect(run.seen.current?.outline?.tracks.some((t) => t.guid === gone)).toBe(true);
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    expect(run.seen.current?.fromCopy).toBe(false);
    expect(run.seen.current?.outline?.tracks.some((t) => t.guid === gone)).toBe(false);
    await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.tracks?.outline.some((t) => t.guid === gone)).toBe(false));
  });

  it('asks for the tracks in full when a screen needs their items, and not for one that needs the outline', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const outlineOnly = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(outlineOnly.seen.current?.confirmedAt).not.toBeNull());
    expect(spies.tracks).not.toHaveBeenCalled();
    // An items screen arrives later.
    outlineOnly.rerender([{ items: false }, { items: true }]);
    await waitFor(() => expect(outlineOnly.seen.current?.project).toBeDefined());
    expect(spies.tracks).toHaveBeenCalledTimes(1);
    expect(outlineOnly.seen.current?.readAt).not.toBeNull();
    // Fetched only for their items: the links the stamp vouches for are not read again after them.
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(spies.links).not.toHaveBeenCalled();
    expect(spies.detail).not.toHaveBeenCalled();
    outlineOnly.unmount();
    // An items screen at launch reads once, not twice.
    spies.tracks.mockClear();
    const itemsAtLaunch = launch(api, { watches: [{ items: true }] });
    await waitFor(() => expect(itemsAtLaunch.seen.current?.project).toBeDefined());
    expect(spies.tracks).toHaveBeenCalledTimes(1);
  });

  it('keeps no copy for a project with no DAW file to read (an Audacity project, or none linked)', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    // A screen that says it reads (the Engine panel, where a file gets linked) is not bound by the provider's `enabled`.
    const run = launch(api, { enabled: false, watches: [{ items: true, enabled: true }] });
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    run.unmount();
    expect(window.localStorage.getItem(projectStorageKey(PROJECT_KEY_COPY, FOLDER))).toBeNull();
    expect(window.localStorage.getItem(TRACK_COPY_INDEX_KEY)).toBeNull();
  });

  it('keeps no copy for a project with no document, or of another document', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const noDocument = launch(api, { documentId: '' });
    await waitFor(() => expect(noDocument.seen.current?.readAt).not.toBeNull());
    noDocument.unmount();
    expect(window.localStorage.getItem(projectStorageKey(PROJECT_KEY_COPY, FOLDER))).toBeNull();
    await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    // The host's links answer names the document the page is on (an answer for another is refused), here the replacement manuscript.
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'another-manuscript' });
    const other = launch(api, { documentId: 'another-manuscript' });
    expect(other.seen.current?.fromCopy).toBe(false);
    expect(other.seen.current?.outline).toBeUndefined();
    await waitFor(() => expect(other.seen.current?.readAt).not.toBeNull());
  });
});

describe('the stamp kept with an answer', () => {
  it('is read before the data of its read, for the tracks and for the links', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const spies = calls(api);
    const run = launch(api, { watches: [{ items: true }] });
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    const first = (spy: { mock: { invocationCallOrder: number[] } }) => spy.mock.invocationCallOrder[0]!;
    const stamps = spies.stamp.mock.invocationCallOrder;
    expect(stamps.some((order) => order < first(spies.tracks))).toBe(true);
    expect(stamps.some((order) => order < first(spies.links))).toBe(true);
    expect(stamps.filter((order) => order < first(spies.links)).length).toBeGreaterThanOrEqual(1);
  });

  it('the first read of a launch on a fast host ends with a stamped copy in storage, with no later check', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const run = launch(api, { watches: [{ items: false }, { detail: true }] });
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await waitFor(() => expect(run.seen.current?.linksReadAt).not.toBeNull());
    await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.tracks?.stamp).toBeTruthy());
    await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.links?.stamp).toBeTruthy());
  });

  it('a hung stamp delays the first unforced read by at most the settle bound, and the read still happens, unstamped', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksStamp = () => new Promise(() => {});
    const spies = calls(api);
    const run = launch(api, { watches: [{ items: false }] });
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS - 50));
    expect(spies.tracks).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(spies.tracks).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    expect(spies.stamp).toHaveBeenCalledTimes(1);
  });

  it('a forced read (Refresh) never waits for a stamp that is out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksStamp = () => new Promise(() => {});
    const spies = calls(api);
    const run = launch(api, { watches: [{ items: false }] });
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS + 100));
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    spies.tracks.mockClear();
    spies.links.mockClear();
    act(() => run.seen.current!.refresh());
    expect(spies.tracks).toHaveBeenCalledTimes(1);
    expect(spies.links).toHaveBeenCalledTimes(1);
  });
});

describe('the answers of this run, with no copy before them', () => {
  it('a stamp check of the links reads them only when the stamp moved since the read', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const spies = calls(api);
    const run = launch(api, { watches: [{ items: true }, { detail: true }] });
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await waitFor(() => expect(run.seen.current?.details).toBeDefined());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    spies.links.mockClear();
    act(() => run.seen.current!.checkLinks());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(spies.links).not.toHaveBeenCalled();
    const chapter = (await api.chapterTrackLinks()).chapters[0]!;
    await api.chapterTrackUnlink(chapter.chapterId);
    act(() => run.seen.current!.checkLinks());
    await waitFor(() => expect(spies.links).toHaveBeenCalled());
  });
});

describe('the freshness triggers on a relaunch', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('a returning window and the timer check the stamp and read nothing while it says unchanged', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(10));
    const stamps = spies.stamp.mock.calls.length;
    act(() => void window.dispatchEvent(new Event('focus')));
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_TRACKS_SAVED_POLL_MS));
    // The focus asked once, and the timer (every 30 s while REAPER's revision is known) once more.
    expect(spies.stamp.mock.calls.length).toBeGreaterThan(stamps + 1);
    expect(spies.tracks).not.toHaveBeenCalled();
    expect(spies.links).not.toHaveBeenCalled();
    expect(run.seen.current?.readAt).toBeNull();
  });

  it('a read that follows a stamp check that said changed reuses that stamp: at most two stamp calls before its data call, and no settle wait', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const real = api.tracksStamp.bind(api);
    let stampCalls = 0;
    api.tracksStamp = async () => {
      stampCalls += 1;
      return { ...(await real()), saved: 'moved-on' };
    };
    const realLive = api.tracksLive.bind(api);
    const stampCallsAtData: number[] = [];
    api.tracksLive = (...args) => {
      stampCallsAtData.push(stampCalls);
      return realLive(...args);
    };
    launch(api);
    await waitFor(() => expect(stampCallsAtData.length).toBeGreaterThan(0));
    expect(stampCallsAtData[0]).toBeLessThanOrEqual(2);
  });

  it('an unforced read still in its settle window issues no data call after the provider unmounts or the last watcher leaves', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const spies = calls(api);
    spies.stamp.mockImplementation(() => new Promise(() => {}));
    const left = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS - 100));
    left.unmount();
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS + 100));
    expect(spies.tracks).not.toHaveBeenCalled();
    expect(spies.links).not.toHaveBeenCalled();
    // The same when the screen leaves and the provider stays.
    const api2 = createMockApi({}, { voiceFolders: true });
    const spies2 = calls(api2);
    spies2.stamp.mockImplementation(() => new Promise(() => {}));
    const run = launch(api2);
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS - 100));
    run.rerender([]);
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_SETTLE_MS + 100));
    expect(spies2.tracks).not.toHaveBeenCalled();
    expect(spies2.links).not.toHaveBeenCalled();
  });

  it('a stamp that fails or hangs is never a message: the copy stays provisional and the next tick asks again', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    spies.stamp.mockImplementation(() => Promise.reject(new Error('The host has no such binding.')));
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_TRACKS_SAVED_POLL_MS));
    expect(run.notify).not.toHaveBeenCalled();
    expect(run.seen.current?.confirmedAt).toBeNull();
    expect(run.seen.current?.fromCopy).toBe(true);
    expect(spies.tracks).not.toHaveBeenCalled();
    spies.stamp.mockImplementation(() => new Promise(() => {}));
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_LIMIT_MS * 2));
    expect(run.notify).not.toHaveBeenCalled();
    spies.stamp.mockRestore();
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_TRACKS_SAVED_POLL_MS));
    expect(run.seen.current?.confirmedAt).not.toBeNull();
  });

  it('a copy is provisional while REAPER’s heartbeat is unknown, and the first track-list event reads in full, tracks then links', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const real = api.tracksStamp.bind(api);
    let unknown = true;
    api.tracksStamp = async () => (unknown ? { ...(await real()), live: 'unknown' as const, revision: '' } : real());
    const tracksLive = vi.spyOn(api, 'tracksLive');
    const links = vi.spyOn(api, 'chapterTrackMapList');
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_TRACKS_SAVED_POLL_MS));
    expect(run.seen.current?.confirmedAt).toBeNull();
    expect(tracksLive).not.toHaveBeenCalled();
    unknown = false;
    act(() => window.__NARRATION_MOCK_DAW__!.addTrackInDaw('Added in REAPER'));
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await waitFor(() => expect(links).toHaveBeenCalled());
    expect(tracksLive.mock.invocationCallOrder[0]).toBeLessThan(links.mock.invocationCallOrder[0]!);
  });

  // The stamp lies when a file changed and nothing a stamp is made of did: a take's source moved outside the app, a save inside one mtime tick.
  it('a lying stamp converges at the launch check, and Refresh ends it at once', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const copy = await firstRun(api);
    const before = copy.tracks!.outline.length;
    window.__NARRATION_MOCK_DAW__!.changeQuietly();
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api, { watches: [{ items: false }, { detail: true }] });
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_TRACKS_SAVED_POLL_MS));
    // The stamp says unchanged, so the copy still shows the old tracks.
    expect(spies.tracks).not.toHaveBeenCalled();
    expect(run.seen.current?.outline?.tracks).toHaveLength(before);
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS));
    await waitFor(() => expect(run.seen.current?.outline?.tracks).toHaveLength(before + 1));
    expect(spies.tracks).toHaveBeenCalled();
    expect(spies.links).toHaveBeenCalled();
    expect(run.seen.current?.fromCopy).toBe(false);
  });

  it('Refresh is a forced read: it ignores an unchanged stamp', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const copy = await firstRun(api);
    window.__NARRATION_MOCK_DAW__!.changeQuietly();
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(run.seen.current?.outline?.tracks).toHaveLength(copy.tracks!.outline.length);
    act(() => run.seen.current!.refresh());
    await waitFor(() => expect(run.seen.current?.outline?.tracks).toHaveLength(copy.tracks!.outline.length + 1));
  });

  it('a Refresh and a track-list event start the data reads while the stamp call is still out', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    let fire = () => {};
    const subscribe = api.subscribeTracksChanged.bind(api);
    api.subscribeTracksChanged = (onUpdate) => {
      fire = () => onUpdate({ revision: '', reason: 'changed' } as never);
      return subscribe(onUpdate);
    };
    api.tracksStamp = () => new Promise(() => {});
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    act(() => run.seen.current!.refresh());
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(spies.tracks).toHaveBeenCalled();
    expect(spies.links).toHaveBeenCalled();
    // The answers go without the stamp.
    await act(async () => vi.advanceTimersByTimeAsync(350));
    spies.tracks.mockClear();
    spies.links.mockClear();
    act(() => fire());
    await act(async () => vi.advanceTimersByTimeAsync(400));
    expect(spies.tracks).toHaveBeenCalled();
    expect(spies.links).toHaveBeenCalled();
    // Only one stamp call was ever out: the hung one is shared.
    expect(spies.stamp).toHaveBeenCalledTimes(1);
  });

  it('a track-list event reads the links after the tracks even when the stamp says the links are current', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    let fire = () => {};
    const subscribe = api.subscribeTracksChanged.bind(api);
    api.subscribeTracksChanged = (onUpdate) => {
      fire = () => onUpdate({ revision: '', reason: 'changed' } as never);
      return subscribe(onUpdate);
    };
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(spies.links).not.toHaveBeenCalled();
    act(() => fire());
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await waitFor(() => expect(spies.links).toHaveBeenCalled());
  });

  it('the stamp of a links read is asked for before its data is', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const run = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(run.seen.current?.linksReadAt).not.toBeNull());
    await act(async () => vi.advanceTimersByTimeAsync(STAMP_LIMIT_MS));
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    await act(async () => {
      await run.seen.current!.refreshLinks();
    });
    expect(spies.stamp).toHaveBeenCalled();
    expect(spies.links).toHaveBeenCalled();
    expect(spies.stamp.mock.invocationCallOrder[0]).toBeLessThan(spies.links.mock.invocationCallOrder[0]!);
  });

  it('the launch check reads the links whatever happens to the tracks read', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    api.tracksLive = async () => {
      throw new Error('REAPER went away');
    };
    const links = vi.spyOn(api, 'chapterTrackMapList');
    launch(api);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(links).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(LAUNCH_CHECK_LATEST_MS));
    await waitFor(() => expect(links).toHaveBeenCalled());
  });

  it('checkLinks reads the links only when the stamp says they changed', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const spies = calls(api);
    Object.values(spies).forEach((spy) => spy.mockClear());
    const run = launch(api, { watches: [{ detail: true }, { items: false }] });
    await act(async () => vi.advanceTimersByTimeAsync(50));
    act(() => run.seen.current!.checkLinks());
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(spies.links).not.toHaveBeenCalled();
    api.tracksStamp = async () => ({ saved: 'ffffffffffffffff', live: 'absent', revision: '' });
    act(() => run.seen.current!.checkLinks());
    await waitFor(() => expect(spies.links).toHaveBeenCalled());
  });
});

describe('what the copy keeps and what it is confirmed by', () => {
  it('a plain links read after a detail read keeps the detail in the copy', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const first = await firstRun(api);
    const run = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(run.seen.current?.linksReadAt).not.toBeNull());
    await act(async () => {
      await run.seen.current!.refreshLinks();
    });
    run.unmount();
    const stored = readTrackCopy(FOLDER, mockDocumentId)!;
    expect(stored.links?.details).toEqual(first.links!.details);
  });

  it('a failed tracks read leaves the copy unconfirmed even when the links read answered', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    const real = api.tracksStamp.bind(api);
    api.tracksStamp = async () => ({ ...(await real()), saved: 'moved-on' });
    api.tracksLive = async () => {
      throw new Error('REAPER went away');
    };
    const links = vi.spyOn(api, 'chapterTrackMapList');
    const run = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(links).toHaveBeenCalled());
    await act(async () => new Promise((r) => setTimeout(r, 50)));
    expect(run.seen.current?.readAt).toBeNull();
    expect(run.seen.current?.fromCopy).toBe(true);
    expect(run.seen.current?.confirmedAt).toBeNull();
  });
});

describe('what a detail names and what a slow stamp may vouch for', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('drops a detail read before a tracks answer when a plain links read follows it, instead of keeping it under a fresh stamp', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const run = launch(api, { watches: [{ items: false }, { detail: true }] });
    await waitFor(() => expect(run.seen.current?.details).toBeDefined());
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    // The screen that wanted the detail leaves; a track is added in REAPER, so the tracks are read and the links with them, plain.
    run.rerender([{ items: false }]);
    await act(async () => vi.advanceTimersByTimeAsync(10));
    act(() => window.__NARRATION_MOCK_DAW__!.addTrackInDaw('Added in REAPER'));
    await waitFor(() => expect(run.seen.current?.details).toBeUndefined());
    run.unmount();
    expect(readTrackCopy(FOLDER, mockDocumentId)?.links?.details).toBeUndefined();
  });

  it('a read whose stamp answers 400 ms late still keeps it, so the ticks that follow do not read the tracks again', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.tracksStamp.bind(api);
    api.tracksStamp = () => new Promise((resolve) => setTimeout(() => resolve(real()), 400));
    const tracksLive = vi.spyOn(api, 'tracksLive');
    const run = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(run.seen.current?.readAt).not.toBeNull());
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(tracksLive.mock.calls.length).toBeLessThanOrEqual(2);
    await waitFor(() => expect(readTrackCopy(FOLDER, mockDocumentId)?.tracks?.stamp).toBeTruthy());
  });
});

describe('a copy proved current stops being so when REAPER says the tracks changed', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));

  it('takes the confirmation back at a track-list event while the read it asks for has not answered', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    await firstRun(api);
    api.tracksLive = () => new Promise(() => {});
    const run = launch(api);
    await waitFor(() => expect(run.seen.current?.confirmedAt).not.toBeNull());
    act(() => window.__NARRATION_MOCK_DAW__!.addTrackInDaw('Added in REAPER'));
    await waitFor(() => expect(run.seen.current?.confirmedAt).toBeNull());
    expect(run.seen.current?.live.copy?.confirmedAt).toBeNull();
  });
});

describe('a forced detail read that hangs', () => {
  it('does not make the links pending for a screen that wants no detail, once the links are known', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.chapterTrackLinks = () => new Promise(() => {});
    const run = launch(api, { watches: [{ items: false }] });
    await waitFor(() => expect(run.seen.current?.linksReadAt).not.toBeNull());
    // A screen that wants the detail arrives: the detail is read now, and never answers.
    run.rerender([{ items: false }, { detail: true }]);
    await act(async () => new Promise((r) => setTimeout(r, 100)));
    expect(run.seen.current?.details).toBeUndefined();
    expect(run.seen.current?.linksPending).toBe(false);
  });
});

describe('the manuscript is replaced while the screens stay mounted (#4303)', () => {
  function mountWith(api: Api, documentId: string) {
    const seen: { current?: ChapterTrackState } = {};
    const notify = vi.fn();
    function Screen() {
      seen.current = useChapterTrackState({ items: false });
      return null;
    }
    const tree = (id: string) => (
      <ApiProvider api={api}>
        <ProjectTrackProviders projectFolder={FOLDER} enabled notify={notify} documentId={id}>
          <Screen />
        </ProjectTrackProviders>
      </ApiProvider>
    );
    const view = render(tree(documentId));
    return { seen, notify, rerender: (id: string) => view.rerender(tree(id)) };
  }

  it('drops the old document id and links, reads the new document, and writes nothing under it until that read answers', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    let host = 'doc-A';
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: host });
    const { seen, rerender } = mountWith(api, 'doc-A');
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    await expect(seen.current!.readDocumentId()).resolves.toBe('doc-A');
    // The first read of a launch waits for its stamp, so the copy is written by that read alone.
    await waitFor(() => expect(readTrackCopy(FOLDER, 'doc-A')?.links).toBeTruthy());
    host = 'doc-B';
    const links = vi.spyOn(api, 'chapterTrackMapList');
    rerender('doc-B');
    expect(readTrackCopy(FOLDER, 'doc-B')?.links).toBeUndefined();
    expect(readTrackCopy(FOLDER, 'doc-B')?.tracks).toBeUndefined();
    await waitFor(() => expect(links).toHaveBeenCalled());
    await expect(seen.current!.readDocumentId()).resolves.toBe('doc-B');
    await waitFor(() => expect(readTrackCopy(FOLDER, 'doc-B')?.links).toBeTruthy());
  });

  it('shows none of the old document’s links the moment the document changes, whatever the new document’s read does', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-A' });
    const { seen, rerender } = mountWith(api, 'doc-A');
    await waitFor(() => expect(seen.current?.mappings.length).toBeGreaterThan(0));
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    // The new document's links never answer: nothing of doc-A may stay on the screen while they are out.
    api.chapterTrackMapList = () => new Promise(() => {});
    rerender('doc-B');
    await waitFor(() => expect(seen.current?.mappings).toEqual([]));
    expect(seen.current?.linksReadAt).toBeNull();
  });

  it('a links read still out for the old document when the document changes is not applied when it answers', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let answerA: (() => void) | undefined;
    let calls = 0;
    api.chapterTrackMapList = async () => {
      calls += 1;
      if (calls === 1) {
        const answer = await real();
        await new Promise<void>((resolve) => (answerA = resolve));
        return { ...answer, documentId: 'doc-A' };
      }
      throw new Error('doc-B is not readable');
    };
    const { seen, rerender } = mountWith(api, 'doc-A');
    await waitFor(() => expect(answerA).toBeDefined());
    rerender('doc-B');
    await act(async () => void answerA?.());
    await act(async () => new Promise((r) => setTimeout(r, 100)));
    expect(seen.current!.mappings).toEqual([]);
    await expect(seen.current!.readDocumentId()).rejects.toThrow();
    expect(readTrackCopy(FOLDER, 'doc-A')?.links).toBeUndefined();
  });

  it('a detail read before a tracks answer that came while it was out is not kept by the next plain read', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const realLinks = api.chapterTrackLinks.bind(api);
    let release: (() => void) | undefined;
    let first = true;
    api.chapterTrackLinks = async () => {
      const answer = await realLinks();
      if (first) {
        first = false;
        await new Promise<void>((resolve) => (release = resolve));
      }
      return answer;
    };
    const run = launch(api, { watches: [{ items: false }, { detail: true }] });
    await waitFor(() => expect(release).toBeDefined());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 150)));
    await act(async () => void release?.());
    await waitFor(() => expect(run.seen.current?.details).toBeDefined());
    // The tracks answered while the detail was out, so the detail names tracks that may have changed: a screen that wants no detail reads plain, and the detail is dropped.
    run.rerender([{ items: false }]);
    await act(async () => {
      await run.seen.current!.refreshLinks();
    });
    expect(run.seen.current?.details).toBeUndefined();
    run.unmount();
  });

  it('a change still out for the old document when the document changes is not shown or stored under the new one when it answers', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    let host = 'doc-A';
    const real = api.chapterTrackMapList.bind(api);
    // The other manuscript has its own links: the mock host's one store is doc-A's.
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: host, mappings: host === 'doc-A' ? (await real()).mappings : [] });
    const realSet = api.chapterTrackSet.bind(api);
    let answerSet: (() => void) | undefined;
    api.chapterTrackSet = async (chapterId, trackGuid) => {
      const result = await realSet(chapterId, trackGuid);
      await new Promise<void>((resolve) => (answerSet = resolve));
      return { ...result, documentId: 'doc-A' };
    };
    const { seen, rerender } = mountWith(api, 'doc-A');
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    let change: Promise<unknown> = Promise.resolve();
    act(() => {
      change = api.chapterTrackSet('chapter-1', 'guid-x');
    });
    await waitFor(() => expect(answerSet).toBeDefined());
    host = 'doc-B';
    rerender('doc-B');
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    await act(async () => {
      answerSet?.();
      const result = (await change) as Awaited<ReturnType<typeof api.chapterTrackSet>>;
      seen.current!.applyMappings(result.mappings, result.documentId);
    });
    expect(seen.current!.mappings.map((m) => m.trackGuid)).not.toContain('guid-x');
    expect(readTrackCopy(FOLDER, 'doc-B')?.links?.mappings.map((m) => m.trackGuid) ?? []).not.toContain('guid-x');
  });

  it('a links read answered for another document than the page’s is read again on the backoff instead of staying pending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-OLD' });
    const links = vi.spyOn(api, 'chapterTrackMapList');
    mountWith(api, 'doc-NEW');
    await waitFor(() => expect(links).toHaveBeenCalled());
    const before = links.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(liveTracksBackoffMs(2) + 500));
    expect(links.mock.calls.length).toBeGreaterThan(before);
  });

  it('a links read answered for another document than the page’s is not stored', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-OLD' });
    const { seen } = mountWith(api, 'doc-NEW');
    await act(async () => new Promise((r) => setTimeout(r, 100)));
    // An answer for the old manuscript is neither shown nor stored under the new one.
    expect(seen.current?.linksReadAt).toBeNull();
    expect(readTrackCopy(FOLDER, 'doc-NEW')?.links).toBeUndefined();
    expect(readTrackCopy(FOLDER, 'doc-NEW')?.tracks).toBeUndefined();
  });

  it('after a document change the tracks part is stored under the new id once its links answered, even with the same mappings', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    let host = 'doc-A';
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: host, mappings: [] });
    const { seen, rerender } = mountWith(api, 'doc-A');
    await waitFor(() => expect(readTrackCopy(FOLDER, 'doc-A')?.tracks).toBeTruthy());
    host = 'doc-B';
    rerender('doc-B');
    await waitFor(() => expect(readTrackCopy(FOLDER, 'doc-B')?.links).toBeTruthy());
    expect(seen.current?.mappings).toEqual([]);
    await waitFor(() => expect(readTrackCopy(FOLDER, 'doc-B')?.tracks).toBeTruthy());
  });

  it('an answer with no document id is accepted when the page has one', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: '' });
    const { seen } = mountWith(api, 'doc-NEW');
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    expect(seen.current?.mappings.length).toBeGreaterThan(0);
    await expect(seen.current!.readDocumentId()).resolves.toBe('doc-NEW');
  });

  it('after the links answered for another document three times in a row the page says they could not be read, once, instead of staying pending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-OLD' });
    const links = vi.spyOn(api, 'chapterTrackMapList');
    const { seen, notify } = mountWith(api, 'doc-NEW');
    await waitFor(() => expect(links).toHaveBeenCalled());
    expect(notify).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(links.mock.calls.length).toBeGreaterThanOrEqual(3);
    expect(seen.current?.linksPending).toBe(false);
    // Said by the toast, not by the in-flow banner a stale state raises over the script.
    expect(seen.current?.linksRefused).toBe(true);
    expect(seen.current?.stale).toBe(false);
    expect(notify.mock.calls.filter(([text]) => text === 'The chapter links could not be read.')).toHaveLength(1);
  });

  it('a Retry pressed on that toast that the host refuses again says so with a toast again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: 'doc-OLD' });
    const { notify } = mountWith(api, 'doc-NEW');
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    const said = () => notify.mock.calls.filter(([text]) => text === 'The chapter links could not be read.');
    expect(said()).toHaveLength(1);
    await act(async () => said()[0][2].onAction());
    await waitFor(() => expect(said()).toHaveLength(2));
  });

  it('an accepted answer after the refusals clears the refused state', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let refusing = true;
    api.chapterTrackMapList = async () => ({ ...(await real()), documentId: refusing ? 'doc-OLD' : 'doc-NEW' });
    const { seen } = mountWith(api, 'doc-NEW');
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(seen.current?.linksRefused).toBe(true);
    refusing = false;
    await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(seen.current?.linksRefused).toBe(false);
    expect(seen.current?.linksReadAt).not.toBeNull();
  });
});
