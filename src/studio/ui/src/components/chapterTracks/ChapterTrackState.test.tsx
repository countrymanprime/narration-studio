// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { overlay } from '../../overlay/overlayService';
import { installTestClock } from '../../test/fakeClock';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { TRACKS_READ_TOPIC, LIVE_TRACKS_ABANDON_MS, LIVE_TRACKS_POLL_MS } from '../engine/useLiveTracks';
import { useVoiceSetup } from '../engine/voiceLayout';
import { cachedMatch, rememberMatch } from '../connection/chapterMatchCache';
import type { ChapterTrackMatch } from '../../api/contracts/chapterTrackMap';
import { ChapterTrackStateProvider, ProjectTrackProviders, useChapterTrackState, type ChapterTrackState } from './ChapterTrackState';
import { clearToasts, failTwiceMore, fakeClock, findToast, toastTexts } from '../../fixtures/toasts';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.useRealTimers();
});

const LINKS_SAID = 'The track links could not be read. The app keeps trying. Reason: locked';
const LOCKED_PRESS = 'The chapters’ track links could not be read: locked';

function mount(api: ReturnType<typeof createMockApi>, { enabled = true, watch = true } = {}) {
  const notify = vi.fn();
  const seen: { current?: ChapterTrackState } = {};
  function Watcher() {
    seen.current = useChapterTrackState();
    return null;
  }
  render(
    <ApiProvider api={api}>
      <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled={enabled} notify={notify}>
        {watch && <Watcher />}
      </ChapterTrackStateProvider>
    </ApiProvider>,
  );
  return { notify, seen };
}

