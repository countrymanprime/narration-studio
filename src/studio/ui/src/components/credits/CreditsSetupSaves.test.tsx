// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProvider } from '../../api/ApiContext';
import { createMockApi } from '../../api/mockApi';
import { OverlayProvider } from '../../overlay/OverlayProvider';
import { overlay } from '../../overlay/overlayService';
import type { CreditsSetupState, NarrationApi } from '../../types';
import { onProjectDataChanged } from '../settings/data/projectDataSignal';
import { CreditsSetupDialog } from './CreditsSetupDialog';
import { CreditsSetupReopened, CreditsSetupSavesProvider } from './CreditsSetupSaves';

afterEach(() => {
  cleanup();
  for (const toast of overlay.getSnapshot().toasts) overlay.dismissToast(toast.id);
  vi.restoreAllMocks();
});

const STATE: CreditsSetupState = {
  needed: true,
  banner: true,
  dismissed: '',
  dismissedAt: null,
  documentId: 'doc-1',
  narratorGlobal: '',
  fields: [{ token: 'Title', field: 'title', candidate: null }],
  candidates: [],
};

const said = vi.fn();

/** A page that shows the dialog until it is done with, and a button that shows it again, under the app's holder. */
function Page({ folder }: { folder: string }) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <CreditsSetupReopened folder={folder} name="Alice" notify={said} go={() => {}} />
      <button type="button" onClick={() => setOpen(true)}>
        Fill in
      </button>
      {open && <CreditsSetupDialog state={STATE} onDone={() => setOpen(false)} onMoreFields={() => {}} notify={() => {}} />}
    </>
  );
}

function setup() {
  let succeed: () => void = () => {};
  let fail: () => void = () => {};
  const creditsSetupSave = vi.fn(
    () =>
      new Promise<CreditsSetupState>((resolve, reject) => {
        succeed = () => resolve({ ...STATE, needed: false, fields: [] });
        fail = () => reject(new Error('The disk is full.'));
      }),
  );
  const overrides: Partial<NarrationApi> = { creditsSetupSave, creditsSetupState: async () => STATE };
  const api = createMockApi(overrides);
  const app = (folder: string) => (
    <ApiProvider api={api}>
      <OverlayProvider>
        <CreditsSetupSavesProvider>
          <Page folder={folder} />
        </CreditsSetupSavesProvider>
      </OverlayProvider>
    </ApiProvider>
  );
  const view = render(app('C:/books/alice'));
  return {
    creditsSetupSave,
    succeed: () => act(async () => succeed()),
    fail: () => act(async () => fail()),
    open: (folder: string) => view.rerender(app(folder)),
  };
}

