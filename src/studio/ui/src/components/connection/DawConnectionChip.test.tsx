// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { DAW_SETUPS } from '../../fixtures/daw';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { createOverlayService } from '../../overlay/overlayService';
import type { NarrationApi } from '../../types';
import { TOAST_ACTION_MS } from '../primitives/Toast';
import { TooltipProvider } from '../primitives/Tooltip';
import { DawConnectionChip } from './DawConnectionChip';
import { useDawAwayTracker } from './useDawAwayTracker';
import { EnginePanelProvider } from '../engine/EnginePanelContext';
import type { DawCapabilities } from '../../api/contracts/daw';
import { LinkDawFileContext } from './linkDawFile';
import { resetOpenOnce } from './useOpenOnce';

let service = createOverlayService();
beforeEach(() => {
  resetOpenOnce();
  service = createOverlayService();
});
afterEach(cleanup);

const off = () => structuredClone(DAW_SETUPS['reaper-off']);
const on = () => structuredClone(DAW_SETUPS['reaper']);
const toasts = () => service.getSnapshot().toasts;

function mount(api: Partial<NarrationApi> = {}, chips = 1, link?: () => Promise<{ kind: 'linked' }>) {
  const body = (
    <TooltipProvider>
      {Array.from({ length: chips }, (_, index) => (
        <DawConnectionChip key={index} graceMs={0} stillWorks={(name) => `Takes can be read. Changes wait until ${name} is running.`} />
      ))}
    </TooltipProvider>
  );
  render(
    <ApiProvider api={createMockApi(api)}>
      <OverlayProvider service={service}>{link ? <LinkDawFileContext.Provider value={link}>{body}</LinkDawFileContext.Provider> : body}</OverlayProvider>
    </ApiProvider>,
  );
}