describe('the shared chapter-track state', () => {
  it('reads the tracks and the links together once a screen watches', async () => {
    const { seen } = mount(createMockApi({}, { voiceFolders: true }));
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(seen.current?.project?.tracks.length).toBeGreaterThan(0);
    expect(seen.current?.mappings.length).toBeGreaterThan(0);
  });

  // #3269: the host learns which tracks carry which assignment from a read of the tracks, so the setup the pickers show is read again after it.
  it('reads the voice setup again after each read of the tracks, without resetting it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const get = vi.spyOn(api, 'voiceTracksGet');
    const notify = vi.fn();
    const shown: string[] = [];
    function Watcher() {
      useChapterTrackState();
      shown.push(useVoiceSetup().setup.layout);
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ProjectTrackProviders projectFolder="C:/Projects/Alice" enabled notify={notify}>
          <Watcher />
        </ProjectTrackProviders>
      </ApiProvider>,
    );
    await waitFor(() => expect(get.mock.calls.length).toBeGreaterThanOrEqual(2));
    // Once it has said folders it never falls back to flat while it reads again.
    const first = shown.indexOf('folders');
    expect(first).toBeGreaterThanOrEqual(0);
    expect(shown.slice(first).every((layout) => layout === 'folders')).toBe(true);
  });

  // #3275: the check on a link the chapter already has is a press on this one reader, not a read of its own: it reads the tracks and the links
  // again here and answers the project, or says the read failed.
  it('a recheck reads the tracks and the links again through this reader and answers the project', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    const live = vi.spyOn(api, 'tracksLive');
    const links = vi.spyOn(api, 'chapterTrackMapList');
    let answer: Awaited<ReturnType<ChapterTrackState['live']['recheck']>> | undefined;
    await act(async () => {
      answer = await seen.current?.live.recheck();
    });
    expect(live).toHaveBeenCalledTimes(1);
    expect(links).toHaveBeenCalled();
    expect(answer?.failed).toBe(false);
    expect(answer?.project?.tracks.length).toBeGreaterThan(0);
  });

  it('a recheck whose tracks read fails answers failed, and the failure is the one toast', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    api.tracksLive = async () => {
      throw new Error('REAPER is busy');
    };
    let answer: Awaited<ReturnType<ChapterTrackState['live']['recheck']>> | undefined;
    await act(async () => {
      answer = await seen.current?.live.recheck();
    });
    expect(answer?.failed).toBe(true);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('REAPER is busy'), 'error', undefined, undefined, undefined, TRACKS_READ_TOPIC);
  });

  it('a recheck whose links read fails answers failed, with that read as the one toast', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    api.chapterTrackMapList = async () => {
      throw new Error('locked');
    };
    let answer: Awaited<ReturnType<ChapterTrackState['live']['recheck']>> | undefined;
    await act(async () => {
      answer = await seen.current?.live.recheck();
    });
    expect(answer?.failed).toBe(true);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining('locked'), 'error', undefined, undefined, undefined, TRACKS_READ_TOPIC);
  });

  it('reads nothing while no screen watches, or while disabled', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const live = vi.spyOn(api, 'tracksLive');
    const links = vi.spyOn(api, 'chapterTrackMapList');
    mount(api, { watch: false });
    mount(api, { enabled: false });
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(live).not.toHaveBeenCalled();
    expect(links).not.toHaveBeenCalled();
  });

  it('a failed links read is one message with no button, and the state is not ready', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.chapterTrackMapList = async () => {
      throw new Error('locked');
    };
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.linksFailed).toBe(true));
    expect(toastTexts()).toEqual([]);
    await failTwiceMore();
    const said = await findToast(LINKS_SAID);
    expect(said.action).toBeUndefined();
    expect(toastTexts()).toEqual([LINKS_SAID]);
    expect(notify).not.toHaveBeenCalled();
    expect(seen.current?.readAt).toBeNull();
  });

  it('a press of Retry always answers: another toast when the read fails again, and the state is ready once it works', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let failing = true;
    api.chapterTrackMapList = async () => {
      if (failing) throw new Error('locked');
      return real();
    };
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.linksFailed).toBe(true));
    expect(notify).not.toHaveBeenCalled();
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(2));
    expect(notify.mock.calls[1][0]).toBe(LOCKED_PRESS);
    failing = false;
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(notify).toHaveBeenCalledTimes(2);
    expect(seen.current?.stale).toBe(false);
  });

  it('the tracks are read again at once on coming back while a links read is still out (#3850)', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.chapterTrackMapList = () => new Promise(() => {});
    const tracks = vi.fn(async () => Promise.reject(new Error('REAPER is busy')));
    api.tracksLive = tracks;
    mount(api);
    await waitFor(() => expect(tracks).toHaveBeenCalled());
    await act(async () => {});
    const before = tracks.mock.calls.length;
    // At once, not after the hook's own next timed read.
    await act(async () => void window.dispatchEvent(new Event('focus')));
    expect(tracks.mock.calls.length).toBe(before + 1);
  });

  it('a links read that answers after 12 s raises no toast, and the answer applies when it comes', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let release: () => void = () => {};
      api.chapterTrackMapList = () => new Promise((resolve) => (release = () => resolve(real())));
      const { notify, seen } = mount(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(12_000);
      });
      expect(notify).not.toHaveBeenCalled();
      expect(seen.current?.linksPending).toBe(true);
      expect(seen.current?.linksReadAt).toBeNull();
      await act(async () => {
        release();
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(notify).not.toHaveBeenCalled();
      expect(seen.current?.linksPending).toBe(false);
      expect(seen.current?.mappings.length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a links read that never answers is given up quietly after the long bound, and read again', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let calls = 0;
      api.chapterTrackMapList = () => (++calls === 1 ? new Promise(() => {}) : real());
      const { notify, seen } = mount(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS - 1000);
      });
      expect(calls).toBe(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2000);
      });
      expect(notify).not.toHaveBeenCalled();
      expect(seen.current?.stale).toBe(false);
      // The next answer of the tracks starts the read again, and it lands.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS);
      });
      expect(calls).toBeGreaterThan(1);
      expect(seen.current?.mappings.length).toBeGreaterThan(0);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // #4303: an abandoned read is quiet for every caller, not only the poll: a press, a check and a dialog's own read say nothing of it either.
  it('a links read a caller asked to show the failure of is quiet when it is abandoned: it answers what is shown, and no one is told', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      api.chapterTrackMapList = () => new Promise(() => {});
      const { notify, seen } = mount(api);
      let answer: unknown = 'pending';
      let failure: unknown;
      void seen.current!.refreshLinks().then(
        (mappings) => (answer = mappings),
        (reason: unknown) => (failure = reason),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1000);
      });
      expect(failure).toBeUndefined();
      expect(answer).toEqual([]);
      expect(notify).not.toHaveBeenCalled();
      expect(seen.current?.stale).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asking for the document of links that were given up is a plain "not read yet", never the abandon\'s own words', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      api.chapterTrackMapList = () => new Promise(() => {});
      const { seen } = mount(api);
      let failure: unknown;
      void seen.current!.readDocumentId().catch((reason: unknown) => (failure = reason));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1000);
      });
      expect((failure as Error).message).toBe('The chapter links have not been read yet.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a recheck whose links read is abandoned does not fail and toasts nothing', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let calls = 0;
      api.chapterTrackMapList = () => (++calls === 2 ? new Promise(() => {}) : real());
      const { notify, seen } = mount(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });
      let answer: Awaited<ReturnType<ChapterTrackState['live']['recheck']>> | undefined;
      void seen.current!.live.recheck().then((read) => (answer = read));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1000);
      });
      expect(answer?.failed).toBe(false);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a given-up links read is read again on the backoff with the tracks hung too, so the links recover for a screen that watches only them', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let calls = 0;
      api.chapterTrackMapList = () => (++calls === 1 ? new Promise(() => {}) : real());
      api.tracksLive = () => new Promise(() => {});
      const notify = vi.fn();
      const seen: { current?: ChapterTrackState } = {};
      function Watcher() {
        seen.current = useChapterTrackState({ tracks: false });
        return null;
      }
      render(
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Watcher />
          </ChapterTrackStateProvider>
        </ApiProvider>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS - 1000);
      });
      expect(seen.current?.linksPending).toBe(true);
      expect(calls).toBe(1);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000 + LIVE_TRACKS_POLL_MS + 100);
      });
      expect(calls).toBeGreaterThan(1);
      expect(seen.current?.linksPending).toBe(false);
      expect(seen.current?.mappings.length).toBeGreaterThan(0);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a given-up detail read is read again on the backoff for a screen that wants each chapter link state', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackLinks.bind(api);
      let calls = 0;
      api.chapterTrackLinks = () => (++calls === 1 ? new Promise(() => {}) : real());
      api.tracksLive = () => new Promise(() => {});
      const notify = vi.fn();
      const seen: { current?: ChapterTrackState } = {};
      function Watcher() {
        seen.current = useChapterTrackState({ tracks: false, detail: true });
        return null;
      }
      render(
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <Watcher />
          </ChapterTrackStateProvider>
        </ApiProvider>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + LIVE_TRACKS_POLL_MS + 100);
      });
      expect(seen.current?.details).toBeDefined();
      expect(seen.current?.linksPending).toBe(false);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('a links answer that comes after the read was given up, before a newer one answers, is applied', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let release: () => void = () => {};
      let calls = 0;
      api.chapterTrackMapList = () => (++calls === 1 ? new Promise((resolve) => (release = () => resolve(real()))) : new Promise(() => {}));
      api.tracksLive = () => new Promise(() => {});
      const { notify, seen } = mount(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1000);
      });
      expect(seen.current?.mappings).toEqual([]);
      await act(async () => {
        release();
        await vi.advanceTimersByTimeAsync(10);
      });
      expect(seen.current?.mappings.length).toBeGreaterThan(0);
      expect(seen.current?.linksPending).toBe(false);
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  // The launch's read and a screen's own forced read (the Engine panel's) are two reads of the links: the older answering first is the page's only news until the
  // newer one answers, so it shows (a host that answers each a little late would otherwise leave the tracks drawn with every chapter "Not linked").
  it('a links read a newer one superseded is applied while the newer has not answered', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    const releases: Array<() => void> = [];
    api.chapterTrackMapList = () => new Promise((resolve) => releases.push(() => resolve(real())));
    const { seen } = mount(api);
    await act(async () => {});
    await act(async () => void seen.current?.refreshLinks().catch(() => {}));
    expect(releases).toHaveLength(2);
    await act(async () => releases[0]());
    expect(seen.current?.mappings.length).toBeGreaterThan(0);
    expect(seen.current?.linksReadAt).not.toBeNull();
  });

  it('a change applied while an older links read is out is not undone by that read answering', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    const releases: Array<() => void> = [];
    api.chapterTrackMapList = () => new Promise((resolve) => releases.push(() => resolve(real())));
    const { seen } = mount(api);
    await act(async () => {});
    await act(async () => void seen.current?.refreshLinks().catch(() => {}));
    await act(async () => seen.current?.applyMappings([]));
    await act(async () => releases[0]());
    expect(seen.current?.mappings).toEqual([]);
  });

  // One outage, one notice: a host that fails the tracks and the links together toasts them on one topic, so the newest replaces the first (the overlay's topic rule).
  it('the tracks read and the links read failing together are one topic, so one notice', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksLive = async () => {
      throw new Error('the host is down');
    };
    api.chapterTrackMapList = async () => {
      throw new Error('the host is down');
    };
    const { notify } = mount(api);
    await failTwiceMore();
    await waitFor(() => expect(toastTexts().join(' ')).toMatch(/track links/));
    await waitFor(() => expect(toastTexts().join(' ')).toMatch(/the tracks/i));
    expect(toastTexts()).toHaveLength(1);
    expect(notify).not.toHaveBeenCalled();
  });

  it('a links read that fails after a good one is one message with no button, and the links shown stay', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let failing = false;
    api.chapterTrackMapList = async () => {
      if (failing) throw new Error('locked');
      return real();
    };
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    const held = seen.current!.mappings;
    expect(held.length).toBeGreaterThan(0);
    failing = true;
    await act(async () => seen.current!.reread());
    await failTwiceMore();
    const said = await findToast(LINKS_SAID);
    expect(said.action).toBeUndefined();
    expect(toastTexts()).toEqual([LINKS_SAID]);
    expect(notify).not.toHaveBeenCalled();
    expect(seen.current?.mappings).toEqual(held);
    expect(seen.current?.stale).toBe(true);
    expect(seen.current?.linksPending).toBe(false);
  });

  it('a read in flight when the project changes shows nothing of the old project and is not pending for it after it answers', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    api.chapterTrackMapList = () => new Promise(() => {});
    const seen: { current?: ChapterTrackState } = {};
    function Watcher() {
      seen.current = useChapterTrackState();
      return null;
    }
    const notify = vi.fn();
    const tree = (folder: string) => (
      <ApiProvider api={api}>
        <ProjectTrackProviders projectFolder={folder} enabled notify={notify}>
          <Watcher />
        </ProjectTrackProviders>
      </ApiProvider>
    );
    const view = render(tree('C:/Projects/A'));
    await waitFor(() => expect(seen.current?.linksPending).toBe(true));
    api.chapterTrackMapList = real;
    view.rerender(tree('C:/Projects/B'));
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(seen.current?.linksPending).toBe(false);
    expect(notify).not.toHaveBeenCalled();
  });

  it('reads nothing of an earlier project once reading is off or the project changes', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const seen: { current?: ChapterTrackState } = {};
    function Watcher() {
      seen.current = useChapterTrackState();
      return null;
    }
    const tree = (projectFolder: string, enabled: boolean) => (
      <ApiProvider api={api}>
        <ProjectTrackProviders projectFolder={projectFolder} enabled={enabled} notify={vi.fn()}>
          <Watcher />
        </ProjectTrackProviders>
      </ApiProvider>
    );
    const view = render(tree('C:/Projects/A', true));
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    view.rerender(tree('C:/Projects/A', false));
    expect(seen.current?.project).toBeUndefined();
    expect(seen.current?.mappings).toEqual([]);
    expect(seen.current?.readAt).toBeNull();
    view.rerender(tree('C:/Projects/A', true));
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    api.tracksLive = () => new Promise(() => {});
    view.rerender(tree('C:/Projects/B', true));
    expect(seen.current?.project).toBeUndefined();
    expect(seen.current?.readAt).toBeNull();
  });

  it('a screen that watches after the others left meets a failure with a toast again', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    api.chapterTrackMapList = async () => {
      throw new Error('locked');
    };
    const notify = vi.fn();
    const tree = (watch: boolean) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
          {watch && <Probe />}
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    function Probe() {
      useChapterTrackState();
      return null;
    }
    const view = render(tree(true));
    await failTwiceMore();
    await findToast(LINKS_SAID);
    view.rerender(tree(false));
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.rerender(tree(true));
    await failTwiceMore();
    await findToast(LINKS_SAID);
  });

  it('reads while any screen wants it, and a screen that does not want it sees nothing', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const live = vi.spyOn(api, 'tracksLive');
    const wanting: { current?: ChapterTrackState } = {};
    const idle: { current?: ChapterTrackState } = {};
    function Wanting() {
      wanting.current = useChapterTrackState({ enabled: true });
      return null;
    }
    function Idle() {
      idle.current = useChapterTrackState({ enabled: false });
      return null;
    }
    const tree = (wants: boolean) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={vi.fn()}>
          <Idle />
          {wants && <Wanting />}
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    const view = render(tree(false));
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(live).not.toHaveBeenCalled();
    view.rerender(tree(true));
    await waitFor(() => expect(wanting.current?.readAt).not.toBeNull());
    expect(live).toHaveBeenCalled();
    // The whole live read is there for the Engine panel's status line and Refresh.
    expect(wanting.current?.live.project?.tracks.length).toBeGreaterThan(0);
    expect(idle.current?.project).toBeUndefined();
    expect(idle.current?.readAt).toBeNull();
  });

  it('a links read that hangs while the tracks keep answering is never an error', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      api.chapterTrackMapList = () => new Promise(() => {});
      const { notify } = mount(api);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 1500);
      });
      expect(notify).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('two screens that want it share one read of the tracks and one toast for a failure', async () => {
    fakeClock();
    const api = createMockApi({}, { voiceFolders: true });
    const live = vi.spyOn(api, 'tracksLive');
    const notify = vi.fn();
    function A() {
      useChapterTrackState();
      return null;
    }
    function B() {
      useChapterTrackState({ enabled: true });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
          <A />
          <B />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await act(async () => new Promise((r) => setTimeout(r, 60)));
    expect(live).toHaveBeenCalledTimes(1);
    cleanup();
    const failing = createMockApi({}, { voiceFolders: true });
    failing.tracksLive = async () => {
      throw new Error('down');
    };
    const failNotify = vi.fn();
    render(
      <ApiProvider api={failing}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={failNotify}>
          <A />
          <B />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await failTwiceMore();
    await waitFor(() => expect(toastTexts().filter((text) => text.startsWith('The tracks could not be read.'))).toHaveLength(1));
    expect(toastTexts()).toHaveLength(1);
    expect(failNotify).not.toHaveBeenCalled();
  });

  it('a quiet re-read (a changed read key) does not spin or add a toast, and a press does', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    api.tracksLive = vi.fn(async () => {
      throw new Error('down');
    });
    const { notify, seen } = mount(api);
    await waitFor(() => expect(seen.current?.live.error).toBe('down'));
    await act(async () => seen.current?.reread());
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(notify).not.toHaveBeenCalled();
    expect(seen.current?.live.refreshing).toBe(false);
    await act(async () => seen.current?.refresh());
    await waitFor(() => expect(notify).toHaveBeenCalled());
  });

  it('a Retry from a screen that wants only the links reads the tracks once too', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const live = vi.spyOn(api, 'tracksLive');
    api.chapterTrackMapList = async () => {
      throw new Error('locked');
    };
    const seen: { current?: ChapterTrackState } = {};
    function LinksOnly() {
      seen.current = useChapterTrackState({ tracks: false });
      return null;
    }
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
          <LinksOnly />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(seen.current?.linksFailed).toBe(true));
    expect(live).not.toHaveBeenCalled();
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(live).toHaveBeenCalled());
  });

  it('reads failed links again by itself, and takes its message away once they are read (#5046)', async () => {
    installTestClock();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let failing = true;
      api.chapterTrackMapList = async () => {
        // Long, and with a direction override: the message on screen is not the words it was raised with.
        if (failing) throw new Error(`locked ${'x'.repeat(600)}\u202e`);
        return real();
      };
      const seen: { current?: ChapterTrackState } = {};
      function LinksOnly() {
        seen.current = useChapterTrackState({ tracks: false });
        return null;
      }
      const notify = (text: string, tone?: 'info' | 'error', _action?: unknown, _icon?: unknown, _ms?: number, topic?: string) =>
        overlay.toast(text, { tone, topic });
      render(
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
            <LinksOnly />
          </ChapterTrackStateProvider>
        </ApiProvider>,
      );
      const said = () => overlay.getSnapshot().toasts.filter((toast) => toast.topic === TRACKS_READ_TOPIC);
      await failTwiceMore();
      await waitFor(() => expect(said()).toHaveLength(0));
      await waitFor(() => expect(toastTexts().join(' ')).toMatch(/^The track links could not be read\. The app keeps trying\./));
      failing = false;
      await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
      await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
      await waitFor(() => expect(toastTexts()).toEqual([]));
    } finally {
      vi.useRealTimers();
    }
  });

  // The links alone, with the messages on the overlay as the app's own are.
  function mountLinks(api: ReturnType<typeof createMockApi>, detail = false) {
    const seen: { current?: ChapterTrackState } = {};
    function Screen({ wants }: { wants: boolean }) {
      const state = useChapterTrackState({ tracks: false, detail: wants });
      if (!wants || detail) seen.current = state;
      return null;
    }
    const notify = (text: string, tone?: 'info' | 'error', _action?: unknown, _icon?: unknown, _ms?: number, topic?: string) =>
      overlay.toast(text, { tone, topic });
    const tree = (wantsDetail: boolean) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={notify}>
          <Screen wants={false} />
          {wantsDetail && <Screen wants />}
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    const view = render(tree(detail));
    return { seen, leaveDetail: () => view.rerender(tree(false)) };
  }

  it('a press that failed is the one message, though the app’s own reads fail too, and it goes once the links are read', async () => {
    fakeClock();
    const api = createMockApi();
    const real = api.chapterTrackMapList.bind(api);
    let failing = true;
    api.chapterTrackMapList = async () => {
      // An isolate left open: the message on screen is closed, so it is not the words it was raised with.
      if (failing) throw new Error('locked \u2067');
      return real();
    };
    const { seen } = mountLinks(api);
    await waitFor(() => expect(seen.current?.linksFailed).toBe(true));
    await act(async () => seen.current!.linksRetry.run());
    await failTwiceMore();
    expect(toastTexts()).toEqual([expect.stringContaining(LOCKED_PRESS)]);
    failing = false;
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    await waitFor(() => expect(toastTexts()).toEqual([]));
  });

  it('the app’s own reread asks for the detail a failed read still owes, though no screen wants it now', async () => {
    fakeClock();
    const api = createMockApi();
    const real = api.chapterTrackLinks.bind(api);
    let failing = true;
    const detail = vi.fn(async () => {
      if (failing) throw new Error('busy');
      return real();
    });
    api.chapterTrackLinks = detail;
    const { seen, leaveDetail } = mountLinks(api, true);
    await waitFor(() => expect(seen.current?.stale).toBe(true));
    leaveDetail();
    failing = false;
    detail.mockClear();
    await failTwiceMore();
    expect(detail).toHaveBeenCalled();
  });

  it('a screen that wants only the links reads them and no tracks, and a change shows at once', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const live = vi.spyOn(api, 'tracksLive');
    const seen: { current?: ChapterTrackState } = {};
    function LinksOnly() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled={false} notify={vi.fn()}>
          <LinksOnly />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(seen.current?.mappings.length).toBeGreaterThan(0));
    expect(live).not.toHaveBeenCalled();
    await act(async () => seen.current?.applyMappings([]));
    expect(seen.current?.mappings).toEqual([]);
    const fresh = await act(async () => seen.current?.refreshLinks());
    expect(fresh?.length).toBeGreaterThan(0);
    await waitFor(() => expect(seen.current?.mappings.length).toBeGreaterThan(0));
  });

  it('refreshLinks rejects when the read fails, and toasts nothing: the caller shows it', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const real = api.chapterTrackMapList.bind(api);
    let failing = false;
    api.chapterTrackMapList = async () => {
      if (failing) throw new Error('locked');
      return real();
    };
    const notify = vi.fn();
    const seen: { current?: ChapterTrackState } = {};
    function LinksOnly() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled={false} notify={notify}>
          <LinksOnly />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(seen.current?.mappings.length).toBeGreaterThan(0));
    failing = true;
    await expect(seen.current!.refreshLinks()).rejects.toThrow('locked');
    expect(notify).not.toHaveBeenCalled();
  });

  it('a read a newer one superseded never rejects its caller, even when it hangs', async () => {
    vi.useFakeTimers();
    try {
      const api = createMockApi({}, { voiceFolders: true });
      const real = api.chapterTrackMapList.bind(api);
      let calls = 0;
      api.chapterTrackMapList = () => (++calls === 1 ? new Promise(() => {}) : real());
      const seen: { current?: ChapterTrackState } = {};
      function LinksOnly() {
        seen.current = useChapterTrackState({ enabled: true, tracks: false });
        return null;
      }
      render(
        <ApiProvider api={api}>
          <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled={false} notify={vi.fn()}>
            <LinksOnly />
          </ChapterTrackStateProvider>
        </ApiProvider>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
      const first = seen.current!.refreshLinks();
      const second = seen.current!.refreshLinks();
      const settled = vi.fn();
      void first.then(settled, settled);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(LIVE_TRACKS_ABANDON_MS + 100);
      });
      await expect(second).resolves.toBeDefined();
      expect(settled).toHaveBeenCalledWith(expect.any(Array));
    } finally {
      vi.useRealTimers();
    }
  });

  // The qa-breaker on #3412: a poll's read that a throwing read superseded must not leave a rejection nobody holds.
  it('a links read that a throwing read superseded never rejects unhandled', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    try {
      let calls = 0;
      const base = createMockApi();
      const api = createMockApi({
        chapterTrackMapList: () => {
          calls += 1;
          return calls >= 2 ? new Promise((_, reject) => setTimeout(() => reject(new Error('down')), 20)) : base.chapterTrackMapList();
        },
      });
      const { seen } = mount(api);
      await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
      // A press (toast mode) and then a dialog's refresh (throw mode): the first is superseded and the second fails.
      act(() => seen.current!.refresh());
      await act(async () => {
        await seen.current!.refreshLinks().catch(() => {});
      });
      await new Promise((resolve) => setTimeout(resolve, 80));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });
});

