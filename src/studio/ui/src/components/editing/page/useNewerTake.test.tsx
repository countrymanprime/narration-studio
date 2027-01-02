// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { useNewerTake } from './useNewerTake';

afterEach(cleanup);

const mount = (api: ReturnType<typeof createMockApi>) =>
  renderHook(({ chapterId }) => useNewerTake(chapterId), {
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

  it('answers a press that asks whether the take is still unsaved (Read again)', async () => {
    const api = createMockApi({}, { daw: { newerTake: true } });
    const { result } = mount(api);
    await expect(result.current.stillNewer()).resolves.toBe(true);
    await api.dawSaveProject();
    await expect(result.current.stillNewer()).resolves.toBe(false);
    vi.spyOn(api, 'chapterNewerTake').mockRejectedValue(new Error('no host'));
    await expect(result.current.stillNewer()).resolves.toBe(false);
  });

  it('claims nothing when the read fails', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'chapterNewerTake').mockRejectedValue(new Error('no host'));
    const { result } = mount(api);
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(result.current.newer).toBe(false);
  });
});
