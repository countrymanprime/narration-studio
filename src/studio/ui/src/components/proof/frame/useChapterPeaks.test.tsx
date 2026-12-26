// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { UNANSWERED_RETRY_MS } from '../../editing/ribbon/useRibbonPeaks';
import { useChapterPeaks } from './useChapterPeaks';

const wrap = (api: ReturnType<typeof createMockApi>) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <ApiProvider api={api}>{children}</ApiProvider>;
  };

describe('useChapterPeaks', () => {
  it('reads the chapter peaks through the workspace port', async () => {
    const api = createMockApi();
    const result = { chapterId: 'ch1', items: [{ index: 0, reason: 'no waveform' }] };
    const spy = vi.spyOn(api, 'workspacePeaks').mockResolvedValue(result);
    const { result: hook } = renderHook(() => useChapterPeaks('ch1'), { wrapper: wrap(api) });
    await waitFor(() => expect(hook.current).toEqual(result));
    expect(spy).toHaveBeenCalledWith('ch1');
  });

  it('stays undefined when the call fails, and asks for nothing without a chapter', async () => {
    const api = createMockApi();
    const spy = vi.spyOn(api, 'workspacePeaks').mockRejectedValue(new Error('down'));
    const { result: hook } = renderHook(() => useChapterPeaks('ch1'), { wrapper: wrap(api) });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(hook.current).toBeUndefined();
    spy.mockClear();
    renderHook(() => useChapterPeaks(undefined), { wrapper: wrap(api) });
    expect(spy).not.toHaveBeenCalled();
  });

  it('asks again while the host is still reading a recording, as Editing does (#4092)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const api = createMockApi();
      const reading = { chapterId: 'ch1', items: [{ index: 0, reason: 'still reading', pending: true }] };
      const read = { chapterId: 'ch1', items: [{ index: 0, peaks: { minMax: 'AAAA' } }] };
      const spy = vi
        .spyOn(api, 'workspacePeaks')
        .mockResolvedValueOnce(reading as never)
        .mockResolvedValue(read as never);
      const { result: hook } = renderHook(() => useChapterPeaks('ch1'), { wrapper: wrap(api) });
      await waitFor(() => expect(hook.current).toEqual(reading));
      await act(async () => void (await vi.advanceTimersByTimeAsync(UNANSWERED_RETRY_MS + 200)));
      await waitFor(() => expect(hook.current).toEqual(read));
      expect(spy).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never hands out the peaks of the chapter just left', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'workspacePeaks').mockImplementation(async (chapterId) => ({ chapterId, items: [] }));
    const seen: (string | undefined)[] = [];
    const { rerender, result: hook } = renderHook(
      ({ id }) => {
        const peaks = useChapterPeaks(id);
        seen.push(peaks && peaks.chapterId !== id ? `${peaks.chapterId} drawn for ${id}` : undefined);
        return peaks;
      },
      { wrapper: wrap(api), initialProps: { id: 'ch1' } },
    );
    await waitFor(() => expect(hook.current?.chapterId).toBe('ch1'));
    rerender({ id: 'ch2' });
    await waitFor(() => expect(hook.current?.chapterId).toBe('ch2'));
    expect(seen.filter(Boolean)).toEqual([]);
  });
});