describe('DawConnectionChip (#2823, #4060)', () => {
  it('draws nothing and says nothing while the DAW answers', async () => {
    mount({ dawCapabilities: async () => on() });
    await waitFor(() => expect(screen.queryByRole('button', { name: /not connected/ })).toBeNull());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toasts()).toHaveLength(0);
  });

  it('opens the not-connected dialog by itself once and says so in one toast, drawing no chip in the page', async () => {
    mount({ dawCapabilities: async () => off() });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'REAPER is not connected' })).toBeTruthy();
    expect(within(dialog).getByText(/Changes wait until REAPER is running/)).toBeTruthy();
    // The dialog is up, so the toast says it without a button (the dialog is what offers the way forward).
    expect(toasts().map((toast) => [toast.text, toast.action])).toEqual([['REAPER is not connected.', undefined]]);
    expect(screen.queryAllByRole('button', { name: /REAPER not connected\. Show details/, hidden: true })).toHaveLength(0);
  });

  it("reopens the dialog from the toast's Show details after the narrator closes it", async () => {
    const user = userEvent.setup();
    mount({ dawCapabilities: async () => off() });
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Closing it says the toast again, with the way back, for as long as an action toast stays.
    await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
    expect(toasts()[0]!.durationMs).toBe(TOAST_ACTION_MS);
    act(() => toasts()[0]!.action!.onAction());
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('is one connection state on every page: one toast for two mounts, and a Check again on one is the read the other shows', async () => {
    const user = userEvent.setup();
    let answering = false;
    const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
    mount({ dawCapabilities }, 2);
    await screen.findByRole('dialog');
    expect(toasts()).toHaveLength(1);
    answering = true;
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Check again' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // The DAW answering again after the narrator was told it was off is said once, in the same place, replacing the old word.
    await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is connected.']));
  });

  it('links the project file from the dialog, and every mount follows without a reload', async () => {
    const user = userEvent.setup();
    let linked = false;
    const dawChoice = async () =>
      ({
        hasProject: true,
        daw: 'REAPER',
        state: linked ? 'linked' : 'not_linked',
        linkedFile: linked ? 'Alice.rpp' : null,
        foundFiles: [],
        options: [],
      }) as never;
    const dawCapabilities = vi.fn(async () => (linked ? on() : off()));
    const link = vi.fn(async () => {
      linked = true;
      return { kind: 'linked' as const };
    });
    mount({ dawChoice, dawCapabilities }, 2, link);
    await user.click(await screen.findByRole('button', { name: 'Link project file…' }));
    await waitFor(() => expect(link).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('hands focus to the header engine chip when the dialog closes and what opened it is gone', async () => {
    const user = userEvent.setup();
    const chip = document.createElement('span');
    chip.setAttribute('data-engine-chip', '');
    chip.innerHTML = '<button type="button">REAPER: Not running</button>';
    document.body.append(chip);
    mount({ dawCapabilities: async () => off() });
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(document.activeElement).toBe(chip.querySelector('button')));
    chip.remove();
  });

  describe("the toast is the app's, not the page's that raised it (#4060)", () => {
    // The app reads the DAW whichever page is open (the shell's `useDawAwayTracker`); a page that says the state is mounted and unmounted around it.
    function Shell({ page, graceMs = 0 }: { page: boolean; graceMs?: number }) {
      useDawAwayTracker();
      return page ? <DawConnectionChip graceMs={graceMs} stillWorks={(name) => `Takes can be read. Changes wait until ${name} is running.`} /> : null;
    }
    const harness = (dawCapabilities: () => Promise<DawCapabilities>) => {
      const api = createMockApi({ dawCapabilities });
      const page = (on: boolean) => (
        <ApiProvider api={api}>
          <OverlayProvider service={service}>
            <TooltipProvider>
              <Shell page={on} />
            </TooltipProvider>
          </OverlayProvider>
        </ApiProvider>
      );
      return page;
    };
    const focusAndRead = async () => {
      await act(async () => {
        window.dispatchEvent(new Event('focus'));
      });
    };

    it('Show details opens the dialog after the page that raised the toast has unmounted', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
      const raised = toasts()[0]!;
      // Another page of the app is up, with its own dialog: the toast's button reaches it, not the page that is gone.
      view.rerender(page(false));
      view.rerender(page(true));
      act(() => raised.action!.onAction());
      expect(await screen.findByRole('dialog')).toBeTruthy();
    });

    it('Show details on a page that says nothing about the DAW opens the audio engine panel', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
      const raised = toasts()[0]!;
      view.rerender(page(false));
      const open = vi.fn();
      const provided = render(<EnginePanelProvider value={open}>{null}</EnginePanelProvider>);
      act(() => raised.action!.onAction());
      expect(open).toHaveBeenCalledTimes(1);
      provided.unmount();
    });

    it('mount, off, unmount, the DAW answers, off again, mount: one toast and the dialog', async () => {
      let answering = false;
      const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      view.rerender(page(false));
      service.dismissTopic('daw-connection');
      answering = true;
      await focusAndRead();
      await waitFor(() => expect(dawCapabilities.mock.calls.length).toBeGreaterThan(1));
      await act(async () => {});
      // Back off while no page is mounted, long after the toast was said.
      answering = false;
      await focusAndRead();
      await waitFor(() => expect(dawCapabilities.mock.calls.length).toBeGreaterThan(2));
      await act(async () => {});
      expect(toasts()).toHaveLength(0);
      view.rerender(page(true));
      expect(await screen.findByRole('dialog')).toBeTruthy();
      expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is not connected.']);
    });

    it('mount, off, unmount, the DAW answers, mount: no toast, and never "connected" for what was missed', async () => {
      let answering = false;
      const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      view.rerender(page(false));
      service.dismissTopic('daw-connection');
      answering = true;
      await focusAndRead();
      await waitFor(() => expect(dawCapabilities.mock.calls.length).toBeGreaterThan(1));
      await act(async () => {});
      view.rerender(page(true));
      await act(async () => {});
      expect(toasts()).toHaveLength(0);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('a page reached a moment after the same sentence was said does not say it again', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      const before = toasts().map((toast) => toast.id);
      view.rerender(page(false));
      view.rerender(page(true));
      await act(async () => {});
      expect(toasts().map((toast) => toast.id)).toEqual(before);
    });
  });
});

async function closeDialog() {
  await userEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Close' }));
}
