// @vitest-environment jsdom
// A failed read or action under a Settings control is a toast, and what has to last or be pressed again is in a line that is there in every
// state (docs/design/design-system.md#errors, issue #4045).
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../../api/ApiContext';
import { createMockApi } from '../../../api/mockApi';
import { clearToasts, findToast, toasts, toastTexts, fakeClock, failTwiceMore } from '../../../fixtures/toasts';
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

const noKey = async () => ({ ...(await createMockApi().pronunciationOnlineKeyStatus()), present: false });

const retryButton = () => screen.getByRole('button', { name: 'Retry' });

afterEach(() => void vi.useRealTimers());

describe('Merriam-Webster key: the key’s state cannot be read', () => {
  it('says so once the app has tried again, keeps a line with Retry, and the Retry reads it', async () => {
    fakeClock();
    const { api, recover } = failingOnce('pronunciationOnlineKeyStatus');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <MwKeyBody />
      </SettingsHostProvider>,
    );
    await failTwiceMore();
    expect((await findToast('The key’s state could not be read. The app keeps trying. Reason: the host did not answer')).action).toBeUndefined();
    expect(screen.getByText('The key’s state is not known.')).toBeTruthy();
    clearToasts();
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByLabelText('Merriam-Webster key')).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });
});

describe('Delivery profiles that cannot be read', () => {
  it('two rows say it in one toast, each keeps a Retry, and the toast goes with them', async () => {
    fakeClock();
    const { api, recover } = failingOnce('deliveryProfiles');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <DeliveryDefaultBody />
        <DeliveryCustomBody />
      </SettingsHostProvider>,
    );
    await waitFor(() => expect(screen.getAllByText('No delivery profiles to show.')).toHaveLength(2));
    await failTwiceMore();
    expect((await findToast('The delivery profiles could not be read')).action).toBeUndefined();
    expect(toasts()).toHaveLength(1);
    recover();
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0]!);
    expect(await screen.findByRole('combobox', { name: 'Default profile for new projects' })).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });

  it('the toast is gone once the rows are', async () => {
    fakeClock();
    const { api } = failingOnce('deliveryProfiles');
    const view = renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <DeliveryCustomBody />
      </SettingsHostProvider>,
    );
    await screen.findByText('No delivery profiles to show.');
    await failTwiceMore();
    await findToast('The delivery profiles could not be read');
    view.unmount();
    expect(toastTexts()).toEqual([]);
  });
});

describe('Delivery profiles: one Retry for every row', () => {
  it('a Retry in one row reads again for them all', async () => {
    const { api, recover } = failingOnce('deliveryProfiles');
    renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <DeliveryDefaultBody />
        <DeliveryCustomBody />
      </SettingsHostProvider>,
    );
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(2));
    recover();
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0]!);
    await waitFor(() => expect(screen.queryByText('No delivery profiles to show.')).toBeNull());
  });
});

describe('Delivery profiles: a refusal and a notice', () => {
  const host = (ui: React.ReactNode) => <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>{ui}</SettingsHostProvider>;

  it('says what was not done before the host’s sentence', async () => {
    const api = createMockApi({ deliveryDuplicateProfile: () => Promise.reject(new Error('the file is read-only')) });
    renderWith(api, host(<DeliveryCustomBody />));
    fireEvent.click((await screen.findAllByRole('button', { name: /^Duplicate / }))[0]!);
    await findToast('The profile was not duplicated: the file is read-only');
  });

  it('badges any notice as a profile problem', async () => {
    const state = await createMockApi().deliveryProfiles();
    const api = createMockApi({ deliveryProfiles: async () => ({ ...state, notice: 'The chosen profile is no longer there.' }) });
    renderWith(api, host(<DeliveryDefaultBody />));
    expect(await screen.findByText('Profile problem')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'What is wrong with the delivery profiles' })).toBeTruthy();
  });
});

