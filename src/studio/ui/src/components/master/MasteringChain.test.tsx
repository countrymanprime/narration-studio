// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { clearToasts, toastTexts, failTwiceMore, fakeClock, toasts } from '../../fixtures/toasts';
import { TooltipProvider } from '../primitives/Tooltip';
import { MasteringChain, useMasteringProviders } from './MasteringChain';

afterEach(() => {
  cleanup();
  clearToasts();
});

describe('the mastering chain card', () => {
  it('tells a failed read as a toast once the app has read again, and the card draws no alert in the page (rule 7, #2632)', async () => {
    fakeClock();
    render(<MasteringChain problem="the host did not answer" retry={() => {}} />, { wrapper: TooltipProvider });
    expect(toastTexts()).toEqual([]);
    await failTwiceMore();
    expect(toastTexts()).toEqual(['The mastering chain could not be read. The app keeps trying. Reason: the host did not answer']);
    expect(screen.queryByRole('alert')).toBeNull();
    // The card says only that, quietly: the reason is the message's.
    expect(screen.getByText(/could not be read/).textContent).toBe('The mastering chain could not be read.');
    vi.useRealTimers();
  });

  it('says nothing while the chain is read without a problem', () => {
    render(<MasteringChain />);
    expect(toastTexts()).toEqual([]);
  });
});

// Issue #2919: reading the chains changes nothing, so the app reads them again by itself (#5046).
describe('a failed read of the mastering chains', () => {
  it('is read again by the app, and said with no button', async () => {
    fakeClock();
    const retry = vi.fn();
    render(<MasteringChain problem="the host did not answer" retry={retry} />, { wrapper: TooltipProvider });
    await failTwiceMore();
    expect(retry).toHaveBeenCalledTimes(2);
    expect(toasts()[0]?.action).toBeUndefined();
    vi.useRealTimers();
  });

  it('keeps a button in the card once the message has gone (#3850)', async () => {
    const retry = vi.fn();
    render(<MasteringChain problem="the host did not answer" retry={retry} />, { wrapper: TooltipProvider });
    fireEvent.click(screen.getByRole('button', { name: 'Read the mastering chain again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    // A press that fails is said at once.
    await waitFor(() => expect(toastTexts()).toHaveLength(1));
  });

  it('the hook reads the chains again on reload, and the problem goes when the host answers', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'masteringProviders').mockRejectedValueOnce(new Error('the host did not answer'));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result } = renderHook(() => useMasteringProviders(), { wrapper });
    await waitFor(() => expect(result.current.problem).toContain('did not answer'));
    act(() => void result.current.reload());
    await waitFor(() => expect(result.current.providers).toBeTruthy());
    expect(result.current.problem).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2);
  });
});
