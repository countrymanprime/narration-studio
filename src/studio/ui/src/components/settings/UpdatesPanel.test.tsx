// @vitest-environment jsdom
import { clearToasts, findToast, toastTexts, fakeClock, failTwiceMore } from '../../fixtures/toasts';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi, type MockUpdateSeed } from '../../api/mockApi';
import type { NarrationApi, UpdateStatus } from '../../types';
import { UpdatesPanel } from './UpdatesPanel';
import { brand } from '../../brand.gen';

afterEach(() => {
  cleanup();
  clearToasts();
});

function renderPanel(seed: MockUpdateSeed | undefined, overrides: Partial<NarrationApi> = {}) {
  const api = createMockApi(overrides, seed ? { update: seed } : {});
  render(
    <ApiProvider api={api}>
      <UpdatesPanel />
    </ApiProvider>,
  );
  return api;
}

describe('UpdatesPanel', () => {
  it('says nothing has been checked yet and offers Check now', async () => {
    renderPanel(undefined);
    expect(await screen.findByText('Not checked yet.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeTruthy();
  });

  it('checks on request and then says the app is up to date, with the day it looked', async () => {
    renderPanel(undefined);
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByText(/You have the latest version/)).toBeTruthy();
    expect(screen.getByText(/last checked Sep 21, 2026/i)).toBeTruthy();
  });

  it('shows a newer release with its version, size and channel, and opens its release notes', async () => {
    const openNotes = vi.fn(async () => undefined);
    renderPanel('available', { updateOpenNotes: openNotes });
    expect(await screen.findByText('Version 0.2.7 is available')).toBeTruthy();
    expect(screen.getByText(/release candidate/i)).toBeTruthy();
    expect(screen.getByText(/400 MB/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Release notes/ }));
    await waitFor(() => expect(openNotes).toHaveBeenCalledTimes(1));
  });

  it('says why a check failed and keeps the button to try again', async () => {
    renderPanel('failed');
    // The failure of an earlier check is remembered state, read out politely, not an alert raised each time the page opens.
    // The badge is in the status region; the reason is behind its "?".
    expect((await screen.findByText('Check failed')).closest('[role="status"]')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect((await findToast('Could not reach GitHub to check for updates.')).action).toBeUndefined();
    expect(screen.getByRole('button', { name: 'Check now' })).toBeTruthy();
  });

  it('explains that a development build has nothing to update to and does not offer a check', async () => {
    renderPanel('development');
    expect(await screen.findByText(/development build/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('disables Check now while a check runs', async () => {
    let finish: (status: UpdateStatus) => void = () => undefined;
    const pending = new Promise<UpdateStatus>((resolve) => (finish = resolve));
    const api = renderPanel(undefined, { updateCheck: () => pending });
    const button = await screen.findByRole('button', { name: 'Check now' });
    fireEvent.click(button);
    expect((await screen.findByRole('button', { name: 'Checking…' })).hasAttribute('disabled')).toBe(true);
    await act(async () => finish(await api.updateStatus()));
    expect(await screen.findByRole('button', { name: 'Check now' })).toBeTruthy();
  });

  it('updates when a background check reports a release', async () => {
    let publish: (status: UpdateStatus) => void = () => undefined;
    renderPanel(undefined, {
      subscribeUpdate: (onStatus) => {
        publish = onStatus;
        return () => undefined;
      },
    });
    expect(await screen.findByText('Not checked yet.')).toBeTruthy();
    const found = await createMockApi({}, { update: 'available' }).updateStatus();
    act(() => publish(found));
    expect(await screen.findByText('Version 0.2.7 is available')).toBeTruthy();
  });

  it('a platform that cannot replace itself is pointed at the release page instead', async () => {
    const found = await createMockApi({}, { update: 'available' }).updateStatus();
    const available = found.available;
    if (!available) throw new Error('the mock has an update');
    renderPanel('available', { updateStatus: async () => ({ ...found, available: { ...available, replaces: false } }) });
    expect(await screen.findByText(/open the release notes to download it/i)).toBeTruthy();
  });

  it('shows an error from the host instead of nothing when the status cannot be read', async () => {
    fakeClock();
    renderPanel(undefined, {
      updateStatus: async () => {
        throw new Error('the host did not answer');
      },
    });
    await screen.findByRole('button', { name: 'Check now' });
    await failTwiceMore();
    expect((await findToast('the host did not answer')).action).toBeUndefined();
  });
});

describe('UpdatesPanel, more', () => {
  it('shows an error from a check that failed to run and lets the narrator try again', async () => {
    renderPanel(undefined, {
      updateCheck: async () => {
        throw new Error('the host stopped answering');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    await findToast('the host stopped answering');
    expect((screen.getByRole('button', { name: 'Check now' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows an error when the release notes cannot be opened', async () => {
    renderPanel('available', {
      updateOpenNotes: async () => {
        throw new Error('no browser');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: /Release notes/ }));
    await findToast('no browser');
  });

  it('says so, and offers no check, on a computer that has no release', async () => {
    const found = await createMockApi().updateStatus();
    renderPanel(undefined, { updateStatus: async () => ({ ...found, platform: '' }) });
    expect(await screen.findByText(/no release for this kind of computer/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Check now' })).toBeNull();
  });

  it('puts keyboard focus back on the button when a check ends and announces the result in a status region', async () => {
    renderPanel(undefined);
    const button = await screen.findByRole('button', { name: 'Check now' });
    button.focus();
    fireEvent.click(button);
    await screen.findByText(/You have the latest version/);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Check now' })));
    expect(screen.getByText(/You have the latest version/).closest('[role="status"]')).toBeTruthy();
  });

  it('stops listening for updates when it goes away', async () => {
    const unsubscribe = vi.fn();
    renderPanel(undefined, { subscribeUpdate: () => unsubscribe });
    await screen.findByText('Not checked yet.');
    cleanup();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('an event that arrives before the first answer is not overwritten by it', async () => {
    let answer: (status: UpdateStatus) => void = () => undefined;
    const late = new Promise<UpdateStatus>((resolve) => (answer = resolve));
    let publish: (status: UpdateStatus) => void = () => undefined;
    const seed = createMockApi();
    renderPanel(undefined, {
      updateStatus: () => late,
      subscribeUpdate: (onStatus) => {
        publish = onStatus;
        return () => undefined;
      },
    });
    const found = await createMockApi({}, { update: 'available' }).updateStatus();
    act(() => publish(found));
    await act(async () => answer(await seed.updateStatus()));
    expect(await screen.findByText('Version 0.2.7 is available')).toBeTruthy();
  });

  it('does not say the app is up to date next to a failed check', async () => {
    renderPanel('failed', {
      updateStatus: async () => ({
        ...(await createMockApi({}, { update: 'current' }).updateStatus()),
        failure: 'GitHub answered the update check with status 502.',
      }),
    });
    expect(await screen.findByText('Check failed')).toBeTruthy();
    expect(screen.queryByText(/You have the latest version/)).toBeNull();
  });
});

describe('UpdatesPanel, downloading', () => {
  it('asks before it downloads anything, and does not download when the narrator says no', async () => {
    const download = vi.fn();
    renderPanel('available', { updateDownload: download });
    fireEvent.click(await screen.findByRole('button', { name: 'Download update' }));
    expect(await screen.findByText(/Nothing is installed yet/)).toBeTruthy();
    expect(screen.getByText(new RegExp(`downloads ${brand.name} 0\\.2\\.7 \\(400 MB\\)`))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(download).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('downloads after the narrator confirms and then offers to install it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      renderPanel('available');
      fireEvent.click(await screen.findByRole('button', { name: 'Download update' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Download' }));
      expect(await screen.findByRole('dialog', { name: `Download ${brand.name} 0.2.7` })).toBeTruthy();
      await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
      fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
      expect(await screen.findByText(/downloaded and checked/)).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Download update' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Install and restart' })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers no download on a platform that cannot replace itself', async () => {
    const found = await createMockApi({}, { update: 'available' }).updateStatus();
    const available = found.available;
    if (!available) throw new Error('the mock has an update');
    renderPanel('available', { updateStatus: async () => ({ ...found, available: { ...available, replaces: false } }) });
    await screen.findByText(/does not update itself/);
    expect(screen.queryByRole('button', { name: 'Download update' })).toBeNull();
  });
});

// Alignment audit, App & updates (R3SE1-5, XSE1-6, R3SE1-6).
describe('UpdatesPanel, layout', () => {
  it('says the release once: a headline and one detail line with the date, not a second "is downloaded" sentence', async () => {
    renderPanel('ready');
    await screen.findByText('Version 0.2.7 is available');
    expect(screen.queryByText(/is downloaded and checked/)).toBeNull();
    const detail = screen.getByText(/downloaded and checked/);
    expect(detail.textContent).toMatch(/^A release candidate · 400 MB · downloaded and checked · last checked [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    expect(detail.textContent).not.toContain('UTC');
  });

  it('puts every button in one row, the main action first and Check now last', async () => {
    renderPanel('ready');
    const install = await screen.findByRole('button', { name: 'Install and restart' });
    const row = install.parentElement!;
    expect([...row.querySelectorAll('button')].map((button) => button.textContent)).toEqual(['Install and restart', 'Release notes', 'Check now']);
  });

  it('tells a refusal in a toast, never as a line in the panel', async () => {
    renderPanel('install-refused');
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    await findToast('The app is busy');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(/The app is busy/)).toBeNull();
  });
});

describe('UpdatesPanel, installing', () => {
  it('shows a download that finished earlier as ready to install, and asks before it restarts the app', async () => {
    const install = vi.fn(async (jobId: string) => createMockApi({}, { update: 'ready' }).updateInstall(jobId));
    renderPanel('ready', { updateInstall: install });
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    expect(await screen.findByText(/closes and starts again on version 0\.2\.7/)).toBeTruthy();
    expect(screen.getByText(/If the new version does not start, the previous one comes back by itself/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(install).not.toHaveBeenCalled();
  });

  it('installs when the narrator confirms, and shows a blocking dialog that says it cannot be cancelled', async () => {
    const install = vi.fn(async (jobId: string) => createMockApi({}, { update: 'ready' }).updateInstall(jobId));
    renderPanel('ready', { updateInstall: install });
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    // The panel behind the confirm is hidden from assistive technology, so the only reachable button of this name is the dialog's.
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    expect(await screen.findByRole('dialog', { name: `Installing ${brand.name} 0.2.7` })).toBeTruthy();
    expect(screen.getByText(/This step cannot be cancelled/)).toBeTruthy();
    expect(install).toHaveBeenCalledWith('mock-update');
  });

  it('shows why an install was refused and leaves the update ready to try again', async () => {
    renderPanel('install-refused');
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Install and restart' }));
    await findToast('The app is busy');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Install and restart' })).toBeTruthy();
  });

  it('where the app may not replace itself, says why and shows the downloaded file instead of installing', async () => {
    const show = vi.fn(async () => undefined);
    const found = await createMockApi({}, { update: 'install-blocked' }).updateStatus();
    renderPanel('ready', {
      updateShowDownload: show,
      updateStatus: async () => ({
        ...found,
        canInstall: false,
        installBlockedReason: `${brand.name} is installed where it is not allowed to replace itself.`,
        downloaded: { jobId: 'mock-update', version: '0.2.7' },
      }),
    });
    expect(await screen.findByText(/not allowed to replace itself/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Install and restart' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the downloaded file' }));
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('offers to download where the app may not replace itself, so the narrator can replace it by hand', async () => {
    renderPanel('install-blocked');
    expect(await screen.findByRole('button', { name: 'Download update' })).toBeTruthy();
  });

  it('shows an error when the downloaded file cannot be shown', async () => {
    const found = await createMockApi({}, { update: 'ready' }).updateStatus();
    renderPanel('ready', {
      updateStatus: async () => ({ ...found, canInstall: false, installBlockedReason: 'x', downloaded: { jobId: 'mock-update', version: '0.2.7' } }),
      updateShowDownload: async () => {
        throw new Error('explorer is not available');
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Show the downloaded file' }));
    await findToast('explorer is not available');
  });
});

describe('UpdatesPanel, a check that fails again', () => {
  it('says the same failure again on each Check now, with the reason behind a "?"', async () => {
    renderPanel('failed');
    const failure = 'Could not reach GitHub to check for updates.';
    await findToast(failure);
    clearToasts();
    const why = screen.getByRole('button', { name: 'Why the update check failed' });
    why.focus();
    fireEvent.click(why);
    expect(await screen.findByText(failure)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    await findToast(failure);
  });

  it('takes its toast away with the panel, and a check that fails after that raises nothing', async () => {
    let fail: (reason: Error) => void = () => undefined;
    const updateCheck = vi.fn(() => new Promise<UpdateStatus>((_, reject) => (fail = reject)));
    renderPanel('failed', { updateCheck });
    await findToast('Could not reach GitHub');
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    cleanup();
    expect(toastTexts()).toEqual([]);
    await act(async () => fail(new Error('the host stopped answering')));
    expect(toastTexts()).toEqual([]);
  });
});
