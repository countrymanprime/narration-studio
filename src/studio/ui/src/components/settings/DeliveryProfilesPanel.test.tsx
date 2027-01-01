// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { overlay } from '../../overlay/overlayService';
import { findToast, fakeClock, failTwiceMore } from '../../fixtures/toasts';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { UnsavedDraftsProvider } from '../../studio/drafts/unsavedDrafts';
import { TooltipProvider } from '../primitives/Tooltip';
import { CustomProfileList, useDeliveryProfiles } from './DeliveryProfilesPanel';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function Harness({ notify }: { notify: () => void }) {
  const ctl = useDeliveryProfiles(notify);
  return <CustomProfileList ctl={ctl} />;
}

describe('the delivery profile editor over a save that never answers', () => {
  it('is free again after the save limit, with an error and the typed number kept (#3461 round 7 BR2)', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    vi.spyOn(api, 'deliverySaveProfile').mockImplementation(() => new Promise(() => {}));
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={vi.fn()} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    const edit = await screen.findByRole('button', { name: /^Edit / });
    fireEvent.click(edit);
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Name') as HTMLInputElement;
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await act(async () => {});
    // While the save is out the way out is off.
    expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toHaveProperty('disabled', true);
    await act(async () => void vi.advanceTimersByTime(15_001));
    vi.useRealTimers();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toHaveProperty('disabled', false));
    expect(within(dialog).getByText('The save did not finish. What you typed is still here.')).toBeTruthy();
    expect(name.value).toBe('Tighter peak');
  });

  // Opens the first custom profile's editor over a mock host whose save the test controls.
  type Save = ReturnType<typeof createMockApi>['deliverySaveProfile'];
  const openEditor = async (save: (change: Parameters<Save>[0], real: Save) => ReturnType<Save>) => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const notify = vi.fn();
    // A second custom profile, a copy of the built-in ACX one.
    await api.deliveryDuplicateProfile('acx', '2026-09');
    const real = api.deliverySaveProfile.bind(api);
    const spy = vi.spyOn(api, 'deliverySaveProfile').mockImplementation((change) => save(change, real));
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={notify} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    fireEvent.click((await screen.findAllByRole('button', { name: /^Edit / }))[0]!);
    const dialog = await screen.findByRole('dialog');
    return { api, dialog, spy, real, notify, name: within(dialog).getByLabelText('Name') as HTMLInputElement };
  };

  it('text typed while the save is out is kept when the save succeeds: the editor stays open on it (#3461 round 7 BR1)', async () => {
    let answer: () => void = () => {};
    const { dialog, name } = await openEditor(
      (change, real) =>
        new Promise((resolve) => {
          answer = () => void real(change).then(resolve);
        }),
    );
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await act(async () => {});
    fireEvent.change(name, { target: { value: 'Tighter peak, and more' } });
    answer();
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Still open, with what was typed, as an edit still to save (the button says it drops it).
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tighter peak, and more');
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeTruthy();
  });

  it('with nothing typed since, a save that succeeds closes the editor (#3461 round 7 BR1)', async () => {
    const { dialog, name } = await openEditor((change, real) => real(change));
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a profile list read that never answers does not hold the editor once the save succeeded (#3461 round 7 BR2b)', async () => {
    const { api, dialog, name } = await openEditor((change, real) => real(change));
    vi.spyOn(api, 'deliveryProfiles').mockImplementation(() => new Promise(() => {}));
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('Save again after the give-up sends nothing, and the first save landing late closes the editor (#3461 round 7 BR3)', async () => {
    let answer: () => void = () => {};
    const { dialog, name, spy } = await openEditor(
      (change, real) =>
        new Promise((resolve) => {
          answer = () => void real(change).then(resolve);
        }),
    );
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await act(async () => {});
    await act(async () => void vi.advanceTimersByTime(15_001));
    vi.useRealTimers();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toHaveProperty('disabled', false));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(spy).toHaveBeenCalledTimes(1);
    answer();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('a profile list read that fails after a good save says so, and the row shows the saved revision (#3461 round 9)', async () => {
    fakeClock();
    const { api, dialog, name } = await openEditor((change, real) => real(change));
    const before = (await api.deliveryProfiles()).profiles.find((profile) => !profile.builtIn)!;
    vi.spyOn(api, 'deliveryProfiles').mockRejectedValue(new Error('The host could not list them.'));
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await failTwiceMore();
    const toast = await findToast('The delivery profiles could not be read. The app keeps trying. Reason: The host could not list them.');
    expect(toast.action).toBeUndefined();
    // The row is not left on the old name and revision.
    expect(screen.getByText('Tighter peak')).toBeTruthy();
    expect(before.name).not.toBe('Tighter peak');
  });

  it("one profile whose save never answered does not hold another profile's Save (#3461 round 9)", async () => {
    let calls = 0;
    const { dialog, name, spy } = await openEditor((change, real) => (++calls === 1 ? new Promise(() => {}) : real(change)));
    fireEvent.change(name, { target: { value: 'First profile renamed' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await act(async () => {});
    await act(async () => void vi.advanceTimersByTime(15_001));
    vi.useRealTimers();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toHaveProperty('disabled', false));
    // Close the first editor and save the other profile.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getAllByRole('button', { name: /^Edit / })[1]!);
    const second = await screen.findByRole('dialog');
    fireEvent.change(within(second).getByLabelText('Name'), { target: { value: 'Second profile renamed' } });
    fireEvent.click(within(second).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });

  it('a Save the panel refused is not what the late answer of the first save is about: the text typed meanwhile is kept (#3461 round 10 P1)', async () => {
    let answer: () => void = () => {};
    const { dialog, name } = await openEditor(
      (change, real) =>
        new Promise((resolve) => {
          answer = () => void real(change).then(resolve);
        }),
    );
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await act(async () => {});
    await act(async () => void vi.advanceTimersByTime(15_001));
    vi.useRealTimers();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Discard changes' })).toHaveProperty('disabled', false));
    // More typed after the give-up, and Save pressed: refused with the notice, nothing sent.
    fireEvent.change(name, { target: { value: 'Tighter peak and more typed since' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    answer();
    await new Promise((resolve) => setTimeout(resolve, 200));
    // The first save landed: the editor stays open on the newer text.
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('Tighter peak and more typed since');
  });

  it('a profile list read that is overtaken does not put the row back at an older revision (#3461 round 10 P2)', async () => {
    const { api, dialog, name } = await openEditor((change, real) => real(change));
    const stale = await api.deliveryProfiles();
    const real = api.deliveryProfiles.bind(api);
    const waiting: Array<(list: Awaited<ReturnType<typeof real>>) => void> = [];
    vi.spyOn(api, 'deliveryProfiles').mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
    fireEvent.change(name, { target: { value: 'Tighter peak' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(waiting.length).toBeGreaterThanOrEqual(2));
    vi.mocked(api.deliveryProfiles).mockRestore();
    const fresh = await real();
    // The later read answers first with the new revision; the earlier one answers last with the old one.
    waiting.at(-1)!(fresh);
    await new Promise((resolve) => setTimeout(resolve, 50));
    waiting[0]!(stale);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(screen.getByText('Tighter peak')).toBeTruthy();
  });
});

describe('a double press on Duplicate (#4864)', () => {
  it('makes one copy, though the button keeps the keyboard', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const spy = vi.spyOn(api, 'deliveryDuplicateProfile');
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={vi.fn()} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    const button = (await screen.findAllByRole('button', { name: /^Duplicate / })).at(-1)!;
    button.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => expect(button.getAttribute('aria-busy')).not.toBe('true'));
    await userEvent.keyboard('{Enter}');
    fireEvent.click(button, { detail: 2 });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('the Duplicate toast of a delivery profile (#4129)', () => {
  // The profile's Name field is a plain input, drawn left to right: "<Arabic> copy" with the Arabic run first and "copy" to its right. A first-strong isolate in the toast would put "copy" on the other side.
  it('names the copy left to right, as the Name field draws it', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const notify = vi.fn();
    const arabic = '\u0627\u0641\u062A\u062A\u0627\u062D\u064A\u0629 \u0627\u0644\u0643\u062A\u0627\u0628';
    const real = api.deliveryDuplicateProfile.bind(api);
    vi.spyOn(api, 'deliveryDuplicateProfile').mockImplementation(async (id, version) => ({ ...(await real(id, version)), name: `${arabic} copy` }));
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={notify} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    fireEvent.click((await screen.findAllByRole('button', { name: /^Duplicate / }))[0]!);
    await waitFor(() => expect(notify).toHaveBeenCalledWith(`Duplicated as "\u2066${arabic} copy\u2069".`));
  });

  it('the Saved and Deleted toasts isolate a profile name ltr, as Duplicate does', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const notify = vi.fn();
    const arabic = '\u0645\u0644\u0641 ACX \u0662 (September 2026) copy';
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={notify} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    fireEvent.click((await screen.findAllByRole('button', { name: /^Edit / }))[0]!);
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: arabic } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(expect.stringContaining(`Saved "\u2066${arabic}\u2069", revision `)));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: `Delete ${arabic}` }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(notify).toHaveBeenCalledWith(`Deleted "\u2066${arabic}\u2069".`));
  });
});

describe('the Duplicate buttons while a copy is out (#4864)', () => {
  it.each([
    ['a built-in', /^Duplicate ACX/],
    ['a custom profile', /^Duplicate .*copy|^Duplicate My/],
  ])('keeps the focus on the Duplicate of %s through a refusal', async (_, name) => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    let refuse = () => {};
    const duplicate = vi.spyOn(api, 'deliveryDuplicateProfile').mockImplementation(() => new Promise((__, reject) => (refuse = () => reject(new Error('no')))));
    const notify = vi.fn();
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={notify} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
    const button = (await screen.findAllByRole('button', { name }))[0] as HTMLButtonElement;
    button.focus();
    fireEvent.click(button);
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBe('true'));
    // Switched off, it would drop the keyboard to the page (jsdom does not, a browser does).
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(duplicate).toHaveBeenCalledTimes(1);
    refuse();
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    expect(document.activeElement).toBe(button);
  });
});

describe('after a refused and a deleted delivery profile (#4864)', () => {
  const renderList = (api: ReturnType<typeof createMockApi>, notify = vi.fn()) =>
    render(
      <ApiProvider api={api}>
        <UnsavedDraftsProvider>
          <TooltipProvider>
            <Harness notify={notify} />
          </TooltipProvider>
        </UnsavedDraftsProvider>
      </ApiProvider>,
    );
  const remove = async (button: HTMLElement) => {
    button.focus();
    fireEvent.click(button);
    fireEvent.click(await screen.findByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  };

  it('gives the keyboard to the next row, then to Duplicate when no row is left', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const [builtIn] = (await api.deliveryProfiles()).profiles.filter((profile) => profile.builtIn);
    await api.deliveryDuplicateProfile(builtIn!.id, builtIn!.version);
    renderList(api);
    const rows = await screen.findAllByRole('button', { name: /^Delete / });
    expect(rows.length).toBeGreaterThan(1);
    await remove(rows[0]!);
    await waitFor(() => expect(document.activeElement?.hasAttribute('data-profile-delete')).toBe(true));
    while (screen.queryAllByRole('button', { name: /^Delete / }).length > 0) await remove(screen.getAllByRole('button', { name: /^Delete / })[0]!);
    await waitFor(() => expect(document.activeElement?.hasAttribute('data-profile-duplicate')).toBe(true));
  });

  it('takes a refused Duplicate’s message away once an action succeeds', async () => {
    const api = createMockApi({}, { deliveryProfile: 'custom' });
    const dismiss = vi.spyOn(overlay, 'dismissTopic');
    vi.spyOn(api, 'deliveryDuplicateProfile').mockRejectedValueOnce(new Error('no'));
    const notify = vi.fn();
    renderList(api, notify);
    const button = (await screen.findAllByRole('button', { name: /^Duplicate ACX/ }))[0]!;
    fireEvent.click(button);
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('The profile was not duplicated: no', 'error', undefined, undefined, undefined, 'delivery-profiles-action'),
    );
    expect(dismiss).not.toHaveBeenCalledWith('delivery-profiles-action');
    await waitFor(() => expect(button.getAttribute('aria-busy')).toBeNull());
    fireEvent.click(button);
    await waitFor(() => expect(dismiss).toHaveBeenCalledWith('delivery-profiles-action'));
  });
});