// #3413: the overlay host draws a dialog beside the app, not inside it, so a dialog that reads the state reaches the mounted one.
// #4327: with no copy of an earlier run, the saved project paints the outline while the first live read is out.
describe('a first launch, before the live tracks answer', () => {
  const pending = () => {
    const api = createMockApi({}, { voiceFolders: true });
    let fail: (reason: Error) => void = () => {};
    api.tracksLive = () => new Promise((_resolve, reject) => (fail = reject));
    return { api, fail: (reason: Error) => fail(reason) };
  };

  it("holds the saved project's tracks apart from the outline, so no screen that judges a link sees them", async () => {
    const { seen } = mount(pending().api);
    await waitFor(() => expect(seen.current?.savedOutline?.tracks.length).toBeGreaterThan(0));
    expect(seen.current).toMatchObject({ outline: undefined, project: undefined, fromCopy: false, readAt: null });
  });

  it('keeps them when the live read fails, so that nothing on the panel is taken away', async () => {
    const { api, fail } = pending();
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.savedOutline).toBeDefined());
    await act(async () => fail(new Error('REAPER is busy')));
    await waitFor(() => expect(seen.current?.live.error).toContain('REAPER is busy'));
    expect(seen.current?.savedOutline).toBeDefined();
    expect(seen.current?.outline).toBeUndefined();
  });

  it('keeps them while a re-read asks the file again, and drops them when the file can no longer be read', async () => {
    const { api } = pending();
    const list = api.tracksList.bind(api);
    let answer: () => void = () => {};
    let calls = 0;
    api.tracksList = () => {
      calls += 1;
      if (calls === 1) return list();
      return new Promise((_resolve, reject) => (answer = () => reject(new Error('gone'))));
    };
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.savedOutline).toBeDefined());
    await act(async () => seen.current?.reread());
    expect(calls).toBe(2);
    expect(seen.current?.savedOutline).toBeDefined();
    await act(async () => answer());
    await waitFor(() => expect(seen.current?.savedOutline).toBeUndefined());
  });

  it('paints nothing early when the saved project cannot be read', async () => {
    const { api } = pending();
    const list = vi.fn().mockRejectedValue(new Error('no file'));
    api.tracksList = list;
    const { seen, notify } = mount(api);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(seen.current?.savedOutline).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it('paints nothing from a saved file with no tracks: only a live read can say there are none', async () => {
    const { api } = pending();
    const list = vi.fn().mockResolvedValue({ path: 'C:/Projects/Alice/alice.rpp', tracks: [] });
    api.tracksList = list;
    const { seen } = mount(api);
    await waitFor(() => expect(list).toHaveBeenCalled());
    expect(seen.current?.savedOutline).toBeUndefined();
  });

  it('gives way to the live answer', async () => {
    const { seen } = mount(createMockApi({}, { voiceFolders: true }));
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(seen.current?.savedOutline).toBeUndefined();
  });
});