describe('A refusal that lands after the narrator left the category', () => {
  it('is still told', async () => {
    let refuse!: (reason: Error) => void;
    const set = vi.fn(() => new Promise<never>((_, reject) => (refuse = reject)));
    const view = renderWith(
      createMockApi({ pronunciationOnlineKeyStatus: noKey, pronunciationOnlineKeySet: set }),
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <MwKeyBody />
      </SettingsHostProvider>,
    );
    fireEvent.change(await screen.findByLabelText('Merriam-Webster key'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    view.unmount();
    refuse(new Error('the disk is full'));
    await findToast('The key was not saved: the disk is full');
  });
});

describe('Merriam-Webster key: a refused save', () => {
  it('marks the box until the key is changed', async () => {
    const api = createMockApi({
      pronunciationOnlineKeyStatus: noKey,
      pronunciationOnlineKeySet: () => Promise.reject(new Error('the disk is full')),
    });
    renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <MwKeyBody />
      </SettingsHostProvider>,
    );
    const box = await screen.findByLabelText('Merriam-Webster key');
    fireEvent.change(box, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save key' }));
    await waitFor(() => expect(box.getAttribute('aria-invalid')).toBe('true'));
    fireEvent.change(box, { target: { value: 'abcd' } });
    expect(box.getAttribute('aria-invalid')).not.toBe('true');
  });
});

describe('Credits summary that cannot be read', () => {
  it('is said once the app has tried again, with no button, and the line has Retry', async () => {
    fakeClock();
    const { api, recover } = failingOnce('creditsRetailSample');
    renderWith(
      api,
      <SettingsHostProvider value={{ notify, data: { projectFolder: 'book' } } as never}>
        <SettingsFormsProvider onDirtyChange={vi.fn()} registerActions={vi.fn()}>
          <SettingsStoreProvider>
            <CreditsRowBody />
          </SettingsStoreProvider>
        </SettingsFormsProvider>
      </SettingsHostProvider>,
    );
    await failTwiceMore();
    expect((await findToast('The credits summary could not be read')).action).toBeUndefined();
    expect(screen.getByText('No credits summary to show.')).toBeTruthy();
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByText('Opening credits')).toBeTruthy();
    await waitFor(() => expect(toastTexts()).toEqual([]));
  });
});

describe('Retail sample that cannot be read', () => {
  it('keeps a Retry that brings the pickers back without leaving Settings', async () => {
    fakeClock();
    const { api, recover } = failingOnce('creditsRetailSample');
    const view = renderWith(api, <RetailSamplePanel notify={notify} />);
    await failTwiceMore();
    await findToast('The retail sample could not be read. The app keeps trying. Reason: the host did not answer');
    expect(screen.getByText('No retail sample to show.')).toBeTruthy();
    recover();
    fireEvent.click(retryButton());
    expect(await screen.findByRole('combobox', { name: 'Sample starts in' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    await waitFor(() => expect(toastTexts()).toEqual([]));
    view.unmount();
  });

  it('keeps the narrator’s pick through the reads the app makes by itself, also the one that works', async () => {
    fakeClock();
    const { api, recover } = failingOnce('creditsRetailSample');
    renderWith(api, <RetailSamplePanel notify={notify} />);
    const start = () => screen.getByRole('combobox', { name: 'Sample starts in' }) as HTMLSelectElement;
    await screen.findByRole('combobox', { name: 'Sample starts in' });
    const mine = start().options[2]!.value;
    fireEvent.change(start(), { target: { value: mine } });
    await failTwiceMore();
    expect(start().value).toBe(mine);
    recover();
    fireEvent.click(retryButton());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull());
    expect(start().value).toBe(mine);
  });

  it('still offers the chapters, and Clear sample says why it is off', async () => {
    const { api } = failingOnce('creditsRetailSample');
    renderWith(api, <RetailSamplePanel notify={notify} />);
    expect(await screen.findByRole('combobox', { name: 'Sample starts in' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clear sample' }).getAttribute('aria-description')).toBe('The saved sample has not been read.');
    // The Retry is on the line, not among the buttons it would push along.
    expect(retryButton().closest('[data-unread-line]')).toBeTruthy();
  });

  it('a refused save says first what did not happen', async () => {
    renderWith(createMockApi({ saveCreditsRetailSample: () => Promise.reject(new Error('the file is read-only')) }), <RetailSamplePanel notify={notify} />);
    const save = await screen.findByRole('button', { name: 'Save sample' });
    await waitFor(() => expect(save.getAttribute('aria-disabled')).toBeNull());
    fireEvent.click(save);
    await findToast('The retail sample was not saved: the file is read-only');
  });
});

describe('Credits editor', () => {
  it('says both failed reads in one toast, and takes it with it', async () => {
    fakeClock();
    const api = createMockApi({
      creditsProjectValues: () => Promise.reject(new Error('no')),
      creditsTemplates: () => Promise.reject(new Error('no')),
    });
    const view = renderWith(api, <CreditsPanel notify={notify} onChangeNarrator={() => {}} />);
    await act(async () => {});
    await failTwiceMore();
    const toast = await findToast(/could not be read\. The app keeps trying\./);
    expect(toast.text).toContain('this project’s values');
    expect(toast.text.toLowerCase()).toContain('the templates');
    expect(toasts()).toHaveLength(1);
    expect(within(view.container).getByText('No templates to show.')).toBeTruthy();
    expect(within(view.container).getByText('No values to show.')).toBeTruthy();
    view.unmount();
    expect(toastTexts()).toEqual([]);
  });
});