const title = () => screen.getByLabelText('Title') as HTMLInputElement;
const saveAndLeave = async () => {
  fireEvent.change(title(), { target: { value: 'My Book' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Not now' })));
  expect(screen.queryByRole('dialog', { name: 'Set up the credits' })).toBeNull();
};
const notices = () => overlay.getSnapshot().toasts.map((toast) => toast.text);
const action = () => overlay.getSnapshot().toasts[0]?.action?.label;
const press = (label: string) =>
  act(async () => {
    const toast = overlay.getSnapshot().toasts.find((message) => message.action?.label === label)!;
    overlay.dismissToast(toast.id);
    toast.action!.onAction();
    await new Promise((resolve) => setTimeout(resolve, 5));
  });

describe('a setup save left while it is out (#4497)', () => {
  it('that succeeds says nothing and tells the pages to read again', async () => {
    const changed = vi.fn();
    const stop = onProjectDataChanged(changed);
    const { succeed } = setup();
    await saveAndLeave();
    await succeed();
    expect(changed).toHaveBeenCalled();
    expect(notices()).toEqual([]);
    stop();
  });

  it('that fails holds a notice naming the book, whose Show reopens the dialog with the typed text', async () => {
    const { fail } = setup();
    await saveAndLeave();
    await fail();
    expect(notices()).toEqual(['The credits of “Alice” were not saved.']);
    await press('Open credits setup');
    await waitFor(() => expect(title().value).toBe('My Book'));
    expect(said).toHaveBeenCalledWith('The disk is full.', 'error', undefined, undefined, undefined, 'credits-setup-save-answer');
    expect(notices()).toEqual([]);
  });

  it('that fails with another book open names the book with no button, and the button is back with the book', async () => {
    const { fail, open, creditsSetupSave } = setup();
    await saveAndLeave();
    open('C:/books/other');
    await fail();
    expect(notices()).toEqual(['The credits of “Alice” were not saved: The disk is full.']);
    expect(action()).toBeUndefined();
    // The other book's own dialog starts empty, though its manuscript is the same.
    fireEvent.click(screen.getByRole('button', { name: 'Fill in' }));
    expect(title().value).toBe('');
    expect(creditsSetupSave).toHaveBeenCalledTimes(1);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Not now' })));
    open('C:/books/alice');
    expect(action()).toBe('Open credits setup');
  });

  it('unanswered at the save limit counts as failed, and a good answer later takes the notice and the text away', async () => {
    const { succeed } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await saveAndLeave();
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    expect(notices()).toEqual(['The credits of “Alice” were not saved.']);
    await succeed();
    expect(notices()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Fill in' }));
    expect(title().value).toBe('');
  });

  it('reopened after no answer says the save did not finish, in a whole sentence', async () => {
    setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await saveAndLeave();
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    await press('Open credits setup');
    await waitFor(() => expect(title().value).toBe('My Book'));
    expect(said).toHaveBeenCalledWith(
      'The save did not finish. What you typed is still here.',
      'error',
      undefined,
      undefined,
      undefined,
      'credits-setup-save-answer',
    );
  });

  it('keeps the text when the same book comes back spelled another way', async () => {
    const { fail, open } = setup();
    await saveAndLeave();
    open('C:\\books\\other');
    await fail();
    open('C:\\books\\alice');
    await press('Open credits setup');
    await waitFor(() => expect(title().value).toBe('My Book'));
  });

  it('a good late answer leaves the pages alone while the open dialog holds newer typing', async () => {
    const changed = vi.fn();
    const stop = onProjectDataChanged(changed);
    const { succeed } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.change(title(), { target: { value: 'My Book' } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await act(async () => {});
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    fireEvent.change(title(), { target: { value: 'My Book, corrected' } });
    await succeed();
    expect(changed).not.toHaveBeenCalled();
    expect(title().value).toBe('My Book, corrected');
    stop();
  });

  it('reopened after the save limit, the fields are free at once while the save is still out', async () => {
    const { creditsSetupSave } = setup();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await saveAndLeave();
      await act(async () => void vi.advanceTimersByTime(15_001));
    } finally {
      vi.useRealTimers();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Fill in' }));
    expect(title().disabled).toBe(false);
    expect(screen.getByRole('button', { name: /^Don.t ask for this project$/ })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(creditsSetupSave).toHaveBeenCalledTimes(1);
  });

  it('dismissing the notice keeps the text for that book, and a switch of book does not raise it again', async () => {
    const { fail, open } = setup();
    await saveAndLeave();
    await fail();
    act(() => overlay.dismissToast(overlay.getSnapshot().toasts[0]!.id));
    open('C:/books/other');
    open('C:/books/alice');
    expect(notices()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Fill in' }));
    expect(title().value).toBe('My Book');
  });

  it('a dialog opened again while the save is out waits for it, with the text, and sends nothing more', async () => {
    const { succeed, creditsSetupSave } = setup();
    await saveAndLeave();
    fireEvent.click(screen.getByRole('button', { name: 'Fill in' }));
    expect(title().value).toBe('My Book');
    expect(screen.getByRole('button', { name: /^Don.t ask for this project$/ })).toHaveProperty('disabled', true);
    await succeed();
    expect(screen.queryByRole('dialog', { name: 'Set up the credits' })).toBeNull();
    expect(creditsSetupSave).toHaveBeenCalledTimes(1);
  });
});
