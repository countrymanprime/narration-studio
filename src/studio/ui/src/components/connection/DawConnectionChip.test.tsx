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
import { useDawStateToast } from './useDawConnection';
import { useDawStatus } from './useDawStatus';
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

/** The app's one tracker, always mounted (`App`): it takes the standing toast away and says "connected". */
function Tracker() {
  useDawAwayTracker();
  return null;
}

function mount(api: Partial<NarrationApi> = {}, chips = 1, link?: () => Promise<{ kind: 'linked' }>) {
  const body = (
    <TooltipProvider>
      <Tracker />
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
    await waitFor(() => expect(toasts().map((toast) => [toast.text, toast.action])).toEqual([['REAPER is not connected.', undefined]]));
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
    await waitFor(() => expect(toasts()).toHaveLength(1));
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

  it('the dialog opened from Show details while the app is still connecting is titled as the toast is, not "not connected" (walkthrough B6 on #4186)', async () => {
    render(
      <ApiProvider api={createMockApi({ dawCapabilities: async () => off() })}>
        <OverlayProvider service={service}>
          <TooltipProvider>
            <Tracker />
            <DawConnectionChip graceMs={60_000} stillWorks={(name) => `Takes can be read. Changes wait until ${name} is running.`} />
          </TooltipProvider>
        </OverlayProvider>
      </ApiProvider>,
    );
    await waitFor(() => expect(toasts()[0]?.text).toBe('Connecting to REAPER…'));
    act(() => toasts()[0]!.action!.onAction());
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Connecting to REAPER…' })).toBeTruthy();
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

    it('a page with no dialog of its own (Settings) says the drop and the return in the same toast, with no Show details (walkthrough B5 on #4186)', async () => {
      let answering = false;
      const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
      function SettingsLike() {
        useDawAwayTracker();
        useDawStateToast(0);
        return null;
      }
      render(
        <ApiProvider api={createMockApi({ dawCapabilities })}>
          <OverlayProvider service={service}>
            <SettingsLike />
          </OverlayProvider>
        </ApiProvider>,
      );
      await waitFor(() => expect(toasts().map((toast) => [toast.text, toast.action])).toEqual([['REAPER is not connected.', undefined]]));
      expect(screen.queryByRole('dialog')).toBeNull();
      answering = true;
      await focusAndRead();
      await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is connected.']), { timeout: 3_000 });
    });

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

    it('the toast loses its button when no page with a dialog is mounted: there is nothing to open', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
      view.rerender(page(false));
      await waitFor(() => expect(toasts()[0]?.action).toBeUndefined());
      expect(toasts()[0]?.text).toBe('REAPER is not connected.');
    });

    it('a page with a dialog reached while the toast stands gives its button back', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
      view.rerender(page(false));
      await waitFor(() => expect(toasts()[0]?.action).toBeUndefined());
      view.rerender(page(true));
      await waitFor(() => expect(toasts()[0]?.action?.label).toBe('Show details'));
    });

    it('a toast about the DAW being off is taken away the moment it answers, wherever the narrator is, and nothing is said where no page shows the state', async () => {
      let answering = false;
      const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await closeDialog();
      view.rerender(page(false));
      await waitFor(() => expect(toasts().map((toast) => toast.text)).toContain('REAPER is not connected.'));
      // Left longer ago than a page that just left counts as present (the Booth's notice leaves in the update that brings the answer): closing the dialog now counts
      // as telling the narrator, so without this wait "connected" would rightly be said for a page left a moment ago.
      await new Promise((resolve) => setTimeout(resolve, 1_600));
      answering = true;
      await focusAndRead();
      await waitFor(() => expect(toasts()).toHaveLength(0));
      // No page that says the state is up (Script, Settings): the header chip shows it, so nothing is said, whatever the settle time.
      await new Promise((resolve) => setTimeout(resolve, 1_300));
      expect(toasts()).toHaveLength(0);
    });

    it('one state, one toast: a new state replaces the last at once, and a blip says nothing', async () => {
      vi.useFakeTimers();
      try {
        let answering = true;
        const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
        const page = harness(dawCapabilities);
        render(page(true));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(50);
        });
        // The DAW is off for 300 ms and answers: held less than the settle time, so no word is said for it, and none for the answer.
        answering = false;
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
          await vi.advanceTimersByTimeAsync(300);
        });
        answering = true;
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
          await vi.advanceTimersByTimeAsync(3_000);
        });
        expect(toasts().map((toast) => toast.text)).toEqual([]);
        // Off for good: said once it holds, and the word for "connected" replaces it, never queued beside it.
        answering = false;
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
          await vi.advanceTimersByTimeAsync(2_000);
        });
        expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is not connected.']);
        answering = true;
        await act(async () => {
          window.dispatchEvent(new Event('focus'));
          await vi.advanceTimersByTimeAsync(2_000);
        });
        expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is connected.']);
      } finally {
        vi.useRealTimers();
      }
    });

    it('a state that flaps is said once for the first change and once for the one that holds, not every time', async () => {
      vi.useFakeTimers();
      try {
        const names: string[] = [];
        service.subscribe(() => {
          const text = toasts()[0]?.text;
          if (text && names.at(-1) !== text) names.push(text);
        });
        let answering = true;
        const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
        const page = harness(dawCapabilities);
        render(page(true));
        await act(async () => {
          await vi.advanceTimersByTimeAsync(10);
        });
        for (let i = 0; i < 20; i++) {
          answering = !answering;
          await act(async () => {
            window.dispatchEvent(new Event('focus'));
            await vi.advanceTimersByTimeAsync(100);
          });
        }
        await act(async () => {
          await vi.advanceTimersByTimeAsync(2_000);
        });
        // Twenty changes in two seconds: a handful of words at most, not twenty.
        expect(names.length).toBeLessThanOrEqual(5);
      } finally {
        vi.useRealTimers();
      }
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
      // A word that follows another within the settle time waits to see that it holds.
      await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is not connected.']), { timeout: 3_000 });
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

    it('the Booth reconnecting says "REAPER is connected.": its notice leaves in the same update that brings the answer', async () => {
      let answering = false;
      const dawCapabilities = vi.fn(async () => (answering ? on() : off()));
      // The Booth draws its setup (the DAW dialog) only while Record is unavailable, so the page that says the state unmounts in the update that brings the answer.
      function BoothLike() {
        useDawAwayTracker();
        const { off: down } = useDawStatus();
        return down !== null ? <DawConnectionChip graceMs={0} stillWorks={(name) => `Record turns on once ${name} connects.`} /> : null;
      }
      const api = createMockApi({ dawCapabilities });
      render(
        <ApiProvider api={api}>
          <OverlayProvider service={service}>
            <TooltipProvider>
              <BoothLike />
            </TooltipProvider>
          </OverlayProvider>
        </ApiProvider>,
      );
      await screen.findByRole('dialog');
      await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is not connected.']));
      answering = true;
      await focusAndRead();
      await waitFor(() => expect(toasts()).toHaveLength(0));
      await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER is connected.']), { timeout: 3_000 });
    });

    it('a page reached a moment after the same sentence was said does not say it again', async () => {
      const dawCapabilities = vi.fn(async () => off());
      const page = harness(dawCapabilities);
      const view = render(page(true));
      await screen.findByRole('dialog');
      await waitFor(() => expect(toasts()).toHaveLength(1));
      const before = toasts().map((toast) => toast.text);
      view.rerender(page(false));
      view.rerender(page(true));
      await act(async () => {});
      // One toast, the same sentence: not said twice (its button may come back for the new page).
      expect(toasts().map((toast) => toast.text)).toEqual(before);
    });
  });
});

async function closeDialog() {
  await userEvent.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Close' }));
}
