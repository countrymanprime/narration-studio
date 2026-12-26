// @vitest-environment jsdom
// #4769: a page reloaded during a take opens that chapter's Booth, and the window's close and a reload ask about the take.
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { brand } from './brand.gen';
import { ApiProvider } from './api/ApiContext';
import { createMockApi } from './api/mockApi';
import * as recordControl from './components/booth/record/useRecordControl';
import { forgetAppTake } from './components/booth/record/useRecordControl';
import { TAKE_SAVED } from './components/booth/record/takeWords';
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

const mount = async (takeChapterId: string | undefined, over: Record<string, unknown> = {}) => {
  let request: ((request?: { taking?: boolean; starting?: boolean }) => void) | undefined;
  const base = createMockApi();
  const host = {
    windowCloseAnswer: vi.fn(async () => {}),
    windowCloseAsked: vi.fn(async () => {}),
    readAloudRecordStop: vi.fn(async () => ({ outcome: 'stopped' as const })),
  };
  const bootstrap = vi.fn(async () => ({ ...(await base.bootstrap()), ...(takeChapterId ? { takeChapterId } : {}) }));
  // REAPER records while the host holds a take, until a test says it stopped there.
  const reaper = { recording: takeChapterId !== undefined };
  const api = {
    ...base,
    dawProjectState: async () => ({ ...(await base.dawProjectState()), ...(reaper.recording ? { playState: 'recording' as const } : {}) }),
    ...host,
    ...over,
    bootstrap,
    subscribeWindowCloseRequested: (listener: (request?: { taking?: boolean; starting?: boolean }) => void) => {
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
  return { ...host, bootstrap, reaper, request: (taking?: boolean, starting?: boolean) => act(() => request!({ taking, starting })) };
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

  it('a close reads nothing from the host: with no take it closes at once, and the host saying it holds one is enough to ask', async () => {
    const host = await mount(undefined);
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    const reads = host.bootstrap.mock.calls.length;
    host.request(false);
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(host.bootstrap.mock.calls.length).toBe(reads);
    host.request(true);
    await question();
    expect(host.bootstrap.mock.calls.length).toBe(reads);
  });

  // No Booth on the page: a page reloaded on the Companion, which follows no take.
  const companion = async (over: Record<string, unknown> = {}) => {
    window.history.replaceState(null, '', '/companion');
    const host = await mount('chapter-2', over);
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(reload()).toBe(true));
    return host;
  };
  const stopping = () => overlay.getSnapshot().toasts.filter((toast) => toast.text === 'Stopping the take…');

  it('with no Booth, a take that ends in REAPER with the question open is asked about as over, and Close stops nothing (#4770)', async () => {
    let heard!: (transport: { playing: boolean; recording: boolean }) => void;
    let ended!: (event: { undoSteps: number }) => void;
    const host = await companion({
      subscribeDawTransport: (listener: typeof heard) => ((heard = listener), () => {}),
      subscribeDawRecordEnded: (listener: typeof ended) => ((ended = listener), () => {}),
    });
    host.request(true);
    await question();
    host.reaper.recording = false;
    act(() => {
      heard({ playing: false, recording: false });
      ended({ undoSteps: 1 });
    });
    const over = await screen.findByRole('alertdialog', { name: `Close ${brand.name}?` });
    expect(within(over).getByText('The take is saved.')).toBeTruthy();
    await waitFor(() => expect(over.hasAttribute('data-enter-held')).toBe(false));
    // The header's X is named Close too: the answer is the one in the action row, the last.
    fireEvent.click(within(over).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(host.readAloudRecordStop).not.toHaveBeenCalled();
  });

  it('with no Booth, says saved when "record ended" comes after the question already said the take had ended (#4770)', async () => {
    let heard!: (transport: { playing: boolean; recording: boolean }) => void;
    let ended!: (event: { undoSteps: number }) => void;
    const host = await companion({
      subscribeDawTransport: (listener: typeof heard) => ((heard = listener), () => {}),
      subscribeDawRecordEnded: (listener: typeof ended) => ((ended = listener), () => {}),
    });
    host.request(true);
    await question();
    host.reaper.recording = false;
    act(() => heard({ playing: false, recording: false }));
    await screen.findByText('The take has ended.');
    act(() => ended({ undoSteps: 1 }));
    await screen.findByText('The take is saved.');
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1);
    expect(host.windowCloseAnswer).not.toHaveBeenCalled();
  });

  it('with no Booth, says "Stopping the take…" while the stop is waited for, again on a second close, and takes it away when it answers', async () => {
    let answer!: () => void;
    const host = await companion({
      readAloudRecordStop: () => new Promise((resolve) => (answer = () => resolve({ outcome: 'stopped' }))),
    });
    host.request(true);
    fireEvent.click(within(await question()).getByRole('button', { name: 'Stop and close' }));
    await waitFor(() => expect(stopping()).toHaveLength(1));
    act(() => overlay.dismissToast(stopping()[0].id));
    await waitFor(() => expect(stopping()).toHaveLength(0));
    host.request(true);
    await waitFor(() => expect(stopping()).toHaveLength(1));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    act(() => answer());
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    await waitFor(() => expect(stopping()).toHaveLength(0));
  });

  // Something broke while asking about the take: the narrator is asked instead, so the window can always close.
  const broken = async () => {
    const confirm = vi.spyOn(overlay, 'confirm').mockRejectedValueOnce(new Error('broken'));
    const host = await companion();
    host.request(true);
    return { host, confirm };
  };
  const unchecked = () => screen.findByRole('alertdialog', { name: 'Could not check for a take' });

  it('asks whether to close when the take could not be asked about, and Stay open (focused) or Escape keeps the window', async () => {
    const { host, confirm } = await broken();
    const dialog = await unchecked();
    expect(dialog.textContent).toContain(`If REAPER is recording, closing ${brand.name} may leave it recording.`);
    await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Stay open' })));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    confirm.mockRestore();
  });

  it('closes on Close anyway', async () => {
    const { host, confirm } = await broken();
    fireEvent.click(within(await unchecked()).getByRole('button', { name: 'Close anyway' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    confirm.mockRestore();
  });

  it('closes when that question cannot be shown either', async () => {
    const confirm = vi.spyOn(overlay, 'confirm').mockRejectedValue(new Error('broken'));
    const host = await companion();
    host.request(true);
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    confirm.mockRestore();
  });

  it('forgets a take that ended in REAPER after a reload on a page with no Booth, so a close asks nothing', async () => {
    const host = await companion();
    host.reaper.recording = false;
    await waitFor(() => expect(reload()).toBe(false), { timeout: 30_000 });
    host.request(false);
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  }, 40_000);

  it('tells the host of a take as soon as it starts, after Next chapter too (#4769)', async () => {
    const windowCloseGuard = vi.fn(async (_held: boolean) => {});
    window.history.replaceState(null, '', '/booth');
    await mount(undefined, { windowCloseGuard });
    fireEvent.click(await screen.findByRole('button', { name: /Next chapter/ }));
    const record = await screen.findByRole('button', { name: 'Record' });
    await waitFor(() => expect(record.getAttribute('aria-disabled')).not.toBe('true'));
    windowCloseGuard.mockClear();
    fireEvent.click(record);
    await screen.findByRole('button', { name: 'Stop' });
    await waitFor(() => expect(windowCloseGuard).toHaveBeenCalledWith(true), { timeout: 500 });
  });

  it('stops a take with no Booth as the header does: it is saved, with its Undo', async () => {
    const host = await companion({ readAloudRecordStop: async () => ({ outcome: 'stopped' as const, undoPoints: 1 }) });
    host.request(true);
    fireEvent.click(within(await question()).getByRole('button', { name: 'Stop and close' }));
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(overlay.getSnapshot().toasts.map((toast) => toast.text)).toContain(TAKE_SAVED);
  });

  it('asks nothing for a claim the host no longer vouches for once REAPER answers that it records nothing', async () => {
    const host = await companion();
    host.reaper.recording = false;
    host.request(false);
    await waitFor(() => expect(host.windowCloseAnswer).toHaveBeenCalledWith(true));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('words a take that is only starting as the ruling does', async () => {
    const host = await companion();
    host.request(true, true);
    await screen.findByRole('alertdialog', { name: 'Close while a take is starting?' });
  });

  it('asks about a reload while a take runs that the Booth stopped following', async () => {
    await mount(undefined);
    await screen.findByRole('heading', { level: 1, name: 'Production' });
    const left = vi.spyOn(recordControl, 'leftTakeChapter').mockReturnValue('chapter-2');
    expect(reload()).toBe(true);
    left.mockRestore();
  });
});