describe('a consumer outside the provider', () => {
  it('reads the mounted state, and an empty one when none is mounted', async () => {
    const api = createMockApi({}, { voiceFolders: true });
    const seen: { current?: ChapterTrackState } = {};
    function Outside() {
      seen.current = useChapterTrackState({ enabled: true });
      return null;
    }
    const mounted = render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <span>app</span>
        </ChapterTrackStateProvider>
        <Outside />
      </ApiProvider>,
    );
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(seen.current?.project?.tracks.length).toBeGreaterThan(0);
    mounted.unmount();
    render(
      <ApiProvider api={api}>
        <Outside />
      </ApiProvider>,
    );
    expect(seen.current?.mappings).toEqual([]);
    expect(seen.current?.readAt).toBeNull();
  });
});

// #3355: the Production board's per-chapter link state (status, candidates, warnings) is the state's too, so a link made in the Engine panel
// shows there at once.
describe('the chapter link detail on the shared state', () => {
  function mountDetail(api: ReturnType<typeof createMockApi>) {
    const seen: { current?: ChapterTrackState } = {};
    function Board() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false, detail: true });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <Board />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    return seen;
  }

  it("reads each chapter's link state with the links once a screen asks for it", async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterTrackLinks');
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.details?.chapters.length).toBeGreaterThan(0));
    expect(read).toHaveBeenCalled();
  });

  it('does not read it for a screen that wants only the links', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterTrackLinks');
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(read).not.toHaveBeenCalled();
    expect(seen.current?.details).toBeUndefined();
  });

  it('shows a link made elsewhere at once, as soon as the change is applied', async () => {
    const api = createMockApi();
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.details?.chapters.length).toBeGreaterThan(0));
    const chapterId = seen.current!.details!.chapters.find((chapter) => chapter.status === 'none')!.chapterId;
    const track = seen.current!.details!.tracks.at(-1)!;
    const result = await api.chapterTrackSet(chapterId, track.guid);
    act(() => seen.current!.applyMappings(result.mappings));
    await waitFor(() => expect(seen.current?.details?.chapters.find((chapter) => chapter.chapterId === chapterId)?.track?.trackGuid).toBe(track.guid));
  });
  // The review of #3414: a failing detail read must not take the links from every other screen, nor silence the next failure's toast.
  it('keeps the links when only the detail read fails, and marks the state stale', async () => {
    const api = createMockApi({ chapterTrackLinks: () => Promise.reject(new Error('busy')) });
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    expect(seen.current?.details).toBeUndefined();
    await waitFor(() => expect(seen.current?.stale).toBe(true));
  });

  it("a links read that a screen showed itself does not silence the next failure's toast", async () => {
    let fail = false;
    const base = createMockApi();
    const api = createMockApi({
      chapterTrackMapList: () => (fail ? Promise.reject(new Error('down')) : base.chapterTrackMapList()),
    });
    const { seen, notify } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    fail = true;
    await act(async () => {
      await seen.current!.refreshLinks().catch(() => {});
    });
    expect(notify).not.toHaveBeenCalled();
    await act(async () => {
      seen.current!.refresh();
    });
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  });
});

