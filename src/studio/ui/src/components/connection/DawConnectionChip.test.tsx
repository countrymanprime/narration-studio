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
import { TooltipProvider } from '../primitives/Tooltip';
import { DawConnectionChip } from './DawConnectionChip';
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
    expect(toasts().map((toast) => toast.text)).toEqual(['REAPER not connected']);
    expect(screen.queryAllByRole('button', { name: /REAPER not connected\. Show details/, hidden: true })).toHaveLength(0);
  });

  it("reopens the dialog from the toast's Show details after the narrator closes it", async () => {
    const user = userEvent.setup();
    mount({ dawCapabilities: async () => off() });
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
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
    await waitFor(() => expect(toasts().map((toast) => toast.text)).toEqual(['REAPER connected.']));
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
});
