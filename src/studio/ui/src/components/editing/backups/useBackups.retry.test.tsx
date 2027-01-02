// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { DAW_SETUPS } from '../../../fixtures/daw';
import { overlay } from '../../../overlay/overlayService';
import { createMockDawClient } from '../../../ports/daw';
import { PortOverrides } from '../../../ports/usePort';
import { createJournal } from '../../../studio/journal/createJournal';
import { useBackups } from './useBackups';

afterEach(() => vi.restoreAllMocks());

// Issue #2919: reading the DAW's table of backups changes nothing, so a failed read is read again by the app (#5046).
describe('a failed read of the backups table', () => {
  it('is read again by the app, which says so with no button', async () => {
    vi.useFakeTimers();
    const reads = vi.fn().mockRejectedValue(new Error('the DAW did not answer'));
    const daw = { ...createMockDawClient(DAW_SETUPS.audacity), backups: reads };
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const journal = createJournal({ dawName: () => 'Audacity', dawLastAction: async () => 'unknown' });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <ApiProvider api={createMockApi()}>
        <PortOverrides clients={{ daw }}>{children}</PortOverrides>
      </ApiProvider>
    );
    renderHook(() => useBackups(journal, 'chapter-1'), { wrapper });
    await act(async () => {});
    expect(toast).not.toHaveBeenCalled();
    for (const wait of [2000, 10_000]) await act(() => vi.advanceTimersByTimeAsync(wait));
    expect(reads).toHaveBeenCalledTimes(3);
    const [text, options] = toast.mock.calls[0]!;
    expect(text).toContain('did not answer');
    expect(options).toMatchObject({ tone: 'error' });
    expect(options).not.toHaveProperty('action');
    vi.useRealTimers();
  });
});