// #3355: the Production board's per-chapter link state (status, candidates, warnings) is the state's too, so a link made in the Engine panel
// shows there at once.
describe('the chapter link detail on the shared state', () => {
  function mountDetail(api: ReturnType<typeof createMockApi>) {
    const seen: { current?: ChapterTrackState } = {};
    function Board() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false, detail: true });
      return null;
    }
    render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}}>
          <Board />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    return seen;
  }

  it("reads each chapter's link state with the links once a screen asks for it", async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterTrackLinks');
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.details?.chapters.length).toBeGreaterThan(0));
    expect(read).toHaveBeenCalled();
  });

  it('does not read it for a screen that wants only the links', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterTrackLinks');
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    expect(read).not.toHaveBeenCalled();
    expect(seen.current?.details).toBeUndefined();
  });

  it('shows a link made elsewhere at once, as soon as the change is applied', async () => {
    const api = createMockApi();
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.details?.chapters.length).toBeGreaterThan(0));
    const chapterId = seen.current!.details!.chapters.find((chapter) => chapter.status === 'none')!.chapterId;
    const track = seen.current!.details!.tracks.at(-1)!;
    const result = await api.chapterTrackSet(chapterId, track.guid);
    act(() => seen.current!.applyMappings(result.mappings));
    await waitFor(() => expect(seen.current?.details?.chapters.find((chapter) => chapter.chapterId === chapterId)?.track?.trackGuid).toBe(track.guid));
  });
  // The review of #3414: a failing detail read must not take the links from every other screen, nor silence the next failure's toast.
  it('keeps the links when only the detail read fails, and marks the state stale', async () => {
    const api = createMockApi({ chapterTrackLinks: () => Promise.reject(new Error('busy')) });
    const seen = mountDetail(api);
    await waitFor(() => expect(seen.current?.linksReadAt).not.toBeNull());
    expect(seen.current?.details).toBeUndefined();
    await waitFor(() => expect(seen.current?.stale).toBe(true));
  });

  it("a links read that a screen showed itself does not silence the next failure's toast", async () => {
    let fail = false;
    const base = createMockApi();
    const api = createMockApi({
      chapterTrackMapList: () => (fail ? Promise.reject(new Error('down')) : base.chapterTrackMapList()),
    });
    const { seen, notify } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    fail = true;
    await act(async () => {
      await seen.current!.refreshLinks().catch(() => {});
    });
    expect(notify).not.toHaveBeenCalled();
    await act(async () => {
      seen.current!.refresh();
    });
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  });
});

