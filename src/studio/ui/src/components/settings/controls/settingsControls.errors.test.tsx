// @vitest-environment jsdom
// A failed read or action under a Settings control is a toast, and what has to last or be pressed again is in a line that is there in every
// state (docs/design/design-system.md#errors, issue #4045).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { clearToasts, findToast, pressToastAction, toasts, toastTexts } from '../../../fixtures/toasts';
import { overlay } from '../../../overlay/overlayService';
import { StudioProvider } from '../../../studio/StudioProvider';
import { UnsavedDraftsProvider } from '../../../studio/drafts/unsavedDrafts';
import type { NarrationApi } from '../../../types';
import type { Notify } from '../../primitives/Toast';
import { TooltipProvider } from '../../primitives/Tooltip';
import { CreditsPanel } from '../CreditsPanel';
import { RetailSamplePanel } from '../RetailSamplePanel';
import { SettingsStoreProvider } from '../data/SettingsStore';
import { SettingsFormsProvider } from '../data/settingsForms';
import { SettingsHostProvider } from '../row/SettingsHost';
import { CreditsRowBody } from './CreditsBody';
import { DeliveryCustomBody, DeliveryDefaultBody } from './DeliveryBodies';
import { MwKeyBody } from './MwKeyBody';

afterEach(() => {
  cleanup();
  clearToasts();
  vi.restoreAllMocks();
});

/** The host's `notify`, as the app draws it: a toast. */
const notify: Notify = (text, tone, action, icon, durationMs, topic) => void overlay.toast(text, { tone, action, icon, durationMs, topic });

/** Refuses until `recover` is called, then answers as the mock does. */
function failingOnce<K extends keyof NarrationApi>(method: K) {
  const real = createMockApi()[method] as (...args: never[]) => Promise<unknown>;
  let failing = true;
  const call = vi.fn((...args: never[]) => (failing ? Promise.reject(new Error('the host did not answer')) : real(...args)));
  return { api: createMockApi({ [method]: call } as Partial<NarrationApi>), recover: () => void (failing = false) };
}

function renderWith(api: NarrationApi, ui: React.ReactNode) {
  return render(
    <MemoryRouter>
      <ApiProvider api={api}>
        <StudioProvider>
          <TooltipProvider>
            <UnsavedDraftsProvider>{ui}</UnsavedDraftsProvider>
          </TooltipProvider>
        </StudioProvider>
      </ApiProvider>
    </MemoryRouter>,
  );
}

const retryButton = () => screen.getByRole('button', { name: 'Retry' });

describe('Merriam-Webster key: the key’s state cannot be read', () => {
  it('says so in a toast, keeps a line with Retry, and the Retry reads it', async () => {
    const { api, recover } = failingOnce('pronunciationOnlineKeyStatus');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <MwKeyBody />
      </SettingsHostProvider>,
    );
    await findToast('The key’s state could not be read: the host did not answer');
    expect(screen.getByText('The key’s state is not known.')).toBeTruthy();
    clearToasts();
    // The same answer again is said again.
    fireEvent.click(retryButton());
    await findToast('The key’s state could not be read');
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByLabelText('Merriam-Webster key')).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });
});

describe('Delivery profiles that cannot be read', () => {
  it('two rows say it in one toast, each keeps a Retry, and the toast goes with them', async () => {
    const { api, recover } = failingOnce('deliveryProfiles');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <DeliveryDefaultBody />
        <DeliveryCustomBody />
      </SettingsHostProvider>,
    );
    expect((await findToast('The delivery profiles could not be read')).action?.label).toBe('Retry');
    await waitFor(() => expect(screen.getAllByText('No delivery profiles to show.')).toHaveLength(2));
    expect(toasts()).toHaveLength(1);
    recover();
    pressToastAction(toasts()[0]!);
    expect(await screen.findByRole('combobox', { name: 'Default profile for new projects' })).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });

  it('the toast is gone once the rows are', async () => {
    const { api } = failingOnce('deliveryProfiles');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <DeliveryCustomBody />
      </SettingsHostProvider>,
    );
    await findToast('The delivery profiles could not be read');
    view.unmount();
    expect(toastTexts()).toEqual([]);
  });
});

describe('Credits summary that cannot be read', () => {
  it('is a toast with Retry and a line with Retry', async () => {
    const { api, recover } = failingOnce('creditsRetailSample');
    renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <SettingsFormsProvider notify={notify} onDirtyChange={vi.fn()} registerActions={vi.fn()}>
          <SettingsStoreProvider>
            <CreditsRowBody />
          </SettingsStoreProvider>
        </SettingsFormsProvider>
      </SettingsHostProvider>,
    );
    expect((await findToast('The credits summary could not be read')).action?.label).toBe('Retry');
    expect(screen.getByText('No credits summary to show.')).toBeTruthy();
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByText('Opening credits')).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
  });
});

describe('Retail sample that cannot be read', () => {
  it('keeps a Retry that brings the pickers back without leaving Settings', async () => {
    const { api, recover } = failingOnce('creditsRetailSample');
    const view = renderWith(api, <RetailSamplePanel notify={notify} />);
    await findToast('The retail sample could not be read: the host did not answer');
    expect(screen.getByText('No retail sample to show.')).toBeTruthy();
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByRole('combobox', { name: 'Sample starts in' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });
});

describe('Credits editor', () => {
  it('takes its failure toasts, Retry and all, with it', async () => {
    const api = createMockApi({
      creditsProjectValues: () => Promise.reject(new Error('no')),
      creditsTemplates: () => Promise.reject(new Error('no')),
    });
    const view = renderWith(api, <CreditsPanel notify={notify} onChangeNarrator={() => {}} />);
    await findToast('The project values could not be read');
    await findToast('The templates could not be read');
    expect(within(view.container).getByText('No templates to show.')).toBeTruthy();
    expect(within(view.container).getByText('No values to show.')).toBeTruthy();
    view.unmount();
    expect(toastTexts()).toEqual([]);
  });
});
