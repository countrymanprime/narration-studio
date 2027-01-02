// @vitest-environment jsdom
// Issue #2919: reading the pronunciation sources changes nothing, so a failed read is an error toast with Retry, which reads the list
// again; a name row that shows the failure offers the same Retry, and the toast goes once the list answers.
import { fakeClock, failTwiceMore } from '../../../fixtures/toasts';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { overlay } from '../../../overlay/overlayService';
import { StudioProvider } from '../../../studio/StudioProvider';
import { TooltipProvider } from '../../primitives/Tooltip';
import { NamePronunciation } from './NamePronunciation';
import { usePronunciationSources } from './usePronunciationSources';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('a failed read of the pronunciation sources', () => {
  it('hands back a retry that reads the list again and clears the error when it answers', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'pronunciationSources').mockRejectedValueOnce(new Error('the sources did not answer'));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    const { result } = renderHook(() => usePronunciationSources(), { wrapper });
    await waitFor(() => expect(result.current.error).toContain('did not answer'));
    act(() => void result.current.retry());
    await waitFor(() => expect(result.current.sources.length).toBeGreaterThan(0));
    expect(result.current.error).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it("is read again by the app, said with no button, and a name's row keeps its own way to read again", async () => {
    fakeClock();
    const api = createMockApi();
    const read = vi.spyOn(api, 'pronunciationSources').mockRejectedValue(new Error('the sources did not answer'));
    const toast = vi.spyOn(overlay, 'toast');
    function Row() {
      const sources = usePronunciationSources();
      return (
        <NamePronunciation
          entityId="alice"
          row={{ name: 'Alice', pronunciation: { ipa: '', source: '', confidence: '' } }}
          primary
          editing
          sources={sources}
          reload={async () => undefined}
          notify={vi.fn()}
        />
      );
    }
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <TooltipProvider>
            <Row />
          </TooltipProvider>
        </StudioProvider>
      </ApiProvider>,
    );
    await screen.findByRole('button', { name: 'Read the dictionaries again' });
    // A press that fails again shows it was taken: the button is busy while the read is out.
    let answer: () => void = () => {};
    read.mockImplementationOnce(() => new Promise((_, reject) => (answer = () => reject(new Error('the sources did not answer')))));
    const press = screen.getByRole('button', { name: 'Read the dictionaries again' });
    act(() => press.click());
    expect(press.getAttribute('aria-busy')).toBe('true');
    await act(async () => answer());
    expect(press.getAttribute('aria-busy')).not.toBe('true');
    await failTwiceMore();
    const [text, options] = toast.mock.calls[0]!;
    expect(text).toContain('The pronunciation sources could not be read. The app keeps trying.');
    expect(text).toContain('did not answer');
    expect(options).not.toHaveProperty('action');
    vi.useRealTimers();
    await waitFor(() => expect(screen.getByLabelText('How I say Alice')).toBeTruthy());
    // The row keeps the way to read again once the message has gone (#3850).
    read.mockRestore();
    const again = screen.getByRole('button', { name: 'Read the dictionaries again' });
    again.focus();
    act(() => again.click());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Read the dictionaries again' })).toBeNull());
    // The keyboard stays in the row, on the source (#4045).
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Pronunciation source for Alice/ })));
  });
});
