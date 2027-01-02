// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../../api/ApiContext';
import type { ExtractionImportPrompt, ImportFormat } from '../../../../api/contracts/extraction';
import { createMockApi } from '../../../../api/mockApi';
import { failTwiceMore, fakeClock, findToast, toastTexts } from '../../../../fixtures/toasts';
import { OverlayHost } from '../../../../overlay/OverlayHost';
import { overlay } from '../../../../overlay/overlayService';
import { StudioProvider } from '../../../../studio/StudioProvider';
import { openImportDialog } from './openImportDialog';
import { useImportPrompts } from './useImportPrompts';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// Issue #2919: the prompts are a read the dialog needs and has no control to repeat, so a failed read is an error toast with Retry.
describe('a failed read of the import prompts', () => {
  it('are read again by the app, and said with no button only if that keeps failing', async () => {
    const api = createMockApi();
    const read = vi.spyOn(api, 'extractionImportPrompt').mockRejectedValue(new Error('the host did not answer'));
    const toast = vi.spyOn(overlay, 'toast').mockImplementation(() => undefined);
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    fakeClock();
    const { result } = renderHook(() => useImportPrompts(), { wrapper });
    await waitFor(() => expect(read).toHaveBeenCalled());
    expect(toast).not.toHaveBeenCalled();
    await failTwiceMore();
    await waitFor(() => expect(toast).toHaveBeenCalled());
    const [text, options] = toast.mock.calls[0]!;
    expect(text).toContain('did not answer');
    expect(options!.action).toBeUndefined();
    read.mockRestore();
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)));
    await waitFor(() => expect(Object.keys(result.current.prompts).length).toBeGreaterThan(0));
  });

  it('goes when what asked for them does (#3857)', async () => {
    const api = createMockApi();
    vi.spyOn(api, 'extractionImportPrompt').mockRejectedValue(new Error('the prompts were not read'));
    const wrapper = ({ children }: { children: ReactNode }) => <ApiProvider api={api}>{children}</ApiProvider>;
    fakeClock();
    const { unmount } = renderHook(() => useImportPrompts(), { wrapper });
    await failTwiceMore();
    await findToast('the prompts were not read');
    unmount();
    expect(toastTexts().join()).not.toContain('the prompts were not read');
  });
});

describe('the dialog while its prompts are unread (#3850)', () => {
  const RETRY = { name: 'Read the prompt and the example again' };
  const errors = () =>
    overlay
      .getSnapshot()
      .toasts.filter((toast) => toast.tone === 'error')
      .map((toast) => toast.text);
  let close = () => {};
  async function dialog() {
    const base = createMockApi();
    let how: 'works' | 'fails' | 'held' = 'fails';
    const out: { resolve: () => void; reject: () => void }[] = [];
    const read = vi.fn((format: ImportFormat) => {
      const refusal = new Error('no answer');
      if (how === 'works') return base.extractionImportPrompt(format);
      if (how === 'fails') return Promise.reject(refusal);
      return new Promise<ExtractionImportPrompt>((resolve, reject) =>
        out.push({ resolve: () => resolve(base.extractionImportPrompt(format)), reject: () => reject(refusal) }),
      );
    });
    const api = createMockApi({ extractionImportPrompt: read });
    fakeClock();
    render(
      <ApiProvider api={api}>
        <StudioProvider>
          <OverlayHost />
        </StudioProvider>
      </ApiProvider>,
    );
    act(() => void (close = openImportDialog()));
    const button = await screen.findByRole('button', RETRY);
    // The message comes only once the app's own two reads have failed too.
    await failTwiceMore();
    await findToast('could not be read. The app keeps trying. Reason: no answer');
    return {
      read,
      button,
      set: (next: typeof how) => (how = next),
      settle: (end: 'resolve' | 'reject') => act(async () => out.splice(0).forEach((c) => c[end]())),
    };
  }
  afterEach(() => {
    act(() => {
      close();
      overlay.getSnapshot().toasts.forEach((toast) => overlay.dismissToast(toast.id));
    });
    cleanup();
  });

  it('keeps one Retry before Copy prompt, busy and with the keyboard, and hands it to Copy prompt when the read works', async () => {
    const host = await dialog();
    const says = 'The prompt and the example could not be read. The app keeps trying. Reason: no answer';
    expect(errors()).toEqual([says]);
    host.set('held');
    const before = host.read.mock.calls.length;
    expect(overlay.getSnapshot().toasts.find((one) => one.text === says)!.action).toBeUndefined();
    host.button.focus();
    await userEvent.keyboard('{Enter}');
    expect(host.read.mock.calls.length).toBe(before + 2);
    expect(host.button.getAttribute('aria-busy')).toBe('true');
    await host.settle('reject');
    await waitFor(() => expect(host.button.getAttribute('aria-busy')).not.toBe('true'));
    expect(document.activeElement).toBe(host.button);
    host.set('works');
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(host.button.isConnected).toBe(false));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copy prompt' })));
    await waitFor(() => expect(errors()).toEqual([]));
  });

  it('says the prompt and the example could not be read, and copies no empty example', async () => {
    await dialog();
    await userEvent.click(screen.getByRole('button', { name: 'Show example' }));
    expect(screen.getByText('The example could not be read.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy the example' }).getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    expect(errors()).toContain('The prompt could not be read.');
  });
});
