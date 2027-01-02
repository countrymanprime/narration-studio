// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import { useNewerTake } from './useNewerTake';

afterEach(() => {
  cleanup();
  overlay.dismissTopic('newer-take');
});

const mount = (api: ReturnType<typeof createMockApi>) =>
  renderHook(({ chapterId }) => useNewerTake(chapterId, 'REAPER'), {
    initialProps: { chapterId: 'chapter-1' },
    wrapper: ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>,
  });

describe('useNewerTake (#3307)', () => {
  it('asks when the chapter opens, and again after a save', async () => {
    const api = createMockApi({}, { daw: { newerTake: true } });
    const { result } = mount(api);
    await waitFor(() => expect(result.current.newer).toBe(true));
    await api.dawSaveProject();
    act(() => result.current.recheck());
    await waitFor(() => expect(result.current.newer).toBe(false));
  });

  it('asks again when the window comes back, and does not carry one chapter’s answer to the next', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterNewerTake').mockResolvedValue({ newer: true });
    const { result, rerender } = mount(api);
    await waitFor(() => expect(result.current.newer).toBe(true));
    read.mockImplementation(() => new Promise(() => {}));
    rerender({ chapterId: 'chapter-2' });
    expect(result.current.newer).toBe(false);
    const asked = read.mock.calls.length;
    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(read.mock.calls.length).toBe(asked + 1));
  });

  const said = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
  const STILL = 'Read again: the newest take is still not saved in REAPER.';

  it('answers Read again while the take is unsaved, and takes the message down when the take is there or the chapter is left', async () => {
    const api = createMockApi({}, { daw: { newerTake: true } });
    const { result, rerender } = mount(api);
    await waitFor(() => expect(result.current.newer).toBe(true));
    act(() => result.current.sayIfStillNewer());
    await waitFor(() => expect(said()).toEqual([STILL]));
    rerender({ chapterId: 'chapter-2' });
    await waitFor(() => expect(said()).toEqual([]));
    await waitFor(() => expect(result.current.newer).toBe(true));
    act(() => result.current.sayIfStillNewer());
    await waitFor(() => expect(said()).toEqual([STILL]));
    await api.dawSaveProject();
    act(() => result.current.recheck());
    await waitFor(() => expect(said()).toEqual([]));
  });

  it('says nothing for a press that a save overtakes', async () => {
    const api = createMockApi({}, { daw: { newerTake: true } });
    const { result } = mount(api);
    await waitFor(() => expect(result.current.newer).toBe(true));
    act(() => {
      result.current.sayIfStillNewer();
      result.current.unsay();
    });
    await act(async () => {});
    expect(said()).toEqual([]);
  });

  it('claims nothing when the read fails', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterNewerTake').mockRejectedValue(new Error('no host'));
    const { result } = mount(api);
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(result.current.newer).toBe(false);
  });
});