// #3732: what was read ahead for the link question is of one manuscript.
describe('the tracks read ahead for a chapter', () => {
  it('are dropped when the manuscript changes, and kept while it does not', () => {
    const api = createMockApi();
    const tree = (documentId: string) => (
      <ApiProvider api={api}>
        <ChapterTrackStateProvider projectFolder="C:/Projects/Alice" enabled notify={() => {}} documentId={documentId}>
          {null}
        </ChapterTrackStateProvider>
      </ApiProvider>
    );
    const view = render(tree('one'));
    rememberMatch('C:/Projects/Alice', 'c1', { chapterId: 'c1', tracks: [] } as unknown as ChapterTrackMatch);
    view.rerender(tree('one'));
    expect(cachedMatch('C:/Projects/Alice', 'c1')).toBeDefined();
    view.rerender(tree('two'));
    expect(cachedMatch('C:/Projects/Alice', 'c1')).toBeUndefined();
  });

  it('are dropped when the track list changes, and kept by a read that finds the same list', async () => {
    const api = createMockApi();
    const first = await api.tracksLive();
    const list = vi.spyOn(api, 'tracksLive').mockResolvedValue(first);
    const { seen } = mount(api);
    await waitFor(() => expect(seen.current?.readAt).not.toBeNull());
    rememberMatch('C:/Projects/Alice', 'c1', { chapterId: 'c1', tracks: [] } as unknown as ChapterTrackMatch);
    await act(async () => seen.current?.reread());
    expect(cachedMatch('C:/Projects/Alice', 'c1')).toBeDefined();
    const { tracks } = first.project!;
    list.mockResolvedValue({ ...first, project: { ...first.project!, tracks: tracks.map((track, at) => (at === 0 ? { ...track, name: 'Renamed' } : track)) } });
    await act(async () => seen.current?.reread());
    await waitFor(() => expect(cachedMatch('C:/Projects/Alice', 'c1')).toBeUndefined());
  });
});

