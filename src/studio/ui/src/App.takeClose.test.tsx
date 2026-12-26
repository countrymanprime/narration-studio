// @vitest-environment jsdom
// #4769: a page reloaded during a take opens that chapter's Booth, and the window's close and a reload ask about the take.
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import { forgetAppTake } from './components/booth/record/useRecordControl';
import { CommandRouter } from './input/router';
import { overlay } from './overlay/overlayService';
import { ThemeProvider } from './theme/ThemeContext';

configure({ asyncUtilTimeout: 12_000 });
beforeEach(() => {
  forgetAppTake();
  window.history.replaceState(null, '', '/');
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
});
afterEach(() => {
  cleanup();
  forgetAppTake();
});

const mount = async (takeChapterId: string | undefined) => {
  let request: (() => void) | undefined;
  const base = createMockApi();
  const host = {
    windowCloseAnswer: vi.fn(async () => {}),
    windowCloseAsked: vi.fn(async () => {}),
    readAloudRecordStop: vi.fn(async () => ({ outcome: 'stopped' as const })),
  };
  const api = {
    ...base,
    ...host,
    bootstrap: async () => ({ ...(await base.bootstrap()), ...(takeChapterId ? { takeChapterId } : {}) }),
    subscribeWindowCloseRequested: (listener: () => void) => {
      request = listener;
      return () => {};
    },
  };
  render(
    <ThemeProvider>
      <ApiProvider api={api}>
        <CommandRouter>
          <App />
        </CommandRouter>
      </ApiProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(request).toBeTypeOf('function'));
  return { ...host, request: () => act(() => request!()) };
};
const reload = () => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};
const question = () => screen.findByRole('alertdialog', { name: 'Stop recording?' });

describe('a take of this app during a reload or a close (#4769)', () => {
  it("opens the take's chapter in the Booth, and the reload is asked about", async () => {
    await mount('chapter-2');
    await waitFor(() => expect(window.location.pathname + window.location.search).toContain('/booth?chapter=chapter-2'));
    expect(reload()).toBe(true);
  });

  it('a close asks once, a second press does nothing, Keep recording keeps the window, and Stop and close stops, then closes', async () => {
    const host = await mount('chapter-2');
    await screen.findByRole('heading', { level: 1 });
    host.request();
    await question();
    host.request();
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    fireEvent.click(within(await question()).getByRole('button', { name: 'Keep recording' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(false));
    expect(host.windowCloseAnswer).toHaveBeenCalledTimes(1);
    expect(host.readAloudRecordStop).not.toHaveBeenCalled();
    host.request();
    fireEvent.click(within(await question()).getByRole('button', { name: 'Stop and close' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenLastCalledWith(true));
    expect(host.readAloudRecordStop).toHaveBeenCalledTimes(1);
  });

  it('with no take, the window closes and a reload is not asked about', async () => {
    const host = await mount(undefined);
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    expect(reload()).toBe(false);
    host.request();
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
