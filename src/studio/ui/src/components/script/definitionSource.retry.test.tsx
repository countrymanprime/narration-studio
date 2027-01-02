// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { overlay } from '../../overlay/overlayService';
import { useDefinitionSource } from './scriptPageHost';

afterEach(() => vi.restoreAllMocks());

// Issue #2919, #5046: the definition source saves at once; a failed save is tried once more by itself, then asked about, and Cancel puts the
// menu back.
describe('a failed save of the definition source', () => {
  const failed = async (answer: boolean) => {
    const api = createMockApi();
    const save = vi.spyOn(api, 'saveSettings');
    const failure = new Error('the settings file is read-only');
    save.mockRejectedValueOnce(failure).mockRejectedValueOnce(failure);
    const confirm = vi.spyOn(overlay, 'confirm').mockResolvedValue(answer);
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result } = renderHook(() => useDefinitionSource(), { wrapper });
    await waitFor(() => expect(result.current[0]).toBeTruthy());
    const before = result.current[0];
    const next = (before === 'web' ? 'local' : 'web') as typeof before;
    await act(async () => result.current[1](next));
    await waitFor(() => expect(confirm).toHaveBeenCalledOnce());
    expect(confirm.mock.calls[0]![0]).toMatchObject({ title: 'The definition source could not be saved', confirmLabel: 'Retry' });
    return { result, save, before, next };
  };

  it('saves the same source again on Retry', async () => {
    const { result, save, next } = await failed(true);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3));
    expect(save.mock.calls[2]).toEqual(save.mock.calls[0]);
    expect(result.current[0]).toBe(next);
  });

  it('puts the menu back on Cancel', async () => {
    const { result, before } = await failed(false);
    await waitFor(() => expect(result.current[0]).toBe(before));
  });
});