// #3850: what is said about the links goes when they are read, whoever reads them, and never outlives the project.
describe('the message about links that could not be read', () => {
  /** The app's own `notify`: a message on the overlay, by its topic. */
  function mountSaying(api: ReturnType<typeof createMockApi>) {
    const seen: { current?: ChapterTrackState } = {};
    function Watcher() {
      seen.current = useChapterTrackState({ enabled: true, tracks: false, detail: true });
      return null;
    }
    const view = render(
      <ApiProvider api={api}>
        <ChapterTrackStateProvider
          projectFolder="C:/Projects/Alice"
          enabled
          notify={(text, tone, action, _icon, _ms, topic) => overlay.toast(text, { tone, action, topic })}
        >
          <Watcher />
        </ChapterTrackStateProvider>
      </ApiProvider>,
    );
    return { seen, unmount: view.unmount };
  }
  const said = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  afterEach(() => overlay.dismissTopic(TRACKS_READ_TOPIC));

  /** The mock host with a links read a test makes fail, or holds. */
  function host() {
    const api = createMockApi();
    const real = api.chapterTrackMapList.bind(api);
    const state: { mode: 'works' | 'fails' | 'held'; fail?: () => void } = { mode: 'fails' };
    api.chapterTrackMapList = vi.fn(() =>
      state.mode === 'works'
        ? real()
        : state.mode === 'fails'
          ? Promise.reject(new Error('locked'))
          : new Promise<never>((_, reject) => (state.fail = () => reject(new Error('the old project is locked')))),
    );
    return { api, state };
  }
  const LOCKED = 'The chapters’ track links could not be read: locked';

  /** A failed press says so at once. */
  async function press(seen: { current?: ChapterTrackState }) {
    await waitFor(() => expect(seen.current?.linksFailed).toBe(true));
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(said()).toEqual([LOCKED]));
  }

  it('goes when a read of another screen works, whether a press or the app said it', async () => {
    fakeClock();
    const { api, state } = host();
    const { seen } = mountSaying(api);
    await failTwiceMore();
    await waitFor(() => expect(said()).toEqual([LINKS_SAID]));
    state.mode = 'works';
    await act(async () => void (await seen.current!.refreshLinks()));
    await waitFor(() => expect(said()).toEqual([]));
    state.mode = 'fails';
    await act(async () => seen.current!.linksRetry.run());
    await waitFor(() => expect(said()).toEqual([LOCKED]));
    state.mode = 'works';
    await act(async () => void (await seen.current!.refreshLinks()));
    expect(said()).toEqual([]);
    expect(seen.current!.linksFailed).toBe(false);
  });

  it('leaves the message about the tracks, which shares its topic, when the links are read', async () => {
    const { api, state } = host();
    const { seen } = mountSaying(api);
    await press(seen);
    act(() => overlay.toast('REAPER is busy', { tone: 'error', topic: TRACKS_READ_TOPIC, action: { label: 'Retry', onAction: () => {} } }));
    state.mode = 'works';
    await act(async () => void (await seen.current!.refreshLinks()));
    expect(said()).toEqual(['REAPER is busy']);
  });

  it('is not said by a Retry still out when the project was left, and one that is up goes with the project', async () => {
    const { api, state } = host();
    const { seen, unmount } = mountSaying(api);
    await press(seen);
    state.mode = 'held';
    act(() => seen.current!.linksRetry.run());
    expect(state.fail).toBeDefined();
    const shown = seen.current!.refreshLinks({ detail: true });
    unmount();
    expect(said()).toEqual([]);
    await act(async () => state.fail!());
    await expect(shown).resolves.toBeDefined();
    expect(said()).toEqual([]);
  });
});
